// Desktop Anki through the AnkiConnect add-on, as a stand-in for wordfinch-helper: it answers the
// helper's commands (see helper/wordfinch_helper/server.py), so the sync logic is the same.
//
// Differences from the helper: Anki itself syncs with AnkiWeb, so "sync" only checks that Anki
// is open; manual statuses (tracked, ignored, …) stay in the browser, as AnkiConnect can't store
// them in the collection; nothing works while Anki is closed (cards wait in Wordfinch's queue).
import { NOTE_TYPE, BACK, CSS, FIELDS, FRONT, OLD_LAYOUTS, cleanField, mediaHtml, mediaName, textFields } from "./anki-note";
import type { AnkiLinkLike } from "./anki-sync";

export const ANKI_CLOSED = "Anki isn't open (or the AnkiConnect add-on isn't installed in it)";
export const ANKICONNECT_URL = "http://127.0.0.1:8765";
const GUESSED_FIELDS = ["Word", "Hanzi", "Simplified"];
const CHUNK = 500;   // notes per notesInfo request

export interface AnkiConnectDeps {
  url(): Promise<string>;
  fetch: typeof fetch;
  /** How long Anki may take per request (default a minute; asking permission waits for the user, 3 minutes). */
  timeoutMs?: number;
  /** Card uid → note id, kept between restarts so a card is never added twice. */
  added: { get(uid: string): Promise<number | undefined>; set(uid: string, noteId: number): Promise<void> };
}

interface NoteTypeMapping { noteType: string; field: string; lang?: string }
interface NoteInfo { noteId?: number; fields?: Record<string, { value: string }> }

export function createAnkiConnect(deps: AnkiConnectDeps): AnkiLinkLike {
  let noteTypes: NoteTypeMapping[] = [];
  let knownInterval = 21;

  async function call<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    let res: Response;
    const ms = deps.timeoutMs ?? (action === "requestPermission" ? 180_000 : 60_000);
    try {
      res = await deps.fetch(await deps.url(), { method: "POST", body: JSON.stringify({ action, version: 6, params }), signal: AbortSignal.timeout(ms) });
    } catch (e) {
      if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError")) {
        throw new Error("Anki didn't answer in time (is a window open in Anki?)");
      }
      throw new Error(ANKI_CLOSED);
    }
    if (res.status === 403) throw new Error("Anki didn't allow Wordfinch: press “Sync now” and allow it in the window Anki shows");
    if (!res.ok) throw new Error(`AnkiConnect answered HTTP ${res.status}`);
    const body = (await res.json()) as { result: T; error: string | null };
    if (body.error) throw new Error(`Anki: ${body.error}`);
    return body.result;
  }

  const quote = (s: string) => s.replace(/(["\\*_])/g, "\\$1");

  async function wordStatuses() {
    const out: Record<string, Record<string, "known" | "learning">> = {};
    for (const model of await call<string[]>("modelNames")) {
      const names = await call<string[]>("modelFieldNames", { modelName: model });
      const configured = noteTypes.find((m) => m.noteType === model && names.includes(m.field));
      const field = configured?.field ?? GUESSED_FIELDS.find((f) => names.includes(f));
      if (!field) continue;
      const lang = configured?.lang ?? "";   // "": whichever installed language has the word
      // Note searches and notesInfo, not cardsInfo: AnkiConnect runs on Anki's main thread, and
      // cardsInfo renders every card. Same rules as the helper: known if a card is in review with
      // an interval of knownInterval days or more; learning if a card was studied and isn't suspended.
      const note = `"note:${quote(model)}"`;
      const known = new Set(await call<number[]>("findNotes", { query: `${note} is:review prop:ivl>=${knownInterval}` }));
      const studied = await call<number[]>("findNotes", { query: `${note} -is:new -is:suspended` });
      const ids = [...new Set([...known, ...studied])];
      const best: Record<string, "known" | "learning"> = {};
      for (let i = 0; i < ids.length; i += CHUNK) {
        for (const n of await call<NoteInfo[]>("notesInfo", { notes: ids.slice(i, i + CHUNK) })) {
          const word = cleanField(n.fields?.[field]?.value ?? "");
          if (!word || n.noteId === undefined) continue;
          if (known.has(n.noteId)) best[word] = "known";
          else if (best[word] !== "known") best[word] = "learning";
        }
      }
      if (Object.keys(best).length) Object.assign((out[lang] ??= {}), best);
    }
    return { words: out, next: null };
  }

  /** The note type's layout was looked at (once per run). */
  let layoutChecked = false;

  async function addNote(args: { fields: Record<string, string>; deck?: string; media?: { field: string; name?: string; data: string }[]; cardId?: string }) {
    const fields = textFields(args.fields);
    if (args.cardId) {
      const earlier = await deps.added.get(args.cardId);
      if (earlier !== undefined) {
        const [info] = await call<{ noteId?: number }[]>("notesInfo", { notes: [earlier] });
        if (info?.noteId) return { noteId: earlier, duplicate: false };   // still there
      }
    }
    if (!(await call<string[]>("modelNames")).includes(NOTE_TYPE)) {
      await call("createModel", { modelName: NOTE_TYPE, inOrderFields: FIELDS, css: CSS, cardTemplates: [{ Name: "Recognition", Front: FRONT, Back: BACK }] });
    } else if (!layoutChecked) {
      // a note type still exactly like an earlier Wordfinch layout gets the current one; changed by hand: left alone
      layoutChecked = true;
      // fields added in later versions (the sentence's reading): Anki's next sync is then a full one
      const have = await call<string[]>("modelFieldNames", { modelName: NOTE_TYPE });
      for (const field of FIELDS.filter((x) => !have.includes(x))) {
        await call("modelFieldAdd", { modelName: NOTE_TYPE, fieldName: field, index: FIELDS.indexOf(field) });
      }
      const templates = await call<Record<string, { Front: string; Back: string }>>("modelTemplates", { modelName: NOTE_TYPE });
      const css = (await call<{ css: string }>("modelStyling", { modelName: NOTE_TYPE })).css;
      for (const old of OLD_LAYOUTS) {
        const update = Object.fromEntries(Object.entries(templates)
          .filter(([, t]) => t.Front === old.front && t.Back === old.back && (t.Front !== FRONT || t.Back !== BACK))
          .map(([name]) => [name, { Front: FRONT, Back: BACK }]));
        if (Object.keys(update).length) await call("updateModelTemplates", { model: { name: NOTE_TYPE, templates: update } });
        if (css === old.css && css !== CSS) await call("updateModelStyling", { model: { name: NOTE_TYPE, css: CSS } });
      }
    }
    const deck = args.deck || "wordfinch";
    await call("createDeck", { deck });
    const duplicate = (await call<number[]>("findNotes", { query: `"note:${quote(NOTE_TYPE)}" "Word:${quote(fields.Word)}"` })).length > 0;
    const stored: Record<string, string> = {};
    for (const m of args.media ?? []) {
      if (!["Screenshot", "Audio", "Video"].includes(m.field)) throw new Error(`media field must be Screenshot, Audio or Video, not ${m.field}`);
      stored[m.field] = await call<string>("storeMediaFile", { filename: mediaName(m.name ?? "wordfinch"), data: m.data });
    }
    const shown = mediaHtml(stored.Screenshot, stored.Video);
    if (shown) fields.Screenshot = shown;
    if (stored.Audio) fields.Audio = `[sound:${stored.Audio}]`;
    const noteId = await call<number>("addNote", {
      note: { deckName: deck, modelName: NOTE_TYPE, fields, tags: ["wordfinch"], options: { allowDuplicate: true } },
    });
    if (args.cardId) await deps.added.set(args.cardId, noteId);
    return { noteId, duplicate };
  }

  return {
    async request<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
      switch (cmd) {
        case "version": {
          const p = await call<{ permission: string; requireApikey?: boolean; version?: number }>("requestPermission");
          if (p.permission !== "granted") throw new Error("Anki didn't allow Wordfinch; press “Sync now” and allow it in the window Anki shows");
          if (p.requireApikey) throw new Error("AnkiConnect is set to need an API key, which Wordfinch doesn't support; remove “apiKey” in AnkiConnect's config");
          return { version: `ankiconnect-${p.version ?? "?"}`, protocol: (p.version ?? 0) >= 6 ? 1 : 0 } as T;
        }
        case "configure":
          if (Array.isArray(args.noteTypes)) noteTypes = args.noteTypes as NoteTypeMapping[];
          if (typeof args.knownInterval === "number") knownInterval = args.knownInterval;
          return null as T;
        case "putManual": return 0 as T;
        case "getManual": return { records: {}, next: null } as T;
        case "sync":   // Anki syncs with AnkiWeb by itself; this only checks it's there
          await call("version");
          return { status: "ready", message: "", fullSync: null, lastSync: new Date().toISOString() } as T;
        case "wordStatuses": return (await wordStatuses()) as T;
        case "addNote": return (await addNote(args as Parameters<typeof addNote>[0])) as T;
        default: throw new Error(`${cmd} isn't needed with AnkiConnect (desktop Anki syncs with AnkiWeb itself)`);
      }
    },
    close() {},
  };
}
