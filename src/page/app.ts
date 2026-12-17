// Wordfinch on a page: the word layer and popup, plus subtitles when the page is a video site.
// Started by the content script on web pages, and by Wordfinch's own player page (local files).
import type { ContentScriptContext } from "wxt/utils/content-script-context";
import { send, type TabMessage } from "../core/messages";
import { loadSettings } from "../core/settings";
import { detectLanguage } from "../packs/detect";
import { VideoController } from "../video/controller";
import type { VideoSite } from "../video/site";
import type { SpotifyLyrics } from "../sites/spotify/lyrics";
import { PageController } from "./controller";
import { PopupController } from "./popup";

const SAMPLE = 20_000;
const WATCH_MS = 60_000;
const WATCH_CHARS = 50_000;

/** site: the video site this page is (or null). tabId: set on extension pages, which get the
 *  background's messages as extension messages (with the tab they're for) instead of tab messages.
 *  lyrics: a music player's lyrics view (Spotify), read in the lyrics' language.
 *  Returns how to stop: the page as it was (Wordfinch switched off for the site, or everywhere). */
export async function runWordfinch(ctx: ContentScriptContext, site: VideoSite | null,
  opts: { tabId?: number; lyrics?: SpotifyLyrics | null } = {}): Promise<() => void> {
  const lyrics = opts.lyrics ?? null;
  let settings = await loadSettings();
  // only languages whose dictionary is installed (from the catalogue)
  let installed = await send({ type: "installedLanguages" }).catch(() => [] as string[]);

  let controller: PageController | null = null;
  let popup: PopupController | null = null;
  /** Switched off (for this site or everywhere): nothing starts any more. */
  let stopped = false;
  const start = (lang: string) => {
    if (controller || stopped) return;
    controller = new PageController(lang, settings);
    controller.start();
    popup = new PopupController(ctx, controller, settings);
    popup.onOpen = (el) => video?.onPopupOpen(el);
    popup.onClose = () => video?.onPopupClose();
    popup.cardExtras = async (el) => (video ? video.cardFor(el) : lyrics?.cardFor(el) ?? null);
    popup.swallowClick = (el) => lyrics?.owns(el) ?? false;
    popup.start().catch((e) => console.warn("wordfinch: popup failed to start", e));
  };
  /** Read the page in another language (a song in another language than the last). */
  const use = (lang: string) => {
    if (controller?.lang === lang) return;
    popup?.destroy();
    controller?.stop();
    controller = null;
    popup = null;
    start(lang);
  };
  lyrics?.start({ languages: () => installed, use });

  // video sites: Wordfinch's own subtitles (they're page text, so the reader above handles their words)
  let video: VideoController | null = null;
  if (site) {
    video = new VideoController(settings, site, {
      startPage: start, preset: (node, tokens) => controller?.preset(node, tokens),
      hasLanguage: (lang) => installed.includes(lang),
      languages: () => installed,
    });
    video.start();
  }

  const onMessage = (msg: unknown, sender: { tab?: unknown }) => {
    const m = msg as TabMessage & { tabId?: number };
    // on an extension page: only the background's messages, and only those for this tab
    if (opts.tabId !== undefined && (sender.tab || (m.tabId !== undefined && m.tabId !== opts.tabId))) return undefined;
    switch (m?.type) {
      case "statusesChanged":
        if (controller?.lang === m.lang) { controller.applyChanges(m.changes); popup?.onChanges(m.changes); }
        video?.applyChanges(m.lang, m.changes);
        return undefined;
      case "collectUnknown":
        return Promise.resolve(controller ? { lang: controller.lang, keys: controller.allKeys("unknown") } : null);
      case "languagesChanged":   // a dictionary was installed or removed
        void send({ type: "installedLanguages" }).then((langs) => {
          installed = langs;
          video?.reload();
          lyrics?.reload();
          if (!controller) {
            const lang = detectLanguage((document.body?.textContent ?? "").slice(0, SAMPLE), installed, document.documentElement.lang);
            if (lang) start(lang);
          }
        }).catch(() => {});
        return undefined;
      case "mtProgress":
        video?.onTranslateProgress(m.loaded, m.total);
        return undefined;
      case "getVideo":
        return Promise.resolve(video ? { state: video.state } : null);
      case "getScore":
        return Promise.resolve(video?.score() ?? (controller ? controller.score() : null));   // on a video: the video's
    }
    return undefined;
  };
  browser.runtime.onMessage.addListener(onMessage);

  const onStorage = async (changes: Record<string, unknown>, area: string) => {
    if (!("settings" in changes) && area !== "managed") return;
    settings = await loadSettings();
    if (stopped) return;
    controller?.updateSettings(settings);
    popup?.updateSettings(settings);
    video?.updateSettings(settings);
    lyrics?.updateSettings(settings);
  };
  browser.storage.onChanged.addListener(onStorage);

  let unwatch = () => {};
  const lang = detectLanguage((document.body?.textContent ?? "").slice(0, SAMPLE), installed, document.documentElement.lang);
  if (lang) start(lang);
  else unwatch = watchForLanguage(start, () => installed);

  return () => {
    if (stopped) return;
    stopped = true;
    unwatch();
    browser.runtime.onMessage.removeListener(onMessage);
    browser.storage.onChanged.removeListener(onStorage);
    lyrics?.stop();
    video?.destroy();
    popup?.destroy();
    controller?.stop();   // the page's own text back, as it was
    controller = null;
    popup = null;
  };
}

/** Pages that get their text later (apps, infinite scroll): look at added text for a while. Returns how to stop. */
function watchForLanguage(start: (lang: string) => void, installed: () => string[]): () => void {
  let seen = 0;
  const mo = new MutationObserver((records) => {
    let text = "";
    for (const r of records) for (const n of r.addedNodes) text += n.textContent ?? "";
    seen += text.length;
    const lang = text ? detectLanguage(text, installed(), document.documentElement.lang) : null;
    if (lang) { mo.disconnect(); start(lang); }
    else if (seen > WATCH_CHARS) mo.disconnect();
  });
  mo.observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(() => mo.disconnect(), WATCH_MS);
  return () => mo.disconnect();
}

