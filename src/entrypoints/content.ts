import { loadSettings, type Settings } from "../core/settings";
import { runWordfinch } from "../page/app";
import type { VideoSite } from "../video/site";
import { YouTubeSite } from "../sites/youtube/site";
import { BilibiliSite } from "../sites/bilibili/site";
import { NetflixSite } from "../sites/netflix/site";
import { CrunchyrollSite } from "../sites/crunchyroll/site";
import { StreamSite } from "../sites/stream/site";
import { SpotifyLyrics } from "../sites/spotify/lyrics";

export default defineContentScript({
  matches: ["<all_urls>"],
  runAt: "document_idle",
  cssInjectionMode: "ui",
  async main(ctx) {
    if (import.meta.env.MODE === "test") {
      document.documentElement.dataset.wordfinch = "ready";   // tests wait for this; release builds leave pages alone
      testRelay();
    }

    const settings = await loadSettings();
    if (settings.disabledSites.includes(location.hostname)) return;
    const site: VideoSite | null = YouTubeSite.here() ? new YouTubeSite() : BilibiliSite.here() ? new BilibiliSite()
      : NetflixSite.here() ? new NetflixSite() : CrunchyrollSite.here() ? new CrunchyrollSite() : StreamSite.here();
    await runWordfinch(ctx, site, { lyrics: site ? null : SpotifyLyrics.here(settings) });
  },
});

/** Test builds only: lets end-to-end tests talk to the background from page script. */
function testRelay() {
  addEventListener("message", async (e) => {
    if (e.source !== window || !e.data?.wordfinchTest) return;
    const res = await browser.runtime.sendMessage(e.data.req);
    postMessage({ wordfinchTestReply: e.data.wordfinchTest, res }, "*");
  });
}

export type { Settings };
