// Keeping Wordfinch in step with Anki through wordfinch-helper: statuses from the user's reviews,
// manual statuses mirrored into the collection, and cards added.
//
// Cards are only put into Wordfinch's copy of the collection right after a sync came back
// "ready" (so the copy matches AnkiWeb: never into an empty or diverged copy, which would
// turn the next sync into a full-sync conflict), and they leave the queue only once a later
// sync has sent them. Adding is idempotent per card (its uid), so re-sending is safe.
import { ANKI_CLOSED } from "./anki-connect";
import { ttsTag } from "./anki-note";
import { HELPER_FORBIDDEN } from "./anki-link";
import type { TabMessage } from "./messages";
import { deckFor, type Settings } from "./settings";
import type { QueuedCard, StatusStore } from "./statuses";
import type { LanguagePack, Status } from "./types";

/** A sentence's reading, as learners' decks write it: romanised syllables one by one ("wǒ xué xí zhōng wén。"),
 *  other readings (kana) word by word; punctuation kept. Empty for a language without readings. */
export function sentenceReading(pack: LanguagePack, sentence: string): string {
  let out = "";
  let any = false;
  const add = (text: string, spaced: boolean) => { out += (spaced && out && !/\s$/.test(out) ? " " : "") + text; };
  for (const t of pack.segment(sentence)) {
    const surface = sentence.slice(t.start, t.end);
    const segs = t.key ? (pack.readingOfSurface?.(surface, t.key) ?? pack.readingOf?.(t.key) ?? null) : null;
    if (segs?.length) {
      const readings = segs.map((s) => s.reading || s.text);
      add(readings.every((r) => /\p{Script=Latin}/u.test(r)) ? readings.join(" ").toLowerCase() : readings.join(""), true);
      any = true;
    } else if (/^[\s]+$/u.test(surface)) continue;
    else add(surface, !/^[\p{P}\p{S}]+$/u.test(surface));   // punctuation sticks to the word before it
  }
  return any ? out.trim() : "";
}

export type AnkiState = "off" | "noHelper" | "oldHelper" | "loggedOut" | "syncing" | "ready" | "offline" | "fullSyncRequired" | "error";
export interface AnkiStatus {
  state: AnkiState;
  message: string;
  fullSync: "upload" | "both" | null;
  /** Cards in Wordfinch's copy, shown next to a full-sync choice. */
  localCards?: number;
  lastSync: string | null;
  queued: number;
}
interface SyncResult {
  status: Exclude<AnkiState, "off" | "noHelper" | "oldHelper" | "syncing">;
  message: string;
  fullSync: "upload" | "both" | null;
  lastSync: string | null;
  localCards?: number;
}

export interface AnkiLinkLike {
  request<T>(cmd: string, args?: Record<string, unknown>, timeoutMs?: number): Promise<T>;
  close(): void;
}

export interface AnkiSyncDeps {
  link: AnkiLinkLike;
  store(): Promise<StatusStore>;
  settings(): Promise<Settings>;
  getPack(id: string): Promise<LanguagePack>;
  /** All language pack ids (a language missing from Anki's reply has its Anki statuses cleared). */
  languages: string[];
  broadcast(msg: TabMessage): void;
  /** Keep the status across background restarts (storage.local in the extension). */
  persist?(status: AnkiStatus): void;
  restore?(): Promise<Partial<AnkiStatus> | undefined>;
  /** How often to ask whether Anki's media sync is done (tests use a short time). */
  mediaPollMs?: number;
}

export interface SaveCard { lang: string; word: string; sentence: string; url: string; title?: string; translation?: string; media?: QueuedCard["media"] }

const NO_HELPER = "helper not installed";
/** The helper protocol this extension needs (wordfinch_helper.PROTOCOL). */
export const HELPER_PROTOCOL = 1;
const OLD_HELPER = "wordfinch-helper is too old for this version of Wordfinch; please update it";
const PAGE = 5000;           // entries per reply: well under native messaging's 1 MB limit
const LONG = 15 * 60_000;    // a first sync downloads a whole collection

export function createAnkiSync(deps: AnkiSyncDeps) {
  let status: AnkiStatus = { state: "off", message: "", fullSync: null, lastSync: null, queued: 0 };
  let restored = false;
  let running: Promise<AnkiStatus> | null = null;

  async function current(): Promise<AnkiStatus> {
    if (!restored) {
      restored = true;
      const saved = (await deps.restore?.()) ?? {};
      // a sync can't still be running after a restart
      status = { ...status, ...saved, ...(saved.state === "syncing" ? { state: "ready" as const } : {}) };
    }
    status.queued = (await (await deps.store()).queuedCards()).length;
    return status;
  }

  function update(patch: Partial<AnkiStatus>) {
    status = { ...status, ...patch };
    deps.persist?.(status);
    return status;
  }

  function fromResult(r: SyncResult): Partial<AnkiStatus> {
    return { state: r.status, message: r.message, fullSync: r.fullSync, localCards: r.localCards, lastSync: r.lastSync ?? status.lastSync };
  }

  function failure(e: unknown): Partial<AnkiStatus> {
    const message = e instanceof Error ? e.message : String(e);
    if (message === NO_HELPER) return { state: "noHelper", message: "wordfinch-helper isn't installed" };
    if (message === ANKI_CLOSED) return { state: "offline", message: `${ANKI_CLOSED}; cards you save wait until it is` };
    if (message === OLD_HELPER || /unknown command 'version'/.test(message)) return { state: "oldHelper", message: OLD_HELPER };
    if (message === HELPER_FORBIDDEN) return { state: "oldHelper", message };
    if (/in use by another wordfinch helper/.test(message)) {
      return { state: "error", message: "Wordfinch is using Anki in another browser; close it there or wait half a minute" };
    }
    return { state: "error", message };
  }

  function broadcastChanges(lang: string, changes: Record<string, Status>) {
    if (Object.keys(changes).length) deps.broadcast({ type: "statusesChanged", lang, changes });
  }

  /** The helper (or its stand-in) must speak this extension's protocol before anything else. */
  async function checkVersion() {
    const v = await deps.link.request<{ version: string; protocol: number } | null>("version");
    if (!v || typeof v.protocol !== "number" || v.protocol < HELPER_PROTOCOL) throw new Error(OLD_HELPER);
  }

  const configure = async (settings: Settings) =>
    deps.link.request("configure", { noteTypes: settings.anki.noteTypes, knownInterval: settings.anki.knownInterval, syncMedia: settings.anki.syncMedia });

  async function applyStatuses(store: StatusStore) {
    // manual statuses from other browsers (newer ones win)
    const manual: Record<string, [Status, number]> = {};
    for (let after: string | null = null; ;) {
      const page: { records: Record<string, [Status, number]>; next: string | null } =
        await deps.link.request("getManual", { after, limit: PAGE });
      Object.assign(manual, page.records);
      if (page.next === null) break;
      after = page.next;
    }
    for (const [lang, changes] of Object.entries(await store.applyManual(manual))) broadcastChanges(lang, changes);

    // what the reviews say
    const byLang: Record<string, Record<string, Status>> = {};
    for (let offset: number | null = 0; offset !== null;) {
      const page: { words: Record<string, Record<string, Status>>; next: number | null } =
        await deps.link.request("wordStatuses", { offset, limit: PAGE });
      for (const [lang, words] of Object.entries(page.words)) Object.assign((byLang[lang] ??= {}), words);
      offset = page.next;
    }
    // Words from note types with no language (a guessed "Word" field): each installed language
    // whose dictionary has the word gets it.
    const anyLang = byLang[""] ?? {};
    delete byLang[""];
    for (const lang of new Set([...deps.languages, ...Object.keys(byLang)])) {
      let pack: LanguagePack;
      try { pack = await deps.getPack(lang); } catch { continue; }   // no pack for that language
      const words = { ...(byLang[lang] ?? {}) };
      for (const [w, s] of Object.entries(anyLang)) {
        const key = pack.normalize(w);
        const has = pack.lookup(w).some((e) => e.headword === w || e.variants.includes(w) || pack.normalize(e.headword) === key);
        if (has && words[w] !== "known") words[w] = s;
      }
      pack.addWords?.(Object.keys(words));
      const keyed: Record<string, Status> = {};
      for (const [w, s] of Object.entries(words)) {
        const k = pack.normalize(w);
        if (keyed[k] !== "known") keyed[k] = s;   // a word in two forms: the better status
      }
      broadcastChanges(lang, await store.setAnki(lang, keyed));
    }
  }

  /** Add the queued cards to Wordfinch's copy (just synced, so it matches AnkiWeb), then sync them up. */
  async function sendQueued(store: StatusStore, settings: Settings): Promise<SyncResult | null> {
    let refused = "";
    const cards = await store.queuedCards();
    if (!cards.length) return null;
    const added: QueuedCard[] = [];
    for (const card of cards) {
      try {
        const args = { deck: deckFor(settings, card.lang), fields: card.fields, media: card.media ?? [], cardId: card.uid };
        await deps.link.request("addNote", args).catch((e) => {
          // a helper from before video clips takes only screenshots and audio: send the card without its clip
          if (!/media field must be/.test(String(e instanceof Error ? e.message : e)) || !args.media.some((m) => m.field === "Video")) throw e;
          return deps.link.request("addNote", { ...args, media: args.media.filter((m) => m.field !== "Video") });
        });
        added.push(card);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg === NO_HELPER || msg === ANKI_CLOSED || /in use by another wordfinch helper/.test(msg)) throw e;
        console.warn("wordfinch: the helper didn't take a card; it stays queued", e);
        refused = msg;
      }
    }
    if (!added.length) return refused ? { status: "error", message: `A saved card couldn't be added (${refused}); it stays and is tried again.`, fullSync: null, lastSync: null } : null;
    const r = await deps.link.request<SyncResult>("sync", {}, LONG);
    if (r.status === "ready") for (const c of added) await store.removeCard(c.id!);   // on AnkiWeb now
    return r;
  }

  /** Anki syncs media in the background after the collection (the first time: every deck's media). Asking
   *  until it's done keeps the helper open (it closes when idle), so the sync isn't cut off before a card's
   *  screenshot and audio reach AnkiWeb. At most half an hour; only one watch at a time. */
  let watchingMedia = false;
  async function watchMedia() {
    if (watchingMedia) return;
    watchingMedia = true;
    const until = Date.now() + 30 * 60_000;
    try {
      while (Date.now() < until) {
        await new Promise((r) => setTimeout(r, deps.mediaPollMs ?? 5000));
        const s = await deps.link.request<{ active: boolean; error?: string } | null>("mediaSync").catch(() => null);
        if (!s?.active) {
          if (s?.error) console.warn("wordfinch: Anki's media sync failed:", s.error);
          return;
        }
      }
    } finally {
      watchingMedia = false;
    }
  }

  async function run(): Promise<AnkiStatus> {
    const settings = await deps.settings();
    if (!settings.anki.enabled) return update({ state: "off", message: "" });
    const store = await deps.store();
    update({ state: "syncing", message: "" });
    try {
      await checkVersion();
      await configure(settings);
      await deps.link.request("putManual", { records: await store.manualRecords() });
      let r = await deps.link.request<SyncResult>("sync", {}, LONG);
      await applyStatuses(store);   // also when offline: Wordfinch's copy still knows the reviews
      if (r.status === "ready") r = (await sendQueued(store, settings)) ?? r;
      update(fromResult(r));
      if (r.status === "ready" && settings.anki.syncMedia) void watchMedia();
    } catch (e) {
      update(failure(e));
    }
    return current();
  }

  return {
    status: current,

    /** Whether the helper answers now, without a sync or any status change while it doesn't (the settings
     *  look for a helper being installed every few seconds); once it does, a sync. */
    async probe(): Promise<AnkiStatus> {
      if (running) return running;
      try {
        await checkVersion();
      } catch (e) {
        return { ...(await current()), ...failure(e) };
      }
      return this.sync();
    },

    /** Sync now (joins a sync already running). */
    sync(): Promise<AnkiStatus> {
      return (running ??= run().finally(() => { running = null; }));
    },

    async login(username: string, password: string, endpoint?: string): Promise<AnkiStatus> {
      try {
        await checkVersion();
        await deps.link.request("login", { username, password, endpoint: endpoint || null });
      } catch (e) {
        const f = failure(e);
        return update(f.state === "noHelper" || f.state === "oldHelper" ? f : { state: "loggedOut", message: f.message ?? "" });
      }
      return this.sync();
    },

    async logout(): Promise<AnkiStatus> {
      try { await deps.link.request("logout"); } catch (e) { return update(failure(e)); }
      return update({ state: "loggedOut", message: "", fullSync: null });
    },

    /** Apply the user's full-sync choice (for the situation they saw). */
    async resolve(direction: "upload" | "download"): Promise<AnkiStatus> {
      const expected = status.fullSync;
      try {
        await configure(await deps.settings());   // the helper may have restarted since
        const r = await deps.link.request<SyncResult>("resolveFullSync", { direction, expected }, LONG);
        await applyStatuses(await deps.store());
        update(fromResult(r));
      } catch (e) {
        update(failure(e));
      }
      return current();
    },

    /** Save a word as a card: it becomes learning now; the card goes to Anki with the next good sync. */
    async saveCard(c: SaveCard): Promise<{ queued: boolean }> {
      const store = await deps.store();
      const settings = await deps.settings();
      const pack = await deps.getPack(c.lang);
      const [entry] = pack.lookup(c.word);
      const fields: Record<string, string> = {
        // the reading, and the word spoken by Anki's own text-to-speech (the system's voice for the language)
        Word: c.word, Reading: `${entry?.reading ?? ""} ${ttsTag(c.lang, c.word)}`.trim(), Meaning: entry?.senses.join("; ") ?? "",
        Sentence: c.sentence, SentenceTranslation: c.translation ?? "", Source: c.url,
        SentenceReading: sentenceReading(pack, c.sentence),
      };
      await store.queueCard({ uid: crypto.randomUUID(), lang: c.lang, fields, media: c.media });
      const key = pack.normalize(c.word);
      const previous = await store.set(c.lang, { [key]: "learning" });
      if (previous[key] !== "learning") broadcastChanges(c.lang, { [key]: "learning" });
      // a sync already running read the queue before this card: sync again after it
      if (settings.anki.enabled) void (running ? running.then(() => this.sync()) : this.sync());
      return { queued: true };
    },
  };
}

export type AnkiSync = ReturnType<typeof createAnkiSync>;
