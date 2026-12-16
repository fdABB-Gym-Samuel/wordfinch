import type { ExplainInput } from "./ai";
import type { AnkiSync } from "./anki-sync";
import { CATALOGUE } from "../catalogue/catalogue";
import type { Installed } from "../catalogue/store";
import type { AnalyzedToken, Request, TabMessage } from "./messages";
import type { StatusStore } from "./statuses";
import type { LanguagePack, Status } from "./types";
import { parseWordList } from "./wordlist";

export interface HandlerDeps {
  getPack(id: string): Promise<LanguagePack>;
  store(): Promise<StatusStore>;
  setBadge(tabId: number, text: string): void;
  broadcast(msg: TabMessage): void;
  anki?: AnkiSync;
  /** Translate texts in the browser (Mozilla's engine); progress goes to the asking tab. */
  translate?(from: string, to: string, texts: string[], tabId?: number): Promise<string[]>;
  /** AI explanation of a word in its sentence (the user's own Claude API key; off unless they turned it on). */
  explain?(input: ExplainInput): Promise<string>;
  /** Where the user's Claude API key is kept (never handed to pages). */
  aiKey?: { get(provider: string): Promise<string>; set(provider: string, key: string): Promise<void> };
  /** The models an AI provider offers (with the user's key for it). */
  aiModels?(provider: string): Promise<string[]>;
  /** A subtitle file a site's player frame can't fetch itself (the background checks the host). */
  fetchSubtitle?(url: string): Promise<string>;
  /** Dictionaries and word lists downloaded on request (src/catalogue). */
  catalogue?: {
    installed(): Promise<Record<string, Installed>>;
    install(id: string, own?: { url?: string; upload?: string; name?: string }): Promise<{ entries: number }>;
    remove(id: string): Promise<void>;
    listWords(id: string): Promise<{ lang: string; words: string[] }>;
  };
}

/** Who sent a request: the tab (for content scripts), and whether it was one of wordfinch's own pages. */
export interface Sender { tabId?: number; extensionPage?: boolean }

const ADMIN = new Set(["ankiLogin", "ankiLogout", "ankiResolve", "exportStatuses", "importStatuses", "setAiKey", "aiKeyStatus", "aiModels",
  "installDictionary", "removeDictionary", "addList"]);

/** The background's request handler. Never rejects: errors become { error } replies. */
export function createHandler(deps: HandlerDeps) {
  let store: Promise<StatusStore> | null = null;
  const db = () => (store ??= deps.store().catch((e) => { store = null; throw e; }));
  const stats = { analyze: 0 };
  /** Per tab: the last video's subtitle tracks its page saw (for a player in a frame of another origin). */
  const tracks = new Map<number, { id: string; data: unknown }>();
  const catalogue = () => {
    if (!deps.catalogue) throw new Error("the catalogue isn't available here");
    return deps.catalogue;
  };
  const anki = () => {
    if (!deps.anki) throw new Error("Anki isn't available here");
    return deps.anki;
  };

  async function setStatus(lang: string, changes: Record<string, Status>) {
    const previous = await (await db()).set(lang, changes);
    deps.broadcast({ type: "statusesChanged", lang, changes });
    return previous;
  }

  async function handle(req: Request, sender: Sender): Promise<unknown> {
    // Account and whole-collection requests only from wordfinch's own pages, never from a web page's tab.
    if (ADMIN.has(req.type) && !sender.extensionPage) throw new Error(`${req.type} is only available from wordfinch's settings page`);
    switch (req.type) {
      case "analyze": {
        stats.analyze++;
        const pack = await deps.getPack(req.lang);
        const tokens = req.texts.map((t) => pack.segment(t));
        const keys = [...new Set(tokens.flat().flatMap((t) => (t.key === null ? [] : [t.key])))];
        const statuses = await (await db()).get(req.lang, keys);
        const readings = new Map(keys.map((k) => [k, pack.readingOf?.(k) ?? null]));
        const bySurface = new Map<string, ReturnType<NonNullable<typeof pack.readingOfSurface>>>();
        return tokens.map((list, n) => list.map((t): AnalyzedToken => {
          if (t.key === null) return { ...t, status: "unknown" };
          let segments = readings.get(t.key);
          if (pack.readingOfSurface) {
            const surface = req.texts[n].slice(t.start, t.end);
            if (surface !== t.key) {
              const k = `${surface}\u0000${t.key}`;
              if (!bySurface.has(k)) bySurface.set(k, pack.readingOfSurface(surface, t.key));
              segments = bySurface.get(k) ?? null;
            }
          }
          return segments ? { ...t, status: statuses.get(t.key)!, segments } : { ...t, status: statuses.get(t.key)! };
        }));
      }
      case "setVideoTracks":
        if (sender.tabId === undefined) throw new Error("video tracks are kept per tab");
        tracks.set(sender.tabId, { id: req.id, data: req.data });
        return null;
      case "videoTracks":
        return (sender.tabId !== undefined && tracks.get(sender.tabId)) || null;
      case "fetchSubtitle":
        if (!deps.fetchSubtitle) throw new Error("subtitle downloads aren't available here");
        return deps.fetchSubtitle(req.url);
      case "catalogue":
        return { items: CATALOGUE, installed: deps.catalogue ? await deps.catalogue.installed() : {} };
      case "installedLanguages":
        return deps.catalogue ? Object.keys(await deps.catalogue.installed()) : [];
      case "installDictionary": {
        const r = await catalogue().install(req.id, req.url || req.upload ? { url: req.url, upload: req.upload, name: req.name } : undefined);
        deps.broadcast({ type: "languagesChanged" });
        return r;
      }
      case "removeDictionary":
        await catalogue().remove(req.id);
        deps.broadcast({ type: "languagesChanged" });
        return null;
      case "addList": {
        const { lang, words } = await catalogue().listWords(req.id);
        const pack = await deps.getPack(lang);
        const changes: Record<string, Status> = {};
        for (const w of words) changes[pack.normalize(w)] = req.status;
        await setStatus(lang, changes);
        return Object.keys(changes).length;
      }
      case "explain": {
        if (!deps.explain) throw new Error("AI explanations aren't available here");
        const { type: _, ...input } = req;
        return deps.explain(input);
      }
      case "setAiKey":
        if (!deps.aiKey) throw new Error("AI explanations aren't available here");
        await deps.aiKey.set(req.provider ?? "claude", req.key.trim());
        return null;
      case "aiModels":
        if (!deps.aiModels) throw new Error("AI explanations aren't available here");
        return deps.aiModels(req.provider);
      case "aiKeyStatus": {
        const key = (await deps.aiKey?.get(req.provider ?? "claude")) ?? "";
        return { set: !!key, hint: key ? `…${key.slice(-3)}` : "" };
      }
      case "lookup":
        return (await deps.getPack(req.lang)).lookup(req.text);
      case "setStatus":
        return setStatus(req.lang, req.changes);
      case "score":
        if (sender.tabId !== undefined) deps.setBadge(sender.tabId, req.score.percent === null ? "" : String(req.score.percent));
        return null;
      case "exportStatuses":
        return (await db()).exportAll();
      case "importStatuses": {
        const s = await db();
        const before = (await s.exportAll()).statuses;
        const n = await s.importAll(req.data, req.mode);
        // tell every page to repaint: words that are gone become unknown, then the current state
        const byLang = new Map<string, Record<string, Status>>();
        for (const r of before) {
          if (!byLang.has(r.lang)) byLang.set(r.lang, {});
          byLang.get(r.lang)![r.key] = "unknown";
        }
        for (const r of (await s.exportAll()).statuses) {
          if (!byLang.has(r.lang)) byLang.set(r.lang, {});
          byLang.get(r.lang)![r.key] = r.status;
        }
        for (const [lang, changes] of byLang) deps.broadcast({ type: "statusesChanged", lang, changes });
        return n;
      }
      case "importWordList": {
        const pack = await deps.getPack(req.lang);
        const changes: Record<string, Status> = {};
        for (const w of parseWordList(req.text, req.column)) changes[pack.normalize(w)] = req.status;
        await setStatus(req.lang, changes);
        return Object.keys(changes).length;
      }
      case "stats":
        return { ...stats };
      case "listStatus": return (await db()).keysWith(req.lang, req.status);
      case "translate":
        if (!deps.translate) throw new Error("translation isn't available here");
        if (req.lang) {
          const pack = await deps.getPack(req.lang);
          await pack.load();
          if (pack.forTranslation) return deps.translate(pack.translateAs ?? req.from, req.to, req.texts.map((t) => pack.forTranslation!(t)), sender.tabId);
        }
        return deps.translate(req.from, req.to, req.texts, sender.tabId);
      case "ankiStatus": return anki().status();
      case "ankiSync": return anki().sync();
      case "ankiProbe": return anki().probe();
      case "ankiLogin": return anki().login(req.username, req.password, req.endpoint);
      case "ankiLogout": return anki().logout();
      case "ankiResolve": return anki().resolve(req.direction);
      case "saveCard": return anki().saveCard(req);
      default:
        throw new Error(`unknown request "${(req as { type?: unknown }).type}"`);
    }
  }

  return async (req: Request, sender: Sender): Promise<unknown> => {
    try {
      return await handle(req, sender);
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  };
}
