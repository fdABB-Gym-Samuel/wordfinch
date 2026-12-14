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
    if (import.meta.env.MODE === "test" && (req as { type?: string })?.type === "__openPage") {
      return browser.tabs.create({ url: browser.runtime.getURL((req as { path: string }).path as "/") }).then(() => null);
    }
    if (import.meta.env.MODE === "test" && (req as { type?: string })?.type === "__saveSettings") {
      return saveSettings((req as { patch: unknown }).patch).then(() => null);
    }
    if (!req || typeof req !== "object" || !("type" in req)) return undefined;
    return handler(req as Request, { tabId: sender.tab?.id });
  });
});
