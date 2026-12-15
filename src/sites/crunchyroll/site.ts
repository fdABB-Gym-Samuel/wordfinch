// Crunchyroll: the player may live in a frame from another origin (static.crunchyroll.com). The page
// (www.crunchyroll.com) sees the episode's play data (src/entrypoints/crunchyroll-main.content.ts) and
// hands its tracks to the background for this tab; wherever the video is, this reads them from there.
// Its video is DRM-protected: cards get text only.
import { send } from "../../core/messages";
import { parseSubtitles } from "../../video/subfile";
import type { LoadContext, Loaded, VideoSite } from "../../video/site";
import { crunchyrollTracks, pickCrunchyroll, type CrunchyrollTrack } from "./tracks";

const test = import.meta.env.MODE === "test";
const inFrame = window !== window.top;
const PAGE = () => location.hostname === "www.crunchyroll.com" || (test && location.pathname.endsWith("/crunchyroll.html"));
const FRAME = () => location.hostname === "static.crunchyroll.com" || (test && location.pathname.endsWith("/crunchyroll-player.html"));

export class CrunchyrollSite implements VideoSite {
  id = "crunchyroll" as const;
  name = "Crunchyroll";
  css = "#velocity-canvas, .libassjs-canvas-parent, canvas.libassjs-canvas { display: none !important; }";
  screenshot = false;   // DRM
  /** In the player frame: the episode the page last saw. */
  private latest: string | null = null;
  private abort = new AbortController();

  static here(): boolean {
    return inFrame ? FRAME() : PAGE();
  }

  constructor() {
    if (inFrame) return;
    // the page: hand the play data on (checked for shape where it's used)
    addEventListener("message", (e) => {
      if (e.source !== window || e.data?.source !== "wordfinch-cr-main" || e.data.type !== "play" || typeof e.data.id !== "string") return;
      void send({ type: "setVideoTracks", id: e.data.id, data: e.data.data }).catch(() => {});
    }, { signal: this.abort.signal });
    window.postMessage({ source: "wordfinch-cr", type: "replay" }, location.origin);   // what it saw before this started
  }

  private urlId(): string | null {
    return /\/watch\/([A-Z0-9]+)/.exec(location.pathname)?.[1] ?? (test ? new URLSearchParams(location.search).get("ep") : null);
  }

  current(): string | null {
    if (inFrame) return this.latest;
    // the page: only when the video is in it (else its frame shows the subtitles)
    return this.video() ? this.urlId() : null;
  }

  watch(on: { changed(): void; leaving(): void }, signal: AbortSignal): void {
    let last = this.current();
    const poll = setInterval(async () => {
      if (inFrame) {
        const t = await send({ type: "videoTracks" }).catch(() => null);
        this.latest = t?.id ?? null;
      }
      const now = this.current();
      if (now !== last) { last = now; on.changed(); }
    }, inFrame ? 500 : 400);
    signal.addEventListener("abort", () => clearInterval(poll));
  }

  video() { return document.querySelector<HTMLVideoElement>("#player0") ?? document.querySelector("video"); }
  player() {
    return document.querySelector<HTMLElement>("#vilosRoot") ?? document.querySelector<HTMLElement>(".video-player-wrapper")
      ?? this.video()?.parentElement ?? null;
  }
  link() { return `https://www.crunchyroll.com/watch/${inFrame ? this.latest ?? "" : this.urlId() ?? ""}`; }
  destroy() { this.abort.abort(); }

  private async file(t: CrunchyrollTrack) {
    return parseSubtitles(await send({ type: "fetchSubtitle", url: t.url }));
  }

  async load({ wanted, stale, translation: tl, languages, log }: LoadContext): Promise<Loaded | null> {
    let data: unknown = null;
    for (let i = 0; i < 50 && !stale(); i++) {   // the play data comes as the episode starts
      const t = await send({ type: "videoTracks" }).catch(() => null);
      if (t && t.id === wanted) { data = t.data; break; }
      await new Promise((r) => setTimeout(r, 200));
    }
    if (stale()) return null;
    if (!data) { log("no subtitle list from the player"); return null; }
    const tracks = crunchyrollTracks(data);
    log(`tracks: ${tracks.map((t) => `${t.language} (${t.kind})`).join(", ") || "none"}`);
    const pick = pickCrunchyroll(tracks, tl, languages);
    if (!pick) return null;
    const lines = await this.file(pick.track);
    if (stale()) return null;
    const translation = pick.translation ? await this.file(pick.translation).catch(() => []) : [];
    if (stale()) return null;
    log(`${lines.length} lines`);
    return { lines, translation, lang: pick.lang, trackLang: pick.track.language, videoId: wanted, title: document.title };
  }
}
