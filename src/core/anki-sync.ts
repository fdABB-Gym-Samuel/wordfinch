// Keeping glean in step with Anki through glean-helper: statuses from the user's reviews,
// manual statuses mirrored into the collection, and cards added.
import type { TabMessage } from "./messages";
import type { Settings } from "./settings";
import type { QueuedCard, StatusStore } from "./statuses";
import type { LanguagePack, Status } from "./types";

export type AnkiState = "off" | "noHelper" | "loggedOut" | "syncing" | "ready" | "offline" | "fullSyncRequired" | "error";
export interface AnkiStatus {
  state: AnkiState;
  message: string;
  fullSync: "upload" | "both" | null;
  lastSync: string | null;
  queued: number;
}
interface SyncResult { status: Exclude<AnkiState, "off" | "noHelper" | "syncing">; message: string; fullSync: "upload" | "both" | null; lastSync: string | null }

export interface AnkiLinkLike {
  request<T>(cmd: string, args?: Record<string, unknown>, timeoutMs?: number): Promise<T>;
  close(): void;
}

export interface AnkiSyncDeps {
  link: AnkiLinkLike;
  store(): Promise<StatusStore>;
  settings(): Promise<Settings>;
  getPack(id: string): Promise<LanguagePack>;
  broadcast(msg: TabMessage): void;
  /** Keep the status across background restarts (storage.local in the extension). */
  persist?(status: AnkiStatus): void;
  restore?(): Promise<Partial<AnkiStatus> | undefined>;
}

export interface SaveCard { lang: string; word: string; sentence: string; url: string; title?: string; translation?: string; media?: QueuedCard["media"] }

const NO_HELPER = "helper not installed";
const IDLE_CLOSE_MS = 30_000;

export function createAnkiSync(deps: AnkiSyncDeps) {
  let status: AnkiStatus = { state: "off", message: "", fullSync: null, lastSync: null, queued: 0 };
  let restored = false;
  let running: Promise<AnkiStatus> | null = null;
  let idle: ReturnType<typeof setTimeout> | null = null;

  async function current(): Promise<AnkiStatus> {
    if (!restored) {
      restored = true;
      status = { ...status, ...((await deps.restore?.()) ?? {}) };
    }
    status.queued = (await (await deps.store()).queuedCards()).length;
    return status;
  }

  function update(patch: Partial<AnkiStatus>) {
    status = { ...status, ...patch };
    deps.persist?.(status);
    return status;
  }

  /** Close the helper when glean hasn't needed it for a while, so the collection isn't held open. */
  function releaseLater() {
    if (idle) clearTimeout(idle);
    idle = setTimeout(() => deps.link.close(), IDLE_CLOSE_MS);
  }

  function failure(e: unknown): Partial<AnkiStatus> {
    const message = e instanceof Error ? e.message : String(e);
    return message === NO_HELPER ? { state: "noHelper", message: "glean-helper isn't installed" } : { state: "error", message };
  }

  function broadcastChanges(lang: string, changes: Record<string, Status>) {
    if (Object.keys(changes).length) deps.broadcast({ type: "statusesChanged", lang, changes });
  }

  async function sendQueued(store: StatusStore, settings: Settings) {
    for (const card of await store.queuedCards()) {
      try {
        await deps.link.request("addNote", { deck: settings.anki.deck, fields: card.fields, media: card.media ?? [] });
        await store.removeCard(card.id!);
      } catch (e) {
        if (e instanceof Error && e.message === NO_HELPER) throw e;
        console.warn("glean: the helper didn't take a card; it stays queued", e);
      }
    }
  }

  async function applyStatuses(store: StatusStore) {
    const manual = await deps.link.request<Record<string, [Status, number]>>("getManual");
    for (const [lang, changes] of Object.entries(await store.applyManual(manual))) broadcastChanges(lang, changes);
    const byLang = await deps.link.request<Record<string, Record<string, Status>>>("wordStatuses");
    for (const [lang, words] of Object.entries(byLang ?? {})) {
      let pack: LanguagePack;
      try { pack = await deps.getPack(lang); } catch { continue; }   // no pack for that language
      pack.addWords?.(Object.keys(words));
      const keyed: Record<string, Status> = {};
      for (const [w, s] of Object.entries(words)) {
        const k = pack.normalize(w);
        if (keyed[k] !== "known") keyed[k] = s;   // a word in two forms: the better status
      }
      broadcastChanges(lang, await store.setAnki(lang, keyed));
    }
  }

  async function run(): Promise<AnkiStatus> {
    const settings = await deps.settings();
    if (!settings.anki.enabled) return update({ state: "off", message: "" });
    const store = await deps.store();
    update({ state: "syncing", message: "" });
    try {
      await deps.link.request("configure", { noteTypes: settings.anki.noteTypes, knownInterval: settings.anki.knownInterval });
      await sendQueued(store, settings);
      await deps.link.request("putManual", { records: await store.manualRecords() });
      const r = await deps.link.request<SyncResult>("sync", {}, 15 * 60_000);
      await applyStatuses(store);   // also when offline: the local collection still knows the reviews
      update({ state: r.status, message: r.message, fullSync: r.fullSync, lastSync: r.lastSync ?? status.lastSync });
    } catch (e) {
      update(failure(e));
    } finally {
      releaseLater();
    }
    return current();
  }

  return {
    status: current,

    /** Sync now (joins a sync already running). */
    sync(): Promise<AnkiStatus> {
      return (running ??= run().finally(() => { running = null; }));
    },

    async login(username: string, password: string): Promise<AnkiStatus> {
      try {
        await deps.link.request("login", { username, password });
      } catch (e) {
        return update({ ...failure(e), state: failure(e).state === "noHelper" ? "noHelper" : "loggedOut" });
      }
      return this.sync();
    },

    async logout(): Promise<AnkiStatus> {
      try { await deps.link.request("logout"); } catch (e) { return update(failure(e)); }
      return update({ state: "loggedOut", message: "", fullSync: null });
    },

    async resolve(direction: "upload" | "download"): Promise<AnkiStatus> {
      try {
        const r = await deps.link.request<SyncResult>("resolveFullSync", { direction }, 15 * 60_000);
        await applyStatuses(await deps.store());
        update({ state: r.status, message: r.message, fullSync: r.fullSync, lastSync: r.lastSync ?? status.lastSync });
      } catch (e) {
        update(failure(e));
      } finally {
        releaseLater();
      }
      return current();
    },

    /** Save a word as a card: it becomes learning now; the card reaches Anki now or at the next sync. */
    async saveCard(c: SaveCard): Promise<{ queued: boolean }> {
      const store = await deps.store();
      const settings = await deps.settings();
      const pack = await deps.getPack(c.lang);
      const [entry] = pack.lookup(c.word);
      const fields: Record<string, string> = {
        Word: c.word, Reading: entry?.reading ?? "", Meaning: entry?.senses.join("; ") ?? "",
        Sentence: c.sentence, SentenceTranslation: c.translation ?? "", Source: c.url,
      };
      const id = await store.queueCard({ lang: c.lang, fields, media: c.media });
      const key = pack.normalize(c.word);
      const previous = await store.set(c.lang, { [key]: "learning" });
      if (previous[key] !== "learning") broadcastChanges(c.lang, { [key]: "learning" });
      if (!settings.anki.enabled) return { queued: true };
      try {
        await deps.link.request("addNote", { deck: settings.anki.deck, fields, media: c.media ?? [] });
        await store.removeCard(id);
        void this.sync();   // send it up
        return { queued: false };
      } catch (e) {
        if (!(e instanceof Error && e.message === NO_HELPER)) console.warn("glean: card kept for later", e);
        return { queued: true };
      } finally {
        releaseLater();
      }
    },
  };
}

export type AnkiSync = ReturnType<typeof createAnkiSync>;
