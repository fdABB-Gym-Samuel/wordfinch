// Crunchyroll's player frame (static.crunchyroll.com): Wordfinch's subtitles where the video is.
import { loadSettings } from "../core/settings";
import { runWordfinch } from "../page/app";
import { CrunchyrollSite } from "../sites/crunchyroll/site";

export default defineContentScript({
  matches: import.meta.env.MODE === "test" ? ["https://static.crunchyroll.com/*", "http://127.0.0.1/*"] : ["https://static.crunchyroll.com/*"],
  allFrames: true,
  runAt: "document_idle",
  cssInjectionMode: "ui",
  async main(ctx) {
    if (window === window.top || !CrunchyrollSite.here()) return;
    const settings = await loadSettings();
    if (settings.disabledSites.includes("www.crunchyroll.com")) return;
    await runWordfinch(ctx, new CrunchyrollSite());
  },
});
