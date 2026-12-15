// Wordfinch's subtitles on YouTube: loads the target-language track through the player, draws the
// line inside the player as ordinary page text (so the word layer underlines it and the popup
// works on it), and keeps it in step with the video.
import { send, type AnalyzedToken } from "../core/messages";
import { computeScore, type Score } from "../core/score";
import { saveSettings, type Settings } from "../core/settings";
import type { Status } from "../core/types";
import { LANGUAGES } from "../packs/detect";
import { YouTubeBridge, subtitleUrl, type Track } from "./bridge";
import { screenshot } from "./capture";
import { lineAt, parseJson3, type Line } from "./json3";
import { mozillaLang } from "../mt/models";

/** Pack bcp47 → does a YouTube language code belong to it? ("zh" matches zh, zh-Hans, zh-TW, …) */
const belongs = (code: string, bcp47: string) => code === bcp47 || code.startsWith(bcp47 + "-");

/** The best track for one of Wordfinch's languages: manual before auto-generated. */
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
[data-wordfinch-subs] { position: absolute; left: 0; right: 0; bottom: 11%; z-index: 60; text-align: center; pointer-events: none; }
[data-wordfinch-subs][data-placed] { right: auto; bottom: auto; width: max-content; max-width: 92%; transform: translateX(-50%); }
[data-wordfinch-subs][data-placed] [data-wordfinch-line], [data-wordfinch-subs][data-placed] [data-wordfinch-translation] { max-width: 100%; }
[data-wordfinch-subs][hidden] { display: none; }
[data-wordfinch-grip] { pointer-events: auto; position: absolute; left: -26px; top: 50%; transform: translateY(-50%); width: 20px; height: 34px;
  display: grid; place-items: center; border-radius: 6px; background: rgba(8, 8, 8, .78); color: #ddd; font: 16px sans-serif;
  cursor: grab; opacity: 0; transition: opacity .15s; touch-action: none; user-select: none; }
[data-wordfinch-subs]:hover [data-wordfinch-grip], [data-wordfinch-grip][data-dragging] { opacity: 1; }
[data-wordfinch-grip][data-dragging] { cursor: grabbing; }
[data-wordfinch-wrap] { position: relative; display: inline-block; max-width: 100%; }
[data-wordfinch-line], [data-wordfinch-translation] { pointer-events: auto; display: inline-block; max-width: 92%; border-radius: 6px;
  background: rgba(8, 8, 8, .78); color: #fff; padding: 2px 12px; font-family: var(--wordfinch-font, sans-serif); }
[data-wordfinch-line] { font-size: var(--wordfinch-sub-size, 26px); line-height: 1.7; }
[data-wordfinch-line]:empty, [data-wordfinch-translation]:empty { display: none; }
[data-wordfinch-translation] { display: block; width: fit-content; margin: 6px auto 0; font-size: calc(var(--wordfinch-sub-size, 26px) * .62); color: #e6e6e6; }
[data-wordfinch-subs][data-mode="blurred"] [data-wordfinch-translation]:not(:hover) { filter: blur(6px); }
[data-wordfinch-subs][data-mode="hidden"] [data-wordfinch-translation] { display: none; }
/* "only lines with unknown words": hidden until its words are known to include an unknown one */
[data-wordfinch-subs][data-show="unknown"] [data-wordfinch-line]:not(:has(wordfinch-word[data-wordfinch-status="unknown"])),
[data-wordfinch-subs][data-show="unknown"] [data-wordfinch-line]:not(:has(wordfinch-word[data-wordfinch-status="unknown"])) + [data-wordfinch-translation] { visibility: hidden; }
[data-wordfinch-transcript] { margin: 0 0 16px; border: 1px solid rgba(128, 128, 128, .35); border-radius: 12px; overflow: hidden;
  font-family: var(--wordfinch-font, sans-serif); color: #0f0f0f; }
/* YouTube's dark theme (set from the page's own look: YouTube doesn't expose usable colour variables) */
[data-wordfinch-transcript][data-theme="dark"] { color: #f1f1f1; }
[data-wordfinch-transcript] header { display: flex; align-items: center; gap: 8px; padding: 8px 12px; font-size: 14px;
  border-bottom: 1px solid rgba(128, 128, 128, .25); }
[data-wordfinch-transcript] header [data-wordfinch-score] { flex: 1; }
[data-wordfinch-transcript] button { font: inherit; font-size: 12px; cursor: pointer; background: none; border: 1px solid rgba(128, 128, 128, .5);
  border-radius: 6px; padding: 2px 8px; color: inherit; }
[data-wordfinch-transcript] ol { list-style: none; margin: 0; padding: 4px 0; max-height: 45vh; overflow-y: auto; }
[data-wordfinch-transcript][data-collapsed] ol { display: none; }
[data-wordfinch-transcript] li { display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; padding: 4px 12px; font-size: 18px; line-height: 1.7; }
[data-wordfinch-transcript] li[data-current] { background: rgba(128, 128, 128, .18); }
[data-wordfinch-transcript] [data-wordfinch-time] { border: none; padding: 0; opacity: .7; align-self: start; margin-top: .45em; }
[data-wordfinch-transcript] .wordfinch-tr { grid-column: 2; font-size: 13px; opacity: .75; line-height: 1.4; }
[data-wordfinch-transcript] .wordfinch-tr:empty { display: none; }
[data-wordfinch-transcript] [data-wordfinch-status] { padding: 4px 12px; font-size: 12px; opacity: .8; }
[data-wordfinch-toast] { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); z-index: 61; pointer-events: none;
  background: rgba(8, 8, 8, .8); color: #fff; padding: 4px 12px; border-radius: 6px; font: 14px sans-serif; }
`;

const MODES = ["shown", "blurred", "hidden"] as const;

/** What Wordfinch did on this video, for the browser console (filter on "wordfinch"). */
const log = (msg: string) => console.info(`wordfinch (YouTube): ${msg}`);

/** Whether a key event goes to an editor (also inside shadow DOM). */
function typingIn(e: Event): boolean {
  const t = e.composedPath()[0];
  return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

export interface YouTubeHooks {
  /** Start Wordfinch's page reader for this language (subtitles are page text). */
  startPage(lang: string): void;
  /** Give the page reader a subtitle line's analysis ahead of time (so words and pinyin show at once). */
  preset?(node: Text, tokens: AnalyzedToken[]): void;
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
  /** The line auto-pause last stopped at (play continues past it). */
  private autoPaused = -1;
  /** Playback time at the previous render (-1 after a seek). */
  private lastT = -1;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private panel: HTMLElement | null = null;
  private items: HTMLElement[] = [];
  /** Every line's words with their statuses, for the video's score. */
  private tokens: AnalyzedToken[][] = [];
  private abort = new AbortController();
  lang: string | null = null;
  videoId: string | null = null;
  /** For the toolbar: null off a watch page, "loading", "none" (no subtitles Wordfinch can use), "shown". */
  state: "loading" | "none" | "shown" | null = null;
  private recording = false;
  /** Wordfinch's subtitles hidden for this video (h, or the transcript's button); back on the next video. */
  private hidden = false;
  private themeObserver: MutationObserver | null = null;
  private watched: string | null = null;
  title = "";

  constructor(private settings: Settings, private hooks: YouTubeHooks) {}

  start(): void {
    addEventListener("keydown", (e) => this.onKey(e), { capture: true, signal: this.abort.signal });
    const reload = () => { void this.load(); };
    document.addEventListener("yt-navigate-start", () => { this.generation++; this.teardown(); }, { signal: this.abort.signal });
    document.addEventListener("yt-navigate-finish", reload, { signal: this.abort.signal });
    addEventListener("popstate", reload, { signal: this.abort.signal });
    // mobile YouTube changes videos without those events: watch the URL too
    const poll = setInterval(() => {
      if (new URLSearchParams(location.search).get("v") !== this.watched) reload();
    }, 500);
    this.abort.signal.addEventListener("abort", () => clearInterval(poll));
    void this.load();
  }

  destroy(): void {
    this.generation++;
    this.abort.abort();
    this.teardown();
    this.bridge.destroy();
  }

  updateSettings(settings: Settings): void {
    const old = this.settings;
    this.settings = settings;
    if (old.youtube.enabled !== settings.youtube.enabled || old.youtube.translation !== settings.youtube.translation) {
      void this.load(true);
      return;
    }
    this.place();
    if (this.box) {
      this.box.dataset.mode = settings.youtube.translationMode;
      this.box.dataset.show = settings.youtube.showSubs;
    }
  }

  /** Study keys: a previous line, d next line, r replay, q auto-pause, e translation mode. */
  /** An ad is playing in the player (same video element). */
  private adShowing(): boolean {
    const p = this.box?.parentElement;
    return !!p && (p.classList.contains("ad-showing") || p.classList.contains("ad-interrupting"));
  }

  private onKey(e: KeyboardEvent) {
    if (!e.isTrusted || !this.video || !this.lines.length || e.ctrlKey || e.metaKey || e.altKey || typingIn(e)) return;
    if (this.recording || this.adShowing()) return;
    const v = this.video;
    const t = v.currentTime;
    // the line we're in, or the last one before now
    let i = this.lines.findIndex((l) => l.start > t) - 1;
    if (i < -1) i = this.lines.length - 1;
    switch (e.key.toLowerCase()) {
      case "a": {
        const inLine = i >= 0 && t < this.lines[i].end;
        const target = inLine ? i - 1 : i;
        this.seekTo(this.lines[Math.max(0, target)].start);
        break;
      }
      case "d": this.seekTo(this.lines[Math.min(this.lines.length - 1, i + 1)].start); break;
      case "r":
        this.seekTo(this.lines[Math.max(0, i)].start);
        void v.play().catch(() => {});
        break;
      case "q": {
        const on = !this.settings.youtube.autoPause;
        this.settings = { ...this.settings, youtube: { ...this.settings.youtube, autoPause: on } };   // now, not after the reload
        void saveSettings({ youtube: { autoPause: on } });
        this.toast(on ? "Pause after each line: on" : "Pause after each line: off");
        break;
      }
      case "h":
        this.setHidden(!this.hidden);
        this.toast(this.hidden ? "wordfinch's subtitles hidden for this video (h to show)" : "wordfinch's subtitles shown");
        break;
      case "e": {
        const next = MODES[(MODES.indexOf(this.settings.youtube.translationMode) + 1) % MODES.length];
        this.settings = { ...this.settings, youtube: { ...this.settings.youtube, translationMode: next } };
        void saveSettings({ youtube: { translationMode: next } });
        if (this.box) this.box.dataset.mode = next;
        this.toast(`Translation: ${next}`);
        break;
      }
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
  }

  private setHidden(hidden: boolean) {
    this.hidden = hidden;
    if (this.box) this.box.hidden = hidden;
    const b = this.panel?.querySelector<HTMLButtonElement>("[data-wordfinch-hide-subs]");
    if (b) b.textContent = hidden ? "Show subtitles" : "Hide subtitles";
  }

  /** Whether YouTube shows its dark theme (its "dark" attribute, else the page's actual background). */
  private isDark(from: Element): boolean {
    if (document.documentElement.hasAttribute("dark")) return true;
    for (let el: Element | null = from; el; el = el.parentElement) {
      const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
      if (!m) continue;
      const [r, g, b, a = "1"] = m;
      if (Number(a) === 0) continue;
      return 0.299 * Number(r) + 0.587 * Number(g) + 0.114 * Number(b) < 128;
    }
    return false;
  }

  /** Put the subtitles where they were dragged to (or the default place). */
  private place() {
    const box = this.box;
    const pos = this.settings.youtube.position;
    if (!box) return;
    box.toggleAttribute("data-placed", !!pos);
    box.style.left = pos ? `${pos.x * 100}%` : "";
    box.style.top = pos ? `${pos.y * 100}%` : "";
  }

  /** Dragging by the grip moves the subtitles anywhere on the video; the place is remembered. */
  private makeDraggable(grip: HTMLElement, player: HTMLElement) {
    grip.addEventListener("pointerdown", (e) => {
      if (!this.box || e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      grip.dataset.dragging = "";
      const pr = player.getBoundingClientRect();
      const br = this.box.getBoundingClientRect();
      const offX = e.clientX - (br.left + br.width / 2), offY = e.clientY - br.top;
      const at = (ev: PointerEvent) => ({
        x: Math.min(1, Math.max(0, (ev.clientX - offX - pr.left) / pr.width)),
        y: Math.min(Math.max(0, (pr.height - br.height) / pr.height), Math.max(0, (ev.clientY - offY - pr.top) / pr.height)),
      });
      const move = (ev: PointerEvent) => {
        this.settings = { ...this.settings, youtube: { ...this.settings.youtube, position: at(ev) } };
        this.place();
      };
      const up = (ev: PointerEvent) => {
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", up);
        delete grip.dataset.dragging;
        move(ev);
        void saveSettings({ youtube: { position: this.settings.youtube.position } });
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", up);
    });
  }

  private seekTo(t: number) {
    if (!this.video) return;
    this.autoPaused = -1;
    this.lastT = -1;
    this.video.currentTime = Math.max(0, t + 0.01);
    this.render();
  }

  private toast(text: string) {
    const player = this.box?.parentElement;
    if (!player) return;
    let el = player.querySelector<HTMLElement>("[data-wordfinch-toast]");
    if (!el) {
      el = document.createElement("div");
      el.dataset.wordfinchToast = "";
      el.dataset.wordfinchUi = "";
      player.append(el);
    }
    el.textContent = text;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el!.remove(), 1500);
  }

  /** The video's comprehension score (all its lines), or null. */
  score(): Score | null {
    return this.tokens.length ? computeScore(this.tokens.flat()) : null;
  }

  /** Statuses changed somewhere: update the video's score. */
  applyChanges(lang: string, changes: Record<string, Status>): void {
    if (lang !== this.lang || !this.tokens.length) return;
    for (const t of this.tokens.flat()) if (t.key !== null && t.key in changes) t.status = changes[t.key];
    this.showScore();
  }

  /** What a card saved from the subtitle line gets: the line, its translation, a link to the moment,
   *  a screenshot and the line's audio (recorded by playing the line again). Null when el isn't a subtitle word. */
  async cardFor(el: Element | null): Promise<{ sentence: string; translation: string; url: string; title: string;
    media: { field: string; name: string; data: string }[] } | null> {
    if (!this.video || !this.contains(el) || this.current < 0) return null;
    const line = this.lines[this.current];
    const mid = (line.start + line.end) / 2;
    const tr = this.translation.find((t) => t.start <= mid && mid < t.end);
    const url = new URL(location.href);
    url.searchParams.set("t", `${Math.floor(line.start)}s`);
    const translation = this.settings.youtube.translationMode === "hidden" ? "" : tr?.text ?? "";   // only a shown translation
    const media: { field: string; name: string; data: string }[] = [];
    const stem = `wordfinch-${this.videoId ?? "video"}-${Math.round(line.start * 1000)}`;
    try { media.push({ field: "Screenshot", name: `${stem}.webp`, data: await screenshot(this.video) }); } catch (e) { console.warn(`wordfinch: no screenshot: ${e}`); }
    // the recording plays the line (no auto-pause, no keys meanwhile); afterwards the video is as it was
    this.recording = true;
    try { media.push({ field: "Audio", name: `${stem}.webm`, data: await this.bridge.record(line.start, line.end) }); } catch (e) { console.warn(`wordfinch: no audio: ${e}`); }
    finally { this.recording = false; this.lastT = -1; }
    return { sentence: line.text, translation, url: url.href, title: this.title, media };
  }

  /** Whether an element is part of Wordfinch's subtitles. */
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
    if (import.meta.env.MODE === "test" && document.querySelector("#movie_player[data-wordfinch-fake]")) return true;
    return location.pathname === "/watch";
  }

  /** Load Wordfinch's subtitles for the video in the URL. A second call for the same video does nothing
   *  (YouTube announces the first video as a navigation too) unless forced (settings changed). */
  private async load(force = false): Promise<void> {
    const wanted = new URLSearchParams(location.search).get("v");
    if (!force && wanted === this.watched && this.state !== null) return;
    const gen = ++this.generation;
    const stale = () => gen !== this.generation;
    this.teardown();
    if (wanted !== this.watched) this.hidden = false;   // hiding is for one video
    this.watched = wanted;
    if (!this.settings.youtube.enabled || !this.onWatchPage()) return;
    this.state = "loading";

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
    if (stale()) return;
    const pick = info ? pickTrack(info.tracks) : null;
    log(info ? `tracks: ${info.tracks.map((t) => t.languageCode + (t.kind === "asr" ? " (auto)" : "")).join(", ") || "none"}` : "the player didn't answer");
    if (!info || !pick) { this.state = "none"; return; }   // no subtitles in a language Wordfinch knows: leave YouTube's alone
    log(`using ${pick.track.languageCode}${pick.track.kind === "asr" ? " (auto-generated)" : ""}`);

    let lines: Line[] = [];
    let translation: Line[] = [];
    try {
      let played: { url: string; body: string };
      try {
        played = await this.bridge.enable(pick.track.languageCode, info.videoId);
      } catch (e) {
        log(`couldn't load the subtitles: ${e}`);
        if (!stale()) this.state = "none";
        return;
      }
      if (stale()) return;
      // json3 if we can get it (one format to read); else whatever the player downloaded
      lines = parseJson3(await this.bridge.fetch(subtitleUrl(played.url, null)).catch(() => ""));
      if (!lines.length) lines = parseJson3(played.body);
      if (stale()) return;
      if (!lines.length) { this.state = "none"; log("the subtitle file was empty"); return; }
      log(`${lines.length} lines`);

      const tl = this.settings.youtube.translation;
      if (tl && !belongs(pick.track.languageCode, tl)) {
        // also through the player: YouTube answers translation requests from anything else with a "Sorry" page
        const own = info.tracks.find((t) => belongs(t.languageCode, tl) && t.kind !== "asr");
        log(`asking the player for the translation (${tl}, ${own ? "the video's own track" : "YouTube's translation"})`);
        let why = "";
        const got = await (own ? this.bridge.enable(own.languageCode, info.videoId, undefined, 6000)
          : this.bridge.enable(pick.track.languageCode, info.videoId, tl, 6000)).catch((e) => { why = String(e); return null; });
        if (stale()) { log("translation: dropped (another video or reload took over)"); return; }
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

    const tl = this.settings.youtube.translation;
    const viaEngine = !translation.length && !!tl && this.settings.youtube.engine && !belongs(pick.track.languageCode, tl);
    this.lines = lines;
    this.translation = translation;
    this.lang = pick.lang;
    this.videoId = info.videoId;
    this.title = info.title;
    this.hooks.startPage(pick.lang);
    this.mount();
    this.state = "shown";
    if (viaEngine) void this.translateHere(gen, pick.track.languageCode, tl);
  }

  private mount() {
    const player = document.querySelector<HTMLElement>("#movie_player");
    const video = player?.querySelector("video");
    if (!player || !video) return;
    this.style = document.createElement("style");
    this.style.dataset.wordfinchUi = "";
    this.style.textContent = STYLE;
    document.head.append(this.style);

    this.box = document.createElement("div");
    this.box.dataset.wordfinchSubs = "";
    this.box.dataset.mode = this.settings.youtube.translationMode;
    this.box.dataset.show = this.settings.youtube.showSubs;
    this.lineEl = document.createElement("div");
    this.lineEl.dataset.wordfinchLine = "";
    this.lineEl.lang = this.lang ?? "";
    this.trEl = document.createElement("div");
    this.trEl.dataset.wordfinchTranslation = "";
    this.trEl.dataset.wordfinchUi = "";   // not for the page reader: it's the other language
    const grip = document.createElement("div");
    grip.dataset.wordfinchGrip = "";
    grip.dataset.wordfinchUi = "";
    grip.title = "Drag to move the subtitles";
    grip.textContent = "⠿";
    const wrap = document.createElement("div");
    wrap.dataset.wordfinchWrap = "";
    wrap.append(grip, this.lineEl);
    this.box.append(wrap, this.trEl);
    this.box.hidden = this.hidden;
    // clicks on the subtitles are for wordfinch, not for the player (which would pause or go fullscreen)
    for (const type of ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup"]) {
      this.box.addEventListener(type, (e) => e.stopPropagation());
    }
    player.append(this.box);
    this.place();
    this.makeDraggable(grip, player);
    this.ro = new ResizeObserver(() => {
      player.style.setProperty("--wordfinch-sub-size", `${Math.max(16, Math.round(player.clientHeight * 0.058))}px`);
    });
    this.ro.observe(player);

    this.video = video;
    this.videoAbort = new AbortController();
    const opts = { signal: this.videoAbort.signal };
    video.addEventListener("timeupdate", () => this.render(), opts);
    for (const type of ["seeked", "seeking", "loadedmetadata"]) video.addEventListener(type, () => { this.lastT = -1; this.render(); }, opts);
    video.addEventListener("play", () => this.loop(), opts);
    this.render();
    if (!video.paused) this.loop();
    void this.placeTranscript();
  }

  /** No translation from YouTube: translate the lines in the browser, a batch at a time (first ones first). */
  private async translateHere(gen: number, from: string, to: string) {
    const lines = this.lines;
    const out: Line[] = lines.map((l) => ({ start: l.start, end: l.end, text: "" }));
    this.translation = out;
    log(`translating in the browser (Mozilla's engine, ${mozillaLang(from)} → ${to})`);
    const BATCH = 12;
    for (let i = 0; i < lines.length; i += BATCH) {
      if (gen !== this.generation) return;
      this.setStatus(`Translating… ${Math.min(i + BATCH, lines.length)}/${lines.length}`);
      let got: string[];
      try {
        got = await send({ type: "translate", from: mozillaLang(from), to: mozillaLang(to), texts: lines.slice(i, i + BATCH).map((l) => l.text) });
      } catch (e) {
        log(`in-browser translation failed: ${e instanceof Error ? e.message : e}`);
        this.setStatus("");
        return;
      }
      if (gen !== this.generation) return;
      got.forEach((t, k) => { out[i + k].text = t; this.setTranscriptTranslation(i + k, t); });
      if (this.current >= i && this.current < i + BATCH) { const c = this.current; this.current = -2; this.show(c); }
    }
    this.setStatus("");
    log(`translated ${lines.length} lines in the browser`);
  }

  /** Download progress of Mozilla's translation files (first use). */
  onTranslateProgress(loaded: number, total: number): void {
    if (loaded < total) this.setStatus(`Downloading Mozilla's translation model (once): ${Math.floor((100 * loaded) / total)}% of ${Math.round(total / 1e6)} MB`);
  }

  private setStatus(text: string) {
    const el = this.panel?.querySelector<HTMLElement>("[data-wordfinch-status]");
    if (el) { el.textContent = text; el.hidden = !text; }
  }

  private setTranscriptTranslation(i: number, text: string) {
    const span = this.items[i]?.querySelector(".wordfinch-tr");
    if (span) span.textContent = text;
  }

  /** YouTube builds its right column with scripts, sometimes after the player: wait for it (up to 20 s). */
  private async placeTranscript() {
    const gen = this.generation;
    for (let i = 0; i < 100 && gen === this.generation; i++) {
      const column = document.querySelector<HTMLElement>("ytd-watch-flexy #secondary-inner")
        ?? document.querySelector<HTMLElement>("#secondary-inner") ?? document.querySelector<HTMLElement>("#secondary");
      if (column && column.isConnected) { this.buildTranscript(column); return; }
      await new Promise((r) => setTimeout(r, 200));
    }
    if (gen === this.generation) log("no place for the transcript (YouTube's right column didn't appear)");
  }

  /** The transcript in YouTube's right column: every line, its time (click to go there), and the video's score. */
  private buildTranscript(column: HTMLElement) {
    const panel = document.createElement("section");
    panel.dataset.wordfinchTranscript = "";
    const header = document.createElement("header");
    const score = document.createElement("span");
    score.dataset.wordfinchScore = "";
    score.dataset.wordfinchUi = "";
    score.textContent = "wordfinch";
    const toggle = document.createElement("button");
    toggle.dataset.wordfinchUi = "";
    toggle.textContent = "Hide transcript";
    toggle.addEventListener("click", () => {
      const collapsed = panel.toggleAttribute("data-collapsed");
      toggle.textContent = collapsed ? "Show transcript" : "Hide transcript";
    });
    const hide = document.createElement("button");
    hide.dataset.wordfinchUi = "";
    hide.dataset.wordfinchHideSubs = "";
    hide.textContent = this.hidden ? "Show subtitles" : "Hide subtitles";
    hide.title = "wordfinch's subtitles on this video (h)";
    hide.addEventListener("click", () => this.setHidden(!this.hidden));
    header.append(score, hide, toggle);
    const list = document.createElement("ol");
    this.items = this.lines.map((line) => {
      const li = document.createElement("li");
      const time = document.createElement("button");
      time.dataset.wordfinchTime = "";
      time.dataset.wordfinchUi = "";
      const s = Math.floor(line.start);
      time.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
      time.addEventListener("click", () => this.seekTo(line.start));
      const text = document.createElement("span");
      text.dataset.wordfinchText = "";
      text.lang = this.lang ?? "";
      text.textContent = line.text;
      li.append(time, text);
      const mid = (line.start + line.end) / 2;
      const tr = this.translation.find((t) => t.start <= mid && mid < t.end);
      const t = document.createElement("span");   // also filled in later (in-browser translation)
      t.className = "wordfinch-tr";
      t.dataset.wordfinchUi = "";
      t.textContent = tr?.text ?? "";
      li.append(t);
      list.append(li);
      return li;
    });
    const status = document.createElement("div");
    status.dataset.wordfinchStatus = "";
    status.dataset.wordfinchUi = "";
    status.hidden = true;
    panel.append(header, status, list);
    column.prepend(panel);
    this.panel = panel;
    const theme = () => { panel.dataset.theme = this.isDark(column) ? "dark" : "light"; };
    theme();
    this.themeObserver = new MutationObserver(theme);
    this.themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["dark", "style", "class"] });
    this.markCurrent();
    const lang = this.lang!, gen = this.generation;
    send({ type: "analyze", lang, texts: this.lines.map((l) => l.text) }).then((tokens) => {
      if (gen !== this.generation) return;
      this.tokens = tokens;
      this.showScore();
    }).catch(() => {});
  }

  private showScore() {
    const el = this.panel?.querySelector("[data-wordfinch-score]");
    const s = this.score();
    if (!el || !s) return;
    el.textContent = s.percent === null ? "wordfinch" : `${s.percent}% understood · ${s.unknownUnique} unknown word${s.unknownUnique === 1 ? "" : "s"}`;
    void send({ type: "score", score: s }).catch(() => {});   // the toolbar badge shows the video's score
  }

  private markCurrent() {
    this.items.forEach((li, i) => li.toggleAttribute("data-current", i === this.current));
    const li = this.items[this.current];
    const list = li?.parentElement;
    if (li && list) list.scrollTop = li.offsetTop - list.offsetTop - list.clientHeight / 3;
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
    if (this.adShowing()) {   // an ad in the same video element: its times aren't the video's
      this.lastT = -1;
      this.show(-1);
      return;
    }
    const t = this.video.currentTime;
    const prev = this.lastT;
    this.lastT = t;
    // auto-pause: playing (not seeking) across a line's end stops there, once; playing on continues
    if (this.settings.youtube.autoPause && !this.recording && !this.video.paused && prev >= 0 && t > prev && t - prev < 1) {
      const k = this.lines.findIndex((l) => prev < l.end - 0.08 && l.end - 0.08 <= t);
      if (k >= 0 && k !== this.autoPaused) {
        this.autoPaused = k;
        this.video.pause();
        this.show(k);   // keep showing the line it paused on
        return;
      }
    }
    const i = lineAt(this.lines, t);
    if (i === this.current) return;
    this.show(i);
  }

  private show(i: number) {
    if (!this.lineEl || !this.trEl || i === this.current) return;
    this.current = i;
    const line = i >= 0 ? this.lines[i] : null;
    this.lineEl.textContent = line ? line.text : "";
    // words and pinyin at once when the line was analysed ahead of time (the transcript did that)
    const first = this.lineEl.firstChild;
    if (line && first instanceof Text && this.tokens[i]) this.hooks.preset?.(first, this.tokens[i]);
    const mid = line ? (line.start + line.end) / 2 : -1;
    const tr = line ? this.translation.find((t) => t.start <= mid && mid < t.end) : undefined;
    this.trEl.textContent = tr ? tr.text : "";
    this.markCurrent();
  }

  private teardown() {
    cancelAnimationFrame(this.frame);
    this.videoAbort?.abort();
    this.ro?.disconnect();
    this.box?.remove();
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    this.panel?.remove();
    this.panel = null;
    this.items = [];
    this.tokens = [];
    this.style?.remove();
    this.box = this.lineEl = this.trEl = null;
    this.style = null;
    this.video = null;
    this.lines = [];
    this.translation = [];
    this.current = -2;
    this.pausedByPopup = false;
    this.lang = this.videoId = null;
    this.state = null;
  }
}
