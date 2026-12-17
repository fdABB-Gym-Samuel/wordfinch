// YouTube: subtitles come through YouTube's own player (subtitle files need a token only it makes),
// via the page-world script (src/entrypoints/youtube-main.content.ts).
import { LANGUAGES } from "../../packs/detect";
import type { Line } from "../../video/lines";
import type { LoadContext, Loaded, VideoSite } from "../../video/site";
import { YouTubeBridge, subtitleUrl, type Track } from "./bridge";
import { parseJson3 } from "./json3";

/** Pack bcp47 → does a language code belong to it? ("zh" matches zh, zh-Hans, zh-TW, …) */
export const belongs = (code: string, bcp47: string) => code === bcp47 || code.startsWith(bcp47 + "-");

/** The best track for one of Wordfinch's languages: manual before auto-generated. */
export function pickTrack(tracks: Track[], languages: string[] = LANGUAGES.map((l) => l.id)): { track: Track; lang: string } | null {
  for (const id of languages) {
    const mine = tracks.filter((t) => belongs(t.languageCode, id));
    const best = mine.find((t) => t.kind !== "asr") ?? mine[0];
    if (best) return { track: best, lang: id };
  }
  return null;
}

const fake = () => import.meta.env.MODE === "test" && !!document.querySelector("#movie_player[data-wordfinch-fake]");

export class YouTubeSite implements VideoSite {
  id = "youtube" as const;
  name = "YouTube";
  css = ".ytp-caption-window-container, .caption-window { display: none !important; }";
  screenshot = true;
  private bridge = new YouTubeBridge();

  static here(): boolean {
    return /(^|\.)youtube\.com$/.test(location.hostname) || fake();
  }

  current(): string | null {
    if (!fake() && location.pathname !== "/watch") return null;
    return new URLSearchParams(location.search).get("v") ?? "";
  }

  watch(on: { changed(): void; leaving(): void }, signal: AbortSignal): void {
    document.addEventListener("yt-navigate-start", () => on.leaving(), { signal });
    document.addEventListener("yt-navigate-finish", () => on.changed(), { signal });
    addEventListener("popstate", () => on.changed(), { signal });
    // mobile YouTube changes videos without those events: watch the URL too
    let last = location.href;
    const poll = setInterval(() => { if (location.href !== last) { last = location.href; on.changed(); } }, 500);
    signal.addEventListener("abort", () => clearInterval(poll));
  }

  player() { return document.querySelector<HTMLElement>("#movie_player"); }
  video() { return document.querySelector<HTMLVideoElement>("#movie_player video"); }
  transcriptHost() {
    return document.querySelector<HTMLElement>("ytd-watch-flexy #secondary-inner")
      ?? document.querySelector<HTMLElement>("#secondary-inner") ?? document.querySelector<HTMLElement>("#secondary");
  }
  dark() { return document.documentElement.hasAttribute("dark"); }
  adShowing(player: HTMLElement) { return player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting"); }
  record(start: number, end: number, clip?: boolean) { return this.bridge.record(start, end, clip); }
  link(t: number) {
    const url = new URL(location.href);
    url.searchParams.set("t", `${Math.floor(t)}s`);
    return url.href;
  }
  destroy() { this.bridge.destroy(); }

  async load({ wanted, stale, translation: tl, languages, log }: LoadContext): Promise<Loaded | null> {
    // the player and its response for this video (right after navigation it can still be the last one's)
    let info = null;
    for (let i = 0; i < 50 && !stale(); i++) {
      if (this.video()) {
        try {
          const v = await this.bridge.video();
          if (v.videoId && (!wanted || v.videoId === wanted)) { info = v; break; }
        } catch { /* the page script isn't ready yet */ }
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    if (stale()) return null;
    const pick = info ? pickTrack(info.tracks, languages) : null;
    log(info ? `tracks: ${info.tracks.map((t) => t.languageCode + (t.kind === "asr" ? " (auto)" : "")).join(", ") || "none"}` : "the player didn't answer");
    if (!info || !pick) return null;   // no subtitles in a language Wordfinch knows: leave YouTube's alone
    log(`using ${pick.track.languageCode}${pick.track.kind === "asr" ? " (auto-generated)" : ""}`);

    let lines: Line[] = [];
    let translation: Line[] = [];
    try {
      let played: { url: string; body: string };
      try {
        played = await this.bridge.enable(pick.track.languageCode, info.videoId);
      } catch (e) {
        log(`couldn't load the subtitles: ${e}`);
        return null;
      }
      if (stale()) return null;
      // json3 if we can get it (one format to read); else whatever the player downloaded
      lines = parseJson3(await this.bridge.fetch(subtitleUrl(played.url, null)).catch(() => ""));
      if (!lines.length) lines = parseJson3(played.body);
      if (stale()) return null;
      if (!lines.length) { log("the subtitle file was empty"); return null; }
      log(`${lines.length} lines`);

      if (tl && !belongs(pick.track.languageCode, tl)) {
        // also through the player: YouTube answers translation requests from anything else with a "Sorry" page
        const own = info.tracks.find((t) => belongs(t.languageCode, tl) && t.kind !== "asr");
        log(`asking the player for the translation (${tl}, ${own ? "the video's own track" : "YouTube's translation"})`);
        let why = "";
        const got = await (own ? this.bridge.enable(own.languageCode, info.videoId, undefined, 6000)
          : this.bridge.enable(pick.track.languageCode, info.videoId, tl, 6000)).catch((e) => { why = String(e); return null; });
        if (stale()) { log("translation: dropped (another video or reload took over)"); return null; }
        translation = got ? parseJson3(got.body) : [];
        log(`translation (${tl}, ${own ? "the video's own track" : "YouTube's translation"}): ${translation.length
          ? `${translation.length} lines`
          : `none (${why || (got?.body ? `unreadable: ${JSON.stringify(got.body.slice(0, 160))}` : "empty")})`}`);
      }
    } finally {
      // YouTube's own captions back as the user had them; not by a load that was taken over (it would
      // switch captions off under the newer load and cancel its downloads)
      if (!stale()) await this.bridge.restore();
    }
    return { lines, translation, lang: pick.lang, trackLang: pick.track.languageCode, videoId: info.videoId ?? wanted, title: info.title };
  }
}
