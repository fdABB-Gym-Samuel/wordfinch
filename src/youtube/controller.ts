// glean's subtitles on YouTube: loads the target-language track through the player, draws the
// line inside the player as ordinary page text (so the word layer underlines it and the popup
// works on it), and keeps it in step with the video.
import type { Settings } from "../core/settings";
import { LANGUAGES } from "../packs/detect";
import { YouTubeBridge, subtitleUrl, type Track } from "./bridge";
import { lineAt, parseJson3, type Line } from "./json3";

/** Pack bcp47 → does a YouTube language code belong to it? ("zh" matches zh, zh-Hans, zh-TW, …) */
const belongs = (code: string, bcp47: string) => code === bcp47 || code.startsWith(bcp47 + "-");

/** The best track for one of glean's languages: manual before auto-generated. */
export function pickTrack(tracks: Track[]): { track: Track; lang: string } | null {
  for (const l of LANGUAGES) {
    const mine = tracks.filter((t) => belongs(t.languageCode, l.id));
    const best = mine.find((t) => t.kind !== "asr") ?? mine[0];
    if (best) return { track: best, lang: l.id };
  }
  return null;
}

const STYLE = `
.ytp-caption-window-container, .caption-window { display: none !important; }
[data-glean-subs] { position: absolute; left: 0; right: 0; bottom: 11%; z-index: 60; text-align: center; pointer-events: none; }
[data-glean-line], [data-glean-translation] { pointer-events: auto; display: inline-block; max-width: 92%; border-radius: 6px;
  background: rgba(8, 8, 8, .78); color: #fff; padding: 2px 12px; font-family: var(--glean-font, sans-serif); }
[data-glean-line] { font-size: var(--glean-sub-size, 26px); line-height: 1.7; }
[data-glean-line]:empty, [data-glean-translation]:empty { display: none; }
[data-glean-translation] { display: block; width: fit-content; margin: 6px auto 0; font-size: calc(var(--glean-sub-size, 26px) * .62); color: #e6e6e6; }
[data-glean-subs][data-mode="blurred"] [data-glean-translation]:not(:hover) { filter: blur(6px); }
[data-glean-subs][data-mode="hidden"] [data-glean-translation] { display: none; }
`;

export interface YouTubeHooks {
  /** Start glean's page reader for this language (subtitles are page text). */
  startPage(lang: string): void;
}

export class YouTubeController {
  private bridge = new YouTubeBridge();
  private generation = 0;
  private lines: Line[] = [];
  private translation: Line[] = [];
  private current = -2;
  private box: HTMLElement | null = null;
  private lineEl: HTMLElement | null = null;
  private trEl: HTMLElement | null = null;
  private style: HTMLStyleElement | null = null;
  private ro: ResizeObserver | null = null;
  private video: HTMLVideoElement | null = null;
  private videoAbort: AbortController | null = null;
  private frame = 0;
  private pausedByPopup = false;
  private abort = new AbortController();
  lang: string | null = null;
  videoId: string | null = null;
  title = "";

  constructor(private settings: Settings, private hooks: YouTubeHooks) {}

  start(): void {
    const reload = () => { void this.load(); };
    document.addEventListener("yt-navigate-finish", reload, { signal: this.abort.signal });
    addEventListener("popstate", reload, { signal: this.abort.signal });
    void this.load();
  }

  destroy(): void {
    this.generation++;
    this.abort.abort();
    this.teardown();
    this.bridge.destroy();
  }

  updateSettings(settings: Settings): void {
    this.settings = settings;
    if (this.box) this.box.dataset.mode = settings.youtube.translationMode;
  }

  /** Whether an element is part of glean's subtitles. */
  contains(el: Element | null): boolean {
    return !!el && !!this.box?.contains(el);
  }

  /** The popup opened on a word: pause if it's a subtitle word, so the line stays. */
  onPopupOpen(el: Element | null): void {
    if (this.video && this.contains(el) && !this.video.paused) {
      this.video.pause();
      this.pausedByPopup = true;
    }
  }

  onPopupClose(): void {
    if (this.pausedByPopup && this.video?.paused) void this.video.play().catch(() => {});
    this.pausedByPopup = false;
  }

  private onWatchPage(): boolean {
    if (import.meta.env.MODE === "test" && document.querySelector("#movie_player[data-glean-fake]")) return true;
    return location.pathname === "/watch";
  }

  private async load(): Promise<void> {
    const gen = ++this.generation;
    const stale = () => gen !== this.generation;
    this.teardown();
    if (!this.settings.youtube.enabled || !this.onWatchPage()) return;
    const wanted = new URLSearchParams(location.search).get("v");

    // the player and its response for this video (right after navigation it can still be the last one's)
    let info = null;
    for (let i = 0; i < 50 && !stale(); i++) {
      if (document.querySelector("#movie_player video")) {
        try {
          const v = await this.bridge.video();
          if (v.videoId && (!wanted || v.videoId === wanted)) { info = v; break; }
        } catch { /* the page script isn't ready yet */ }
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!info || stale()) return;
    const pick = pickTrack(info.tracks);
    if (!pick) return;   // no subtitles in a language glean knows: leave YouTube's alone

    let played: string;
    try { played = await this.bridge.enable(pick.track.languageCode, info.videoId); } catch (e) {
      console.warn("glean: couldn't load YouTube subtitles", e);
      return;
    }
    if (stale()) return;
    const lines = parseJson3(await this.bridge.fetch(subtitleUrl(played, null)).catch(() => ""));
    if (stale() || !lines.length) return;

    let translation: Line[] = [];
    const tl = this.settings.youtube.translation;
    if (tl && !belongs(pick.track.languageCode, tl)) {
      const own = info.tracks.find((t) => belongs(t.languageCode, tl) && t.kind !== "asr");
      const url = own ? subtitleUrl(played, own.baseUrl) : subtitleUrl(played, null, { tlang: tl });
      translation = parseJson3(await this.bridge.fetch(url).catch(() => ""));
      if (stale()) return;
    }

    this.lines = lines;
    this.translation = translation;
    this.lang = pick.lang;
    this.videoId = info.videoId;
    this.title = info.title;
    this.hooks.startPage(pick.lang);
    this.mount();
  }

  private mount() {
    const player = document.querySelector<HTMLElement>("#movie_player");
    const video = player?.querySelector("video");
    if (!player || !video) return;
    this.style = document.createElement("style");
    this.style.dataset.gleanUi = "";
    this.style.textContent = STYLE;
    document.head.append(this.style);

    this.box = document.createElement("div");
    this.box.dataset.gleanSubs = "";
    this.box.dataset.mode = this.settings.youtube.translationMode;
    this.lineEl = document.createElement("div");
    this.lineEl.dataset.gleanLine = "";
    this.lineEl.lang = this.lang ?? "";
    this.trEl = document.createElement("div");
    this.trEl.dataset.gleanTranslation = "";
    this.trEl.dataset.gleanUi = "";   // not for the page reader: it's the other language
    this.box.append(this.lineEl, this.trEl);
    // clicks on the subtitles are for glean, not for the player (which would pause or go fullscreen)
    for (const type of ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup"]) {
      this.box.addEventListener(type, (e) => e.stopPropagation());
    }
    player.append(this.box);
    this.ro = new ResizeObserver(() => {
      player.style.setProperty("--glean-sub-size", `${Math.max(16, Math.round(player.clientHeight * 0.058))}px`);
    });
    this.ro.observe(player);

    this.video = video;
    this.videoAbort = new AbortController();
    const opts = { signal: this.videoAbort.signal };
    for (const type of ["timeupdate", "seeked", "seeking", "loadedmetadata"]) video.addEventListener(type, () => this.render(), opts);
    video.addEventListener("play", () => this.loop(), opts);
    this.render();
    if (!video.paused) this.loop();
  }

  private loop() {
    cancelAnimationFrame(this.frame);
    const step = () => {
      this.render();
      if (this.video && !this.video.paused) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  private render() {
    if (!this.video || !this.lineEl || !this.trEl) return;
    const i = lineAt(this.lines, this.video.currentTime);
    if (i === this.current) return;
    this.current = i;
    const line = i >= 0 ? this.lines[i] : null;
    this.lineEl.textContent = line ? line.text : "";
    const mid = line ? (line.start + line.end) / 2 : -1;
    const tr = line ? this.translation.find((t) => t.start <= mid && mid < t.end) : undefined;
    this.trEl.textContent = tr ? tr.text : "";
  }

  private teardown() {
    cancelAnimationFrame(this.frame);
    this.videoAbort?.abort();
    this.ro?.disconnect();
    this.box?.remove();
    this.style?.remove();
    this.box = this.lineEl = this.trEl = null;
    this.style = null;
    this.video = null;
    this.lines = [];
    this.translation = [];
    this.current = -2;
    this.pausedByPopup = false;
    this.lang = this.videoId = null;
  }
}
