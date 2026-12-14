import { createHandler } from "../core/handler";
import type { Request, TabMessage } from "../core/messages";
import { MOCHA, saveSettings } from "../core/settings";
import { StatusStore } from "../core/statuses";
import { getPack } from "../packs/registry";

export default defineBackground(() => {
  const handler = createHandler({
    getPack,
    store: () => StatusStore.open(),
    setBadge(tabId, text) {
      browser.action.setBadgeText({ tabId, text }).catch(() => {});
      browser.action.setBadgeBackgroundColor({ tabId, color: MOCHA.surface1 }).catch(() => {});
      browser.action.setBadgeTextColor?.({ tabId, color: MOCHA.text })?.catch(() => {});
    },
    broadcast(msg: TabMessage) {
      browser.tabs.query({}).then((tabs) => {
        for (const t of tabs) if (t.id !== undefined) browser.tabs.sendMessage(t.id, msg).catch(() => {});
      });
    },
  });

  browser.runtime.onMessage.addListener((req: unknown, sender) => {
    if (!req || typeof req !== "object" || !("type" in req)) return undefined;
    if (import.meta.env.MODE === "test") {
      const test = testRequest(req as { type: string; [k: string]: unknown }, sender.tab?.id);
      if (test) return test;
    }
    if (import.meta.env.MODE === "test" && (req as Request).type === "analyze" && failAnalyze > 0) {
      failAnalyze--;
      return Promise.reject(new Error("test: analyze failed"));
    }
    return handler(req as Request, { tabId: sender.tab?.id });
  });
});

/** Test builds only: how many upcoming analyze requests fail. */
let failAnalyze = 0;

/** Test builds only: hooks the end-to-end tests use. */
function testRequest(req: { type: string; [k: string]: unknown }, tabId?: number): Promise<unknown> | null {
  switch (req.type) {
    case "__openPage":
      return browser.tabs.create({ url: browser.runtime.getURL(req.path as "/") }).then(() => null);
    case "__saveSettings":
      return saveSettings(req.patch).then(() => null);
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
    case "__score":
      return tabId === undefined ? Promise.resolve(null) : browser.tabs.sendMessage(tabId, { type: "getScore" });
  }
  return null;
}
