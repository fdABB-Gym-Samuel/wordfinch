// Desktop Anki through the AnkiConnect add-on, as a stand-in for wordfinch-helper: it answers the
// helper's commands (see helper/wordfinch_helper/server.py), so the sync logic is the same.
//
// Differences from the helper: Anki itself syncs with AnkiWeb, so "sync" only checks that Anki
// is open; manual statuses (tracked, ignored, …) stay in the browser, as AnkiConnect can't store
// them in the collection; nothing works while Anki is closed (cards wait in Wordfinch's queue).
import { NOTE_TYPE, BACK, CSS, FIELDS, FRONT, cleanField, mediaName, textFields } from "./anki-note";
import type { AnkiLinkLike } from "./anki-sync";

export const ANKI_CLOSED = "Anki isn't open (or the AnkiConnect add-on isn't installed in it)";
export const ANKICONNECT_URL = "http://127.0.0.1:8765";
const GUESSED_FIELDS = ["Word", "Hanzi", "Simplified"];
const CHUNK = 500;   // cards per cardsInfo request

export interface AnkiConnectDeps {
  url(): Promise<string>;
  fetch: typeof fetch;
  /** Card uid → note id, kept between restarts so a card is never added twice. */
  added: { get(uid: string): Promise<number | undefined>; set(uid: string, noteId: number): Promise<void> };
}

interface NoteTypeMapping { noteType: string; field: string; lang?: string }
interface CardInfo { type: number; queue: number; interval: number; fields: Record<string, { value: string }> }

export function createAnkiConnect(deps: AnkiConnectDeps): AnkiLinkLike {
  let noteTypes: NoteTypeMapping[] = [];
  let knownInterval = 21;

  async function call<T>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    let res: Response;
    try {
      res = await deps.fetch(await deps.url(), { method: "POST", body: JSON.stringify({ action, version: 6, params }) });
    } catch {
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
      const ids = await call<number[]>("findCards", { query: `"note:${quote(model)}" -is:new` });
      const best: Record<string, "known" | "learning"> = {};
      for (let i = 0; i < ids.length; i += CHUNK) {
        for (const c of await call<CardInfo[]>("cardsInfo", { cards: ids.slice(i, i + CHUNK) })) {
          const word = cleanField(c.fields[field]?.value ?? "");
          if (!word) continue;
          if (c.type === 2 && c.interval >= knownInterval) best[word] = "known";
          else if (c.type !== 0 && c.queue !== -1 && best[word] !== "known") best[word] = "learning";
        }
      }
      if (Object.keys(best).length) Object.assign((out[lang] ??= {}), best);
    }
    return { words: out, next: null };
  }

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
    }
    const deck = args.deck || "wordfinch";
    await call("createDeck", { deck });
    const duplicate = (await call<number[]>("findNotes", { query: `"note:${quote(NOTE_TYPE)}" "Word:${quote(fields.Word)}"` })).length > 0;
    for (const m of args.media ?? []) {
      if (m.field !== "Screenshot" && m.field !== "Audio") throw new Error(`media field must be Screenshot or Audio, not ${m.field}`);
      const stored = await call<string>("storeMediaFile", { filename: mediaName(m.name ?? "wordfinch"), data: m.data });
      fields[m.field] = m.field === "Screenshot" ? `<img src="${stored.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">` : `[sound:${stored}]`;
    }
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
