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

    // Wordfinch runs while it's on (the toolbar's main switch) and on for this site, and starts or stops
    // at once when either changes: no reload. Each start gets fresh site adapters.
    const on = (s: Settings) => s.enabled && !s.disabledSites.includes(location.hostname);
    let stop: (() => void) | null = null;
    let busy: Promise<void> = Promise.resolve();
    const follow = (s: Settings) => {
      busy = busy.then(async () => {
        if (on(s) && !stop) {
          const site: VideoSite | null = YouTubeSite.here() ? new YouTubeSite() : BilibiliSite.here() ? new BilibiliSite()
            : NetflixSite.here() ? new NetflixSite() : CrunchyrollSite.here() ? new CrunchyrollSite() : StreamSite.here();
          stop = await runWordfinch(ctx, site, { lyrics: site ? null : SpotifyLyrics.here(s) });
        } else if (!on(s) && stop) {
          stop();
          stop = null;
        }
      }).catch((e) => console.warn("wordfinch: couldn't switch", e));
    };
    follow(await loadSettings());
    browser.storage.onChanged.addListener((changes, area) => {
      if ("settings" in changes || area === "managed") void loadSettings().then(follow);
    });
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
