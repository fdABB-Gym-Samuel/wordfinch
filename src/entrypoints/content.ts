import type { TabMessage } from "../core/messages";
import { loadSettings, type Settings } from "../core/settings";
import { PageController } from "../page/controller";
import { PopupController } from "../page/popup";
import { VideoController } from "../video/controller";
import type { VideoSite } from "../video/site";
import { YouTubeSite } from "../sites/youtube/site";
import { BilibiliSite } from "../sites/bilibili/site";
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
      popup.onOpen = (el) => video?.onPopupOpen(el);
      popup.onClose = () => video?.onPopupClose();
      popup.cardExtras = async (el) => (video ? video.cardFor(el) : null);
      popup.start().catch((e) => console.warn("wordfinch: popup failed to start", e));
    };

    // video sites: Wordfinch's own subtitles (they're page text, so the reader above handles their words)
    let video: VideoController | null = null;
    const site: VideoSite | null = YouTubeSite.here() ? new YouTubeSite() : BilibiliSite.here() ? new BilibiliSite() : null;
    if (site) {
      video = new VideoController(settings, site, { startPage: start, preset: (node, tokens) => controller?.preset(node, tokens) });
      video.start();
    }

    browser.runtime.onMessage.addListener((msg: unknown) => {
      const m = msg as TabMessage;
      switch (m?.type) {
        case "statusesChanged":
          if (controller?.lang === m.lang) { controller.applyChanges(m.changes); popup?.onChanges(m.changes); }
          video?.applyChanges(m.lang, m.changes);
          return undefined;
        case "collectUnknown":
          return Promise.resolve(controller ? { lang: controller.lang, keys: controller.allKeys("unknown") } : null);
        case "mtProgress":
          video?.onTranslateProgress(m.loaded, m.total);
          return undefined;
        case "getVideo":
          return Promise.resolve(video ? { state: video.state } : null);
        case "getScore":
          return Promise.resolve(video?.score() ?? (controller ? controller.score() : null));   // on a video: the video's
      }
      return undefined;
    });

    browser.storage.onChanged.addListener(async (changes, area) => {
      if (!("settings" in changes) && area !== "managed") return;
      settings = await loadSettings();
      controller?.updateSettings(settings);
      popup?.updateSettings(settings);
      video?.updateSettings(settings);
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
