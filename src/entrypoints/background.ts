import { AnkiLink, type NativePort } from "../core/anki-link";
import { createAnkiConnect } from "../core/anki-connect";
import { browserConsent, FOR_AI, FOR_ANKIWEB, NO_CONSENT_AI, NO_CONSENT_ANKIWEB } from "../core/data-consent";
import { createAnkiSync, type AnkiLinkLike, type AnkiStatus } from "../core/anki-sync";
import { createHandler } from "../core/handler";
import type { Request, TabMessage } from "../core/messages";
import { FINCH, loadSettings, saveSettings } from "../core/settings";
import { StatusStore } from "../core/statuses";
import type { LanguagePack } from "../core/types";
import { LANGUAGES } from "../packs/detect";
import { dictionaries, forgetPack, getPack } from "../packs/registry";
import { CATALOGUE, listWords, type DictionaryItem, type ListItem } from "../catalogue/catalogue";
import { installDictionary } from "../catalogue/install";
import { sources, WorkerHost } from "../mt/host";
import { explain as explainWithClaude, type ExplainInput } from "../core/ai";
import { explainCompatible, listModels, provider as providerInfo, providerBase } from "../core/ai-providers";

const ALARM = "wordfinch-anki-sync";

export default defineBackground(() => {
  let storeP: Promise<StatusStore> | null = null;
  const store = () => (storeP ??= StatusStore.open().catch((e) => { storeP = null; throw e; }));

  // Packs learn the words the user studies in Anki once per background start, before first use.
  const seeded = new Set<string>();
  const pack = async (id: string): Promise<LanguagePack> => {
    const p = await getPack(id);
    if (!seeded.has(id)) {
      seeded.add(id);
      p.addWords?.(await (await store()).ankiKeys(id));
    }
    return p;
  };

  const broadcast = (msg: TabMessage) => {
    browser.tabs.query({}).then((tabs) => {
      for (const t of tabs) if (t.id !== undefined) browser.tabs.sendMessage(t.id, msg).catch(() => {});
    });
    browser.runtime.sendMessage(msg).catch(() => {});   // Wordfinch's own pages (the video file player)
  };

  const consent = browserConsent();   // Firefox's data collection permissions
  const link = new AnkiLink(() => {
    const port = browser.runtime.connectNative("wordfinch") as unknown as NativePort;
    // Chromium reports why a native port closed only through runtime.lastError, during onDisconnect.
    port.onDisconnect.addListener(() => {
      if (!port.error && browser.runtime.lastError) port.error = browser.runtime.lastError;
    });
    return port;
  }, { idleMs: 30_000 });   // let the helper go when idle, so another browser can use the collection
  if (import.meta.env.MODE === "test") ankiLink = link;
  // Or desktop Anki through AnkiConnect (no helper); which one, the settings say per request.
  const ADDED = "ankiConnectAdded";
  const ankiConnect = createAnkiConnect({
    url: async () => (await loadSettings()).anki.ankiConnectUrl,
    fetch: (input, init) => fetch(input, init),
    added: {
      get: async (uid) => ((await browser.storage.local.get(ADDED))[ADDED] as Record<string, number> | undefined)?.[uid],
      set: async (uid, noteId) => {
        const all = ((await browser.storage.local.get(ADDED))[ADDED] as Record<string, number> | undefined) ?? {};
        await browser.storage.local.set({ [ADDED]: { ...all, [uid]: noteId } });
      },
    },
  });
  const ankiVia: AnkiLinkLike = {
    async request<T>(cmd: string, args?: Record<string, unknown>, timeoutMs?: number): Promise<T> {
      const via = (await loadSettings()).anki.via;
      // The helper sends the login and cards to AnkiWeb: only with Firefox's permission. Without it
      // the settings show the login form, whose button asks.
      if (via === "helper" && ["login", "sync", "resolveFullSync"].includes(cmd) && !(await consent.has(FOR_ANKIWEB))) {
        if (cmd === "login") throw new Error(NO_CONSENT_ANKIWEB);
        return { status: "loggedOut", message: NO_CONSENT_ANKIWEB, fullSync: null, lastSync: null } as T;
      }
      return (via === "ankiconnect" ? ankiConnect : link).request<T>(cmd, args, timeoutMs);
    },
    close: () => link.close(),
  };
  const anki = createAnkiSync({
    link: ankiVia, store, settings: loadSettings, getPack: pack, broadcast, languages: LANGUAGES.map((l) => l.id),
    persist: (s) => { browser.storage.local.set({ ankiStatus: s }).catch(() => {}); },
    restore: async () => (await browser.storage.local.get("ankiStatus")).ankiStatus as AnkiStatus | undefined,
  });

  // In-browser translation (Mozilla's engine): Firefox runs the worker here; Chromium's service
  // worker can't start workers, so an offscreen document runs it.
  let host: WorkerHost | null = null;
  let nextReq = 1;
  const progressTo = new Map<number, number | undefined>();
  const offscreen = (browser as unknown as { offscreen?: {
    hasDocument?(): Promise<boolean>; createDocument(o: { url: string; reasons: string[]; justification: string }): Promise<void>;
  } }).offscreen;
  let offscreenReady: Promise<void> | null = null;
  const tellTab = (tabId: number | undefined, loaded: number, total: number) => {
    if (tabId === undefined) return;
    browser.tabs.sendMessage(tabId, { type: "mtProgress", loaded, total }).catch(() => {});
    browser.runtime.sendMessage({ type: "mtProgress", loaded, total, tabId }).catch(() => {});   // the player page
  };
  async function translate(from: string, to: string, texts: string[], tabId?: number): Promise<string[]> {
    if (import.meta.env.MODE === "test" && (await browser.storage.local.get("__fakeMt")).__fakeMt) return texts.map((t) => `[${to}] ${t}`);
    const src = await sources();
    if (!offscreen) {
      host ??= new WorkerHost();
      return host.translate(from, to, texts, src, (l, t) => tellTab(tabId, l, t));
    }
    offscreenReady ??= (async () => {
      if (await offscreen.hasDocument?.()) return;
      await offscreen.createDocument({ url: "offscreen.html", reasons: ["WORKERS"], justification: "Runs the translation engine for subtitles" });
    })().catch((e) => { offscreenReady = null; throw e; });
    await offscreenReady;
    const reqId = nextReq++;
    progressTo.set(reqId, tabId);
    try {
      const r = await browser.runtime.sendMessage({ target: "offscreen", type: "translate", reqId, from, to, texts, sources: src }) as { result?: string[]; error?: string };
      if (!r || r.error) throw new Error(r?.error ?? "the translation engine didn't answer");
      return r.result!;
    } finally {
      progressTo.delete(reqId);
    }
  }

  // AI explanations: here, so the user's API key never reaches a page
  async function explain(input: ExplainInput): Promise<string> {
    const settings = await loadSettings();
    if (!settings.ai.enabled) throw new Error("AI explanations are off: turn them on in Wordfinch's settings.");
    if (!(await consent.has(FOR_AI))) throw new Error(NO_CONSENT_AI);
    const p = providerInfo(settings.ai.provider);
    const apiKey = await aiKeys.get(p.id);
    if (p.kind === "claude") {
      const { __aiBase } = await browser.storage.local.get("__aiBase");
      return explainWithClaude(input, {
        apiKey, model: settings.ai.model,
        baseURL: import.meta.env.MODE === "test" && typeof __aiBase === "string" ? __aiBase : undefined,
      });
    }
    return explainCompatible(input, {
      base: providerBase(p.id, settings.ai.customBase), apiKey, model: settings.ai.models[p.id] ?? "",
      name: p.id === "custom" ? "the AI server" : p.name.replace(/ \(.*\)$/, ""), local: p.local, needsKey: p.key,
    });
  }

  /** API keys, one per provider, in this browser's extension storage (Claude's under its old name). */
  const aiKeys = {
    async get(provider: string): Promise<string> {
      if (provider === "claude") return String((await browser.storage.local.get("aiKey")).aiKey ?? "");
      const { aiKeys: all } = await browser.storage.local.get("aiKeys");
      return String((all as Record<string, string> | undefined)?.[provider] ?? "");
    },
    async set(provider: string, key: string): Promise<void> {
      if (provider === "claude") { await (key ? browser.storage.local.set({ aiKey: key }) : browser.storage.local.remove("aiKey")); return; }
      const { aiKeys: all } = await browser.storage.local.get("aiKeys");
      const next = { ...(all as Record<string, string> | undefined) };
      if (key) next[provider] = key; else delete next[provider];
      await browser.storage.local.set({ aiKeys: next });
    },
  };

  // The catalogue: dictionaries and word lists, downloaded from their sources when asked
  const item = <K extends "dictionary" | "list">(id: string, kind: K) => {
    const it = CATALOGUE.find((i) => i.id === id && i.kind === kind);
    if (!it) throw new Error(`nothing called ${id} in the catalogue`);
    return it as K extends "dictionary" ? DictionaryItem : ListItem;
  };
  /** Test builds: sources come from a stand-in server (base/catalogue/<host>/<path>). */
  const sourceUrl = async (url: string) => {
    if (import.meta.env.MODE !== "test") return url;
    const { __catalogueBase } = await browser.storage.local.get("__catalogueBase");
    if (typeof __catalogueBase !== "string") return url;
    const u = new URL(url);
    return `${__catalogueBase}/catalogue/${u.host}${u.pathname}`;
  };
  const catalogue = {
    installed: () => dictionaries.installed(),
    async install(id: string, own?: { url?: string; upload?: string; name?: string }) {
      const catalogued = item(id, "dictionary");
      // the user's own copy of the first source: a link, or a file the settings page kept for us
      const UPLOAD = "wordfinch-upload:";
      const ownUrl = own?.upload ? UPLOAD + own.upload : own?.url;
      if (ownUrl && !/^(https?:|wordfinch-upload:)/.test(ownUrl)) throw new Error("the link has to start with http:// or https://");
      const it = ownUrl ? { ...catalogued, sources: [{ ...catalogued.sources[0], url: ownUrl }, ...catalogued.sources.slice(1)] } : catalogued;
      const urls = new Map(await Promise.all(catalogued.sources.slice(ownUrl ? 1 : 0).map(async (s) => [s.url, await sourceUrl(s.url)] as const)));
      const uploaded = own?.upload ? await dictionaries.takeUpload(own.upload) : null;
      if (own?.upload && !uploaded) throw new Error("the file went missing; pick it again");
      const r = await installDictionary(it, dictionaries, {
        fetch: (u, init) => (uploaded && String(u) === ownUrl ? Promise.resolve(new Response(uploaded)) : fetch(u, init)),
        own: ownUrl ? { name: own?.name || own?.url || "your file", url: own?.url } : undefined,
        rewrite: (u) => urls.get(u) ?? u,
        progress: (done) => { browser.runtime.sendMessage({ type: "catalogueProgress", id, done }).catch(() => {}); },
      });
      forgetPack(it.lang);
      return r;
    },
    async remove(id: string) {
      const it = item(id, "dictionary");
      if ((await dictionaries.installed())[it.lang]?.id === id) await dictionaries.remove(it.lang);
      forgetPack(it.lang);
    },
    async listWords(id: string) {
      const it = item(id, "list");
      if (it.format === "dictionary-rank") {   // from the installed dictionary itself
        const p = await pack(it.lang);
        if (!p.ranked) throw new Error(`${it.group}: the dictionary has no ranking`);
        return { lang: it.lang, words: p.ranked(...(it.range ?? [1, 48]) as [number, number]) };
      }
      const res = await fetch(await sourceUrl(it.url));
      if (!res.ok) throw new Error(`couldn't download ${it.group} ${it.name} (${res.status})`);
      return { lang: it.lang, words: listWords(it, await res.text()) };
    },
  };

  const handler = createHandler({
    getPack: pack,
    store,
    setBadge(tabId, text) {
      browser.action.setBadgeText({ tabId, text }).catch(() => {});
      browser.action.setBadgeBackgroundColor({ tabId, color: FINCH.surface1 }).catch(() => {});
      browser.action.setBadgeTextColor?.({ tabId, color: FINCH.text })?.catch(() => {});
    },
    broadcast,
    anki,
    translate,
    explain,
    catalogue,
    // subtitle files for a player frame that can't fetch them itself: only from the video sites' own hosts
    async fetchSubtitle(url: string) {
      const u = new URL(url);
      const ok = u.protocol === "https:" && /(^|\.)(crunchyroll\.com|vrv\.co|crunchyrollsvc\.com)$/.test(u.hostname);
      if (!ok && !(import.meta.env.MODE === "test" && u.hostname === "127.0.0.1")) throw new Error("not a subtitle file Wordfinch fetches");
      const res = await fetch(u.href);
      if (!res.ok) throw new Error(`couldn't download the subtitles (${res.status})`);
      return res.text();
    },
    aiKey: aiKeys,
    aiModels: async (id) => {
      const p = providerInfo(id);
      if (p.kind === "claude") return ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
      const settings = await loadSettings();
      return listModels({ base: providerBase(p.id, settings.ai.customBase), apiKey: await aiKeys.get(p.id) });
    },
  });

  // Sync when the browser starts, every few minutes, and when Anki gets switched on.
  async function schedule() {
    const s = await loadSettings();
    if (s.anki.enabled) browser.alarms.create(ALARM, { periodInMinutes: s.anki.syncMinutes });
    else await browser.alarms.clear(ALARM);
  }
  browser.runtime.onStartup.addListener(() => { schedule(); anki.sync(); });
  browser.runtime.onInstalled.addListener(({ reason }) => {
    schedule();
    // first install: the setup guide (dictionary, word lists, Anki, …); not in test builds
    if (reason === "install" && import.meta.env.MODE !== "test") void browser.tabs.create({ url: browser.runtime.getURL("/setup.html") });
  });
  browser.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) anki.sync(); });
  browser.storage.onChanged.addListener(async (changes, area) => {
    if (!(area === "local" && "settings" in changes) && area !== "managed") return;
    const old = (changes.settings?.oldValue as { anki?: { enabled?: boolean; via?: string } } | undefined)?.anki;
    const now = (await loadSettings()).anki;
    await schedule();
    // switched on, or switched between the helper and AnkiConnect
    if (now.enabled && (!old?.enabled || (old.via ?? "helper") !== now.via)) anki.sync();
  });

  browser.runtime.onMessage.addListener((req: unknown, sender) => {
    if (!req || typeof req !== "object" || !("type" in req)) return undefined;
    if ((req as { target?: string }).target === "offscreen") return undefined;   // for the offscreen document
    if ((req as { type: string }).type === "mtProgressRelay") {   // progress from the offscreen document
      const m = req as unknown as { reqId: number; loaded: number; total: number };
      if (progressTo.has(m.reqId)) tellTab(progressTo.get(m.reqId), m.loaded, m.total);
      return undefined;
    }
    if (import.meta.env.MODE === "test") {
      if ((req as Request).type === "analyze" && failAnalyze > 0) {
        failAnalyze--;
        return Promise.reject(new Error("test: analyze failed"));
      }
      const test = testRequest(req as { type: string; [k: string]: unknown }, sender.tab?.id);
      if (test) return test;
    }
    return handler(req as Request, { tabId: sender.tab?.id, extensionPage: sender.url?.startsWith(browser.runtime.getURL("/")) ?? false });
  });
});

/** Test builds only: how many upcoming analyze requests fail. */
let failAnalyze = 0;
/** Test builds only: the helper link, so tests can release the collection. */
let ankiLink: AnkiLink | null = null;

/** Test builds only: hooks the end-to-end tests use. */
function testRequest(req: { type: string; [k: string]: unknown }, tabId?: number): Promise<unknown> | null {
  switch (req.type) {
    case "__openPage":
      return browser.tabs.create({ url: browser.runtime.getURL(req.path as "/") }).then(() => null);
    case "__saveSettings":
      return saveSettings(req.patch).then(() => null);
    case "__getSettings":
      return loadSettings();
    case "__managedStub":
      return (req.value === null
        ? browser.storage.local.remove("__managedStub")
        : browser.storage.local.set({ __managedStub: req.value })).then(() => null);
    case "__tabId":
      return Promise.resolve(tabId ?? null);
    case "__failAnalyze":
      failAnalyze = req.count as number;
      return Promise.resolve(null);
    case "__collectUnknown":
      return tabId === undefined ? Promise.resolve(null) : browser.tabs.sendMessage(tabId, { type: "collectUnknown" });
    case "__catalogueBase":   // a stand-in for the catalogue's sources
      return (req.value === null ? browser.storage.local.remove("__catalogueBase") : browser.storage.local.set({ __catalogueBase: req.value })).then(() => null);
    case "__preinstall": {   // the test dictionary, ready-built (tests that aren't about installing start with it)
      return (async () => {
        const res = await fetch(String(req.url));
        const text = await new Response(res.body!.pipeThrough(new DecompressionStream("gzip"))).text();
        await dictionaries.save({ id: String(req.id), lang: String(req.lang), entries: text.split("\n").length - 1 }, text);
        forgetPack(String(req.lang));
        return null;
      })();
    }
    case "__aiBase":   // a stand-in for Claude's API
      return (req.value === null ? browser.storage.local.remove("__aiBase") : browser.storage.local.set({ __aiBase: req.value })).then(() => null);
    case "__fakeMt":   // a stand-in translator: "[to] text"
      return (req.value ? browser.storage.local.set({ __fakeMt: true }) : browser.storage.local.remove("__fakeMt")).then(() => null);
    case "__mtBase":
      return (req.value === null ? browser.storage.local.remove("__mtBase") : browser.storage.local.set({ __mtBase: req.value })).then(() => null);
    case "__ankiClose":
      ankiLink?.close();
      return Promise.resolve(null);
    case "__score":
      return tabId === undefined ? Promise.resolve(null) : browser.tabs.sendMessage(tabId, { type: "getScore" });
  }
  return null;
}
