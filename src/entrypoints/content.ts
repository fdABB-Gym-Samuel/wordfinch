import type { TabMessage } from "../core/messages";
import { loadSettings, type Settings } from "../core/settings";
import { PageController } from "../page/controller";
import { PopupController } from "../page/popup";
import { YouTubeController } from "../youtube/controller";
import { detectLanguage } from "../packs/detect";

const SAMPLE = 20_000;
const WATCH_MS = 60_000;
const WATCH_CHARS = 50_000;

export default defineContentScript({
  matches: ["<all_urls>"],
  runAt: "document_idle",
  cssInjectionMode: "ui",
  async main(ctx) {
    if (import.meta.env.MODE === "test") {
      document.documentElement.dataset.wordfinch = "ready";   // tests wait for this; release builds leave pages alone
      testRelay();
    }

    let settings = await loadSettings();
    if (settings.disabledSites.includes(location.hostname)) return;

    let controller: PageController | null = null;
    let popup: PopupController | null = null;
    const start = (lang: string) => {
      if (controller) return;
      controller = new PageController(lang, settings);
      controller.start();
      popup = new PopupController(ctx, controller, settings);
      popup.onOpen = (el) => youtube?.onPopupOpen(el);
      popup.onClose = () => youtube?.onPopupClose();
      popup.cardExtras = async (el) => (youtube ? youtube.cardFor(el) : null);
      popup.start().catch((e) => console.warn("wordfinch: popup failed to start", e));
    };

    // YouTube: wordfinch's own subtitles (they're page text, so the reader above handles their words)
    let youtube: YouTubeController | null = null;
    const isYouTube = /(^|\.)youtube\.com$/.test(location.hostname)
      || (import.meta.env.MODE === "test" && !!document.querySelector("#movie_player[data-wordfinch-fake]"));
    if (isYouTube) {
      youtube = new YouTubeController(settings, { startPage: start, preset: (node, tokens) => controller?.preset(node, tokens) });
      youtube.start();
    }

    browser.runtime.onMessage.addListener((msg: unknown) => {
      const m = msg as TabMessage;
      switch (m?.type) {
        case "statusesChanged":
          if (controller?.lang === m.lang) { controller.applyChanges(m.changes); popup?.onChanges(m.changes); }
          youtube?.applyChanges(m.lang, m.changes);
          return undefined;
        case "collectUnknown":
          return Promise.resolve(controller ? { lang: controller.lang, keys: controller.allKeys("unknown") } : null);
        case "mtProgress":
          youtube?.onTranslateProgress(m.loaded, m.total);
          return undefined;
        case "getVideo":
          return Promise.resolve(youtube ? { state: youtube.state } : null);
        case "getScore":
          return Promise.resolve(youtube?.score() ?? (controller ? controller.score() : null));   // on a video: the video's
      }
      return undefined;
    });

    browser.storage.onChanged.addListener(async (changes, area) => {
      if (!("settings" in changes) && area !== "managed") return;
      settings = await loadSettings();
      controller?.updateSettings(settings);
      popup?.updateSettings(settings);
      youtube?.updateSettings(settings);
    });

    const lang = detectLanguage((document.body?.textContent ?? "").slice(0, SAMPLE));
    if (lang) start(lang);
    else watchForLanguage(start);
  },
});

/** Pages that get their text later (apps, infinite scroll): look at added text for a while. */
function watchForLanguage(start: (lang: string) => void) {
  let seen = 0;
  const mo = new MutationObserver((records) => {
    let text = "";
    for (const r of records) for (const n of r.addedNodes) text += n.textContent ?? "";
    seen += text.length;
    const lang = text ? detectLanguage(text) : null;
    if (lang) { mo.disconnect(); start(lang); }
    else if (seen > WATCH_CHARS) mo.disconnect();
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(() => mo.disconnect(), WATCH_MS);
}

/** Test builds only: lets end-to-end tests talk to the background from page script. */
function testRelay() {
  addEventListener("message", async (e) => {
    if (e.source !== window || !e.data?.wordfinchTest) return;
    const res = await browser.runtime.sendMessage(e.data.req);
    postMessage({ wordfinchTestReply: e.data.wordfinchTest, res }, "*");
  });
}

export type { Settings };
