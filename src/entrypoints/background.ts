import { AnkiLink, type NativePort } from "../core/anki-link";
import { createAnkiSync, type AnkiStatus } from "../core/anki-sync";
import { createHandler } from "../core/handler";
import type { Request, TabMessage } from "../core/messages";
import { loadSettings, MOCHA, saveSettings } from "../core/settings";
import { StatusStore } from "../core/statuses";
import type { LanguagePack } from "../core/types";
import { LANGUAGES } from "../packs/detect";
import { getPack } from "../packs/registry";

const ALARM = "glean-anki-sync";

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
  };

  const link = new AnkiLink(() => {
    const port = browser.runtime.connectNative("glean") as unknown as NativePort;
    // Chromium reports why a native port closed only through runtime.lastError, during onDisconnect.
    port.onDisconnect.addListener(() => {
      if (!port.error && browser.runtime.lastError) port.error = browser.runtime.lastError;
    });
    return port;
  }, { idleMs: 30_000 });   // let the helper go when idle, so another browser can use the collection
  if (import.meta.env.MODE === "test") ankiLink = link;
  const anki = createAnkiSync({
    link, store, settings: loadSettings, getPack: pack, broadcast, languages: LANGUAGES.map((l) => l.id),
    persist: (s) => { browser.storage.local.set({ ankiStatus: s }).catch(() => {}); },
    restore: async () => (await browser.storage.local.get("ankiStatus")).ankiStatus as AnkiStatus | undefined,
  });

  const handler = createHandler({
    getPack: pack,
    store,
    setBadge(tabId, text) {
      browser.action.setBadgeText({ tabId, text }).catch(() => {});
      browser.action.setBadgeBackgroundColor({ tabId, color: MOCHA.surface1 }).catch(() => {});
      browser.action.setBadgeTextColor?.({ tabId, color: MOCHA.text })?.catch(() => {});
    },
    broadcast,
    anki,
  });

  // Sync when the browser starts, every few minutes, and when Anki gets switched on.
  async function schedule() {
    const s = await loadSettings();
    if (s.anki.enabled) browser.alarms.create(ALARM, { periodInMinutes: s.anki.syncMinutes });
    else await browser.alarms.clear(ALARM);
  }
  browser.runtime.onStartup.addListener(() => { schedule(); anki.sync(); });
  browser.runtime.onInstalled.addListener(() => { schedule(); });
  browser.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) anki.sync(); });
  browser.storage.onChanged.addListener(async (changes, area) => {
    if (!(area === "local" && "settings" in changes) && area !== "managed") return;
    const before = (changes.settings?.oldValue as { anki?: { enabled?: boolean } } | undefined)?.anki?.enabled;
    const after = (await loadSettings()).anki.enabled;
    await schedule();
    if (after && !before) anki.sync();
  });

  browser.runtime.onMessage.addListener((req: unknown, sender) => {
    if (!req || typeof req !== "object" || !("type" in req)) return undefined;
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
    case "__ankiClose":
      ankiLink?.close();
      return Promise.resolve(null);
    case "__score":
      return tabId === undefined ? Promise.resolve(null) : browser.tabs.sendMessage(tabId, { type: "getScore" });
  }
  return null;
}
