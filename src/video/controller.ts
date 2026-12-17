// Wordfinch's subtitles on a video: loads the target-language track (through the site's adapter),
// draws the line inside the player as ordinary page text (so the word layer underlines it and the
// popup works on it), and keeps it in step with the video. Sites: src/sites/.
import { send, type AnalyzedToken } from "../core/messages";
import { computeScore, type Score } from "../core/score";
import { actionOf, forSite, keyLabel, loadManagedSettings, lockedBy, saveSettings, sitePatch, VIDEO_KEYS, type Settings } from "../core/settings";
import type { Status } from "../core/types";
import { screenshot } from "./capture";
import { lineAt, translationOnly, type Line } from "./lines";
import type { LiveSource, VideoSite } from "./site";
import { mozillaLang } from "../mt/models";
import { keepUserCssLast } from "../ui/theme";
import { LANGUAGES } from "../packs/detect";

/** Pack bcp47 → does a language code belong to it? ("zh" matches zh, zh-Hans, zh-TW, …) */
const belongs = (code: string, bcp47: string) => code === bcp47 || code.startsWith(bcp47 + "-");

const STYLE = `
[data-wordfinch-subs] { position: absolute; left: 0; right: 0; bottom: 11%; z-index: 60; text-align: center; pointer-events: none; }
[data-wordfinch-subs][data-placed] { right: auto; bottom: auto; width: max-content; max-width: 92%; transform: translateX(-50%); }
[data-wordfinch-subs][data-placed] [data-wordfinch-line], [data-wordfinch-subs][data-placed] [data-wordfinch-translation] { max-width: 100%; }
[data-wordfinch-subs][hidden] { display: none; }
[data-wordfinch-grip] { pointer-events: auto; position: absolute; left: -26px; top: 50%; transform: translateY(-50%); width: 20px; height: 34px;
  display: grid; place-items: center; border-radius: 6px; background: color-mix(in srgb, var(--wordfinch-crust, #080808) 80%, transparent);
  color: var(--wordfinch-subtext1, #ddd);
  cursor: grab; opacity: 0; transition: opacity .15s; touch-action: none; user-select: none; }
[data-wordfinch-subs]:hover [data-wordfinch-grip], [data-wordfinch-grip][data-dragging] { opacity: 1; }
[data-wordfinch-grip][data-dragging] { cursor: grabbing; }
[data-wordfinch-wrap] { position: relative; display: inline-block; max-width: 100%; }
[data-wordfinch-line], [data-wordfinch-translation] { pointer-events: auto; display: inline-block; max-width: 92%; border-radius: 6px;
  background: color-mix(in srgb, var(--wordfinch-crust, #080808) 80%, transparent); color: #fff; padding: 2px 12px;
  font-family: var(--wordfinch-font, sans-serif); }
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
/* the site's dark theme (from its own look: sites rarely expose usable colour variables) */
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
/* sites without a column for it: the transcript floats in the player's corner, folded at first */
[data-wordfinch-float] { position: absolute; top: 12px; right: 12px; z-index: 62; width: min(360px, 42%); max-height: 70%; overflow: auto;
  background: rgba(20, 20, 24, .9); border-radius: 12px; }
[data-wordfinch-float] [data-wordfinch-transcript] { margin: 0; }
[data-wordfinch-toast] { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); z-index: 61; pointer-events: none;
  background: color-mix(in srgb, var(--wordfinch-crust, #080808) 85%, transparent); color: #fff; padding: 4px 12px; border-radius: 6px;
  font: 14px var(--wordfinch-font, sans-serif); }
`;

const MODES = ["shown", "blurred", "hidden"] as const;
/** The study keys start a line this much before its start: lines are often timed a little late, cutting the first word. */
const LEAD_IN = 0.3;

/** What Wordfinch did on this video, for the browser console (filter on "wordfinch"). */

/** Whether a key event goes to an editor (also inside shadow DOM). */
function typingIn(e: Event): boolean {
  const t = e.composedPath()[0];
  return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

export interface VideoHooks {
  /** Start Wordfinch's page reader for this language (subtitles are page text). */
  startPage(lang: string): void;
  /** Give the page reader a subtitle line's analysis ahead of time (so words and pinyin show at once). */
  preset?(node: Text, tokens: AnalyzedToken[]): void;
  /** Whether the language's dictionary is installed (without it, the site's own subtitles stay). */
  hasLanguage?(lang: string): boolean;
  /** The installed languages (track choice). */
  languages?(): string[];
}

/** How many lines' recordings are kept for reuse (a few hundred kB each). */
const RECORDED_KEPT = 4;

export class VideoController {
  private generation = 0;
  private lines: Line[] = [];
  private translation: Line[] = [];
  /** The last lines' recordings (by file stem), for more words saved from the same line. */
  private recorded = new Map<string, { field: string; name: string; data: string }[]>();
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
  /** The start of the line the keys last went to (the video is put a little before it), or -1. */
  private floorT = -1;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private panel: HTMLElement | null = null;
  /** The floating transcript's place (sites without a column). */
  private floatHost: HTMLElement | null = null;
  private items: HTMLElement[] = [];
  /** Every line's words with their statuses, for the video's score. */
  private tokens: AnalyzedToken[][] = [];
  private abort = new AbortController();
  /** Video settings changed here and not yet seen back from storage. */
  private mine: Partial<Settings["video"]> = {};
  lang: string | null = null;
  videoId: string | null = null;
  /** For the toolbar: null off a watch page, "loading", "none" (no subtitles Wordfinch can use), "shown". */
  state: "loading" | "none" | "noDictionary" | "shown" | null = null;
  private recording = false;
  /** Wordfinch's subtitles hidden for this video (h, or the transcript's button); back on the next video. */
  private hidden = false;
  private themeObserver: MutationObserver | null = null;
  /** Lines read off the page as the site draws them (no list up front): see startLive. */
  private liveMode = false;
  /** The live line showing now (its end isn't known yet). */
  private open: Line | null = null;
  /** In-browser translations of live lines. */
  private liveTr = new Map<Line, string>();
  /** Auto-pause stopped at a line's end: keep it showing until playback goes on. */
  private hold = false;
  private list: HTMLOListElement | null = null;
  /** Ends live reading and the watchdog (they outlive re-mounting). */
  private loadAbort: AbortController | null = null;
  /** The page lost Wordfinch's subtitles once: told the console (once per video). */
  private remounts = 0;
  private watched: string | null = null;
  /** Loads tried again for this video (the player wasn't ready: a pre-roll ad, a slow start). */
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  title = "";

  /** The settings as this site uses them (its own video settings where it has them), and as stored. */
  private settings: Settings;
  private raw: Settings;

  constructor(settings: Settings, private site: VideoSite, private hooks: VideoHooks) {
    this.raw = settings;
    this.settings = forSite(settings, site.id);
  }

  /** What Wordfinch did on this video, for the browser console (filter on "wordfinch"). */
  private log(msg: string) { console.info(`wordfinch (${this.site.name}): ${msg}`); }

  start(): void {
    void this.refreshLocks();
    addEventListener("keydown", (e) => this.onKey(e), { capture: true, signal: this.abort.signal });
    this.site.watch({
      changed: () => { void this.load(); },
      leaving: () => { this.generation++; this.teardown(); },
      reload: () => { void this.load(true); },
    }, this.abort.signal);
    void this.load();
  }

  destroy(): void {
    this.generation++;
    this.abort.abort();
    this.teardown();
    this.site.destroy?.();
  }

  /** Load again (a dictionary was installed or removed). */
  reload(): void {
    void this.load(true);
  }

  updateSettings(settings: Settings): void {
    const old = this.settings;
    this.raw = settings;
    settings = forSite(settings, this.site.id);
    // changes made here (keys, dragging) stay until the stored settings have them: the stored ones can
    // lag behind (two quick presses of e) and would undo them for a moment
    void this.refreshLocks();
    for (const [k, v] of Object.entries(this.mine)) {
      if (JSON.stringify(settings.video[k as keyof Settings["video"]]) === JSON.stringify(v)) delete this.mine[k as keyof Settings["video"]];
    }
    settings = { ...settings, video: { ...settings.video, ...this.mine } };
    this.settings = settings;
    if (this.on(old) !== this.on(settings) || old.video.translation !== settings.video.translation) {
      void this.load(true);
      return;
    }
    this.place();
    if (this.box) {
      this.box.dataset.mode = settings.video.translationMode;
      this.box.dataset.show = settings.video.showSubs;
    }
  }

  /** Change a video setting here (now) and save it. Not one the system configuration sets: then it
   *  says so and returns false. */
  private change(patch: Partial<Settings["video"]>, save = true): boolean {
    if (Object.keys(patch).some((k) => this.locked(`video.${k}`))) {
      this.toast("Set by your system configuration");
      return false;
    }
    Object.assign(this.mine, patch);
    this.settings = { ...this.settings, video: { ...this.settings.video, ...patch } };
    if (save) void saveSettings(sitePatch(this.raw, this.site.id, patch));   // the site's own setting, if it has one
    return true;
  }

  /** The translation line showing at t (lines are sorted: a binary search, as long files have many). */
  private translationAt(t: number): Line | undefined {
    return this.translation[lineAt(this.translation, t)];
  }

  /** A line's translation: made for it here (live lines), else the translation line at its middle. */
  private translationOf(line: Line): string {
    return this.liveTr.get(line) ?? translationOnly(line.text, this.translationAt((line.start + line.end) / 2)?.text ?? "");
  }

  /** Paths the system configuration sets (keys and dragging leave them alone). */
  private locked: (path: string) => boolean = () => false;
  private async refreshLocks() {
    this.locked = lockedBy(await loadManagedSettings().catch(() => ({})));
    // a change made here earlier doesn't hold against a setting the system configuration now sets
    for (const k of Object.keys(this.mine)) if (this.locked(`video.${k}`)) delete this.mine[k as keyof Settings["video"]];
  }

  /** Wordfinch's subtitles are on for this site. */
  private on(s: Settings): boolean {
    return s.video.enabled && (this.site.id === "local" || s.video.sites[this.site.id]);
  }

  /** An ad is playing in the player (same video element). */
  private adShowing(): boolean {
    const p = this.box?.parentElement;
    return !!p && !!this.site.adShowing?.(p);
  }

  /** Study keys: a previous line, d next line, r replay, q auto-pause, e translation mode. */
  private onKey(e: KeyboardEvent) {
    if (!e.isTrusted || !this.video || !this.lines.length || e.ctrlKey || e.metaKey || e.altKey || typingIn(e)) return;
    if (this.recording || this.adShowing()) return;
    const v = this.video;
    // just put a little before a line by these keys: that line counts as here
    const t = this.floorT >= 0 && v.currentTime < this.floorT && v.currentTime >= this.floorT - LEAD_IN - 0.1 ? this.floorT + 0.001 : v.currentTime;
    // the line we're in, or the last one before now
    let i = this.lines.findIndex((l) => l.start > t) - 1;
    if (i < -1) i = this.lines.length - 1;
    switch (actionOf(this.settings, e.key, VIDEO_KEYS)) {
      case "prev": {
        const inLine = i >= 0 && t < this.lines[i].end;
        const target = inLine ? i - 1 : i;
        this.seekTo(this.lines[Math.max(0, target)].start, true);
        break;
      }
      case "next":
        if (i + 1 >= this.lines.length) { if (this.liveMode) this.toast("The next line hasn't been seen yet"); break; }
        this.seekTo(this.lines[i + 1].start, true);
        break;
      case "replay":
        this.seekTo(this.lines[Math.max(0, i)].start, true);
        void v.play().catch(() => {});
        break;
      case "shadow": {
        const on = !this.settings.video.autoPause;
        if (this.change({ autoPause: on })) this.toast(on ? "Shadowing (pause after each line): on" : "Shadowing (pause after each line): off");
        break;
      }
      case "hide":
        this.setHidden(!this.hidden);
        this.toast(this.hidden ? `Wordfinch's subtitles hidden for this video (${keyLabel(this.settings.keys.hide)} to show)` : "Wordfinch's subtitles shown");
        break;
      case "translation": {
        const next = MODES[(MODES.indexOf(this.settings.video.translationMode) + 1) % MODES.length];
        if (!this.change({ translationMode: next })) break;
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

  /** Whether the page is dark (the site says so, else the page's actual background). */
  private isDark(from: Element): boolean {
    if (this.site.dark?.()) return true;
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
    const pos = this.settings.video.position;
    if (!box) return;
    box.toggleAttribute("data-placed", !!pos);
    box.style.left = pos ? `${pos.x * 100}%` : "";
    box.style.top = pos ? `${pos.y * 100}%` : "";
  }

  /** Dragging by the grip moves the subtitles anywhere on the video; the place is remembered. */
  private makeDraggable(grip: HTMLElement, player: HTMLElement) {
    grip.addEventListener("pointerdown", (e) => {
      if (!this.box || e.button !== 0) return;
      if (this.locked("video.position")) { this.toast("Set by your system configuration"); return; }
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
        this.change({ position: at(ev) }, false);
        this.place();
      };
      // a drag the browser cancels (lost capture) ends like a drop, so the place is saved either way
      const up = (ev: PointerEvent) => {
        grip.removeEventListener("pointermove", move);
        grip.removeEventListener("pointerup", up);
        grip.removeEventListener("pointercancel", up);
        delete grip.dataset.dragging;
        move(ev);
        void saveSettings({ video: { position: this.settings.video.position } });
      };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", up);
      grip.addEventListener("pointercancel", up);
    });
  }

  /** lead: start a little before t (lines are often timed a little late; not for lines read off the
   *  page as they show, whose times are when they were seen). */
  private seekTo(t: number, lead = false) {
    if (!this.video) return;
    this.floorT = lead && !this.liveMode ? t : -1;
    if (this.floorT >= 0) t = Math.max(0, t - LEAD_IN);
    this.autoPaused = -1;
    this.lastT = -1;
    this.hold = false;
    if (this.site.seek) this.site.seek(Math.max(0, t + 0.01));
    else this.video.currentTime = Math.max(0, t + 0.01);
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
    const translation = this.settings.video.translationMode === "hidden" ? "" : this.translationOf(line);   // only a shown translation
    const stem = `wordfinch-${this.videoId ?? "video"}-${Math.round(line.start * 1000)}`;
    // another word from a line already recorded: the same files (Anki keeps one copy; no replay)
    const kept = this.recorded.get(stem);
    if (kept && (kept.some((m) => m.field === "Video") || !this.settings.anki.videoClips)) {
      return { sentence: line.text, translation, url: this.site.link(line.start), title: this.title, media: kept };
    }
    const media: { field: string; name: string; data: string }[] = [];
    if (this.site.screenshot) {
      try { media.push({ field: "Screenshot", name: `${stem}.webp`, data: await screenshot(this.video) }); } catch (e) { console.warn(`wordfinch: no screenshot: ${e}`); }
    }
    if (this.site.record) {
      // the recording plays the line (no auto-pause, no keys meanwhile); afterwards the video is as it was
      this.recording = true;
      try {
        const r = await this.site.record(line.start, line.end, this.settings.anki.videoClips);
        media.push({ field: "Audio", name: `${stem}.webm`, data: r.audio });
        // the clip shows where the screenshot is (the screenshot as its still image, where a clip can't play)
        if (r.clip) media.push({ field: "Video", name: `${stem}-clip.webm`, data: r.clip });
      } catch (e) { console.warn(`wordfinch: no audio: ${e}`); }
      finally { this.recording = false; this.lastT = -1; }
    }
    if (media.some((m) => m.field === "Audio")) {
      this.recorded.delete(stem);
      this.recorded.set(stem, media);
      while (this.recorded.size > RECORDED_KEPT) this.recorded.delete(this.recorded.keys().next().value!);
    }
    return { sentence: line.text, translation, url: this.site.link(line.start), title: this.title, media };
  }

  /** Whether an element is part of Wordfinch's subtitles. */
  contains(el: Element | null): boolean {
    return !!el && !!this.box?.contains(el);
  }

  /** The popup opened on a word: pause if it's a subtitle word, so the line stays. */
  onPopupOpen(el: Element | null): void {
    // while a line is recorded for a card, it plays on (a pause would cut the recording short)
    if (this.video && this.contains(el) && !this.video.paused && !this.recording) {
      this.video.pause();
      this.pausedByPopup = true;
    }
  }

  onPopupClose(): void {
    if (this.pausedByPopup && this.video?.paused) void this.video.play().catch(() => {});
    this.pausedByPopup = false;
  }

  /** Load Wordfinch's subtitles for the video in the URL. A second call for the same video does nothing
   *  (sites announce the first video as a navigation too) unless forced (settings changed). */
  private async load(force = false): Promise<void> {
    const wanted = this.site.current();
    if (!force && wanted === this.watched && this.state !== null) return;
    const gen = ++this.generation;
    const stale = () => gen !== this.generation;
    this.teardown();
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    if (wanted !== this.watched) { this.hidden = false; this.retries = 0; }   // hiding is for one video
    this.watched = wanted;
    if (!this.on(this.settings) || wanted === null) return;
    this.state = "loading";
    const tl = this.settings.video.translation;
    const languages = this.hooks.languages?.() ?? LANGUAGES.map((l) => l.id);
    const got = await this.site.load({ wanted, stale, translation: tl, languages, log: (m) => this.log(m) }).catch((e) => {
      this.log(`couldn't load the subtitles: ${e}`);
      return null;
    });
    if (stale()) return;
    if (!got || (!got.lines.length && !got.live)) {   // nothing usable: the site's own subtitles stay
      this.state = "none";
      // the player may not have been ready (an ad first, a slow start): try again a few times for this video
      const delay = [3, 6, 12, 24, 30][this.retries];
      if (delay !== undefined) {
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          if (gen !== this.generation || this.site.current() !== wanted || this.state !== "none") return;
          this.retries++;
          this.log(`trying again (${this.retries})`);
          void this.load(true);
        }, delay * 1000);
      }
      return;
    }
    if (this.hooks.hasLanguage && !this.hooks.hasLanguage(got.lang)) {
      this.log(`subtitles in ${got.lang}, but its dictionary isn't installed (Wordfinch's settings → Dictionaries and word lists)`);
      this.state = "noDictionary";
      return;
    }

    const viaEngine = !got.translation.length && !!tl && this.settings.video.engine && !belongs(got.trackLang, tl) && !got.live;
    this.lines = got.lines;
    this.translation = got.translation;
    this.lang = got.lang;
    this.videoId = got.videoId;
    this.title = got.title;
    this.hooks.startPage(got.lang);
    this.loadAbort = new AbortController();
    this.remounts = 0;
    this.mount();
    if (!this.box) this.log("the player isn't on the page yet: waiting for it");
    else this.log(`showing Wordfinch's subtitles (${got.live ? "read as they show" : `${got.lines.length} lines`})`);
    this.state = "shown";
    if (viaEngine) void this.translateHere(gen, got.trackLang, tl);
    if (got.live) this.startLive(gen, got.live, got.trackLang, tl);
    this.watchdog(gen);
  }

  /** Sites rebuild their players (Netflix's React player replaces its elements, even the video):
   *  every second, check Wordfinch's subtitles are still in the player, on its current video, and
   *  put them back if not. Also mounts them once a player that wasn't there yet appears. */
  private watchdog(gen: number) {
    const timer = setInterval(() => {
      if (gen !== this.generation) { clearInterval(timer); return; }
      if (this.recording) return;
      const player = this.site.player(), video = this.site.video();
      if (!player || !video) return;
      const ok = !!this.box?.isConnected && player.contains(this.box) && this.video === video && !!this.style?.isConnected;
      if (ok) return;
      if (this.box) {
        if (++this.remounts > 20) return;   // something keeps taking them away: stop, don't flicker
        if (this.remounts <= 3) this.log("the player was rebuilt: putting the subtitles back");
      }
      this.remount();
    }, 1000);
    this.loadAbort?.signal.addEventListener("abort", () => clearInterval(timer));
  }

  /** Take Wordfinch's elements off the page and build them again in the current player (lines kept). */
  private remount() {
    cancelAnimationFrame(this.frame);
    this.videoAbort?.abort();
    this.ro?.disconnect();
    this.box?.remove();
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    this.panel?.remove();
    this.floatHost?.remove();
    this.style?.remove();
    this.box = this.lineEl = this.trEl = null;
    this.style = null;
    this.panel = this.floatHost = null;
    this.list = null;
    this.items = [];
    this.video = null;
    this.current = -2;
    this.lastT = -1;
    this.hold = false;
    this.mount();
  }

  /** Lines the site shows one at a time: each becomes a line (start: when it appeared, end: when it
   *  went), analysed and translated as it comes; the transcript grows. Seeking back to a line seen
   *  before shows that line again, not a second copy. */
  private startLive(gen: number, source: LiveSource, from: string, to: string) {
    if (!this.loadAbort) return;
    this.liveMode = true;
    const translate = !!to && this.settings.video.engine && !belongs(from, to);
    let count = 0;
    source.watch((text) => {
      const video = this.video;
      if (gen !== this.generation || !video) return;
      const t = video.currentTime;
      const playing = !video.paused && this.lastT >= 0 && t >= this.lastT && t - this.lastT < 3;
      const ended = this.open;
      if (ended) { ended.end = Math.max(ended.start + 0.05, t); this.open = null; }
      if (text) {
        // a line seen before, around this time
        let line = this.lines.find((l) => l.text === text && t >= l.start - 3 && t <= l.end + 0.5);
        if (line) line.start = Math.min(line.start, t);
        else {
          line = { start: t, end: Infinity, text };
          const at = this.lines.findIndex((l) => l.start > t);
          const i = at < 0 ? this.lines.length : at;
          this.lines.splice(i, 0, line);
          this.tokens.splice(i, 0, []);
          if (++count === 1) this.log("reading the subtitles off the page as they show");
          this.analyzeLive(gen, line);
          if (translate) void this.translateLive(gen, line, from, to);
          this.fillTranscript();
        }
        line.end = Infinity;
        this.open = line;
      }
      // pause after each line: the line that just ended, if it was played (not skipped by a seek)
      if (ended && ended !== this.open && playing && this.settings.video.autoPause && !this.recording && !this.adShowing()) {
        video.pause();
        this.hold = true;
        this.autoPaused = this.lines.indexOf(ended);
        this.current = -2;
        this.show(this.autoPaused);
        return;
      }
      this.current = -2;
      this.render();
    }, this.loadAbort.signal);
  }

  private analyzeLive(gen: number, line: Line) {
    send({ type: "analyze", lang: this.lang!, texts: [line.text] }).then(([tokens]) => {
      const i = this.lines.indexOf(line);
      if (gen !== this.generation || i < 0) return;
      this.tokens[i] = tokens;
      this.showScore();
      if (i === this.current) { this.current = -2; this.show(i); }   // now with words and pinyin at once
    }).catch(() => {});
  }

  private async translateLive(gen: number, line: Line, from: string, to: string) {
    try {
      const [text] = await send({ type: "translate", from: mozillaLang(from), to: mozillaLang(to), texts: [line.text], lang: this.lang ?? undefined });
      const i = this.lines.indexOf(line);
      if (gen !== this.generation || i < 0) return;
      this.liveTr.set(line, text);
      this.setTranscriptTranslation(i, text);
      if (i === this.current) { this.current = -2; this.show(i); }
    } catch (e) {
      this.log(`in-browser translation failed: ${e instanceof Error ? e.message : e}`);
    }
  }

  private mount() {
    const player = this.site.player();
    const video = this.site.video();
    if (!player || !video) return;
    this.style = document.createElement("style");
    this.style.dataset.wordfinchUi = "";
    this.style.textContent = STYLE + this.site.css;
    document.head.append(this.style);
    keepUserCssLast();

    this.box = document.createElement("div");
    this.box.dataset.wordfinchSubs = "";
    this.box.dataset.mode = this.settings.video.translationMode;
    this.box.dataset.show = this.settings.video.showSubs;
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
    // six dots, drawn (not a text glyph): they look the same in every font
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 10 16");
    svg.setAttribute("width", "10");
    svg.setAttribute("height", "16");
    svg.setAttribute("aria-hidden", "true");
    for (const [x, y] of [[2.5, 3], [7.5, 3], [2.5, 8], [7.5, 8], [2.5, 13], [7.5, 13]]) {
      const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      c.setAttribute("cx", String(x));
      c.setAttribute("cy", String(y));
      c.setAttribute("r", "1.4");
      c.setAttribute("fill", "currentColor");
      svg.append(c);
    }
    grip.append(svg);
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
    for (const type of ["seeked", "seeking", "loadedmetadata"]) video.addEventListener(type, () => { this.lastT = -1; this.hold = false; this.render(); }, opts);
    video.addEventListener("play", () => this.loop(), opts);
    this.render();
    if (!video.paused) this.loop();
    void this.placeTranscript();
  }

  /** No translation from the site: translate the lines in the browser, a batch at a time (first ones first). */
  private async translateHere(gen: number, from: string, to: string) {
    const lines = this.lines;
    const out: Line[] = lines.map((l) => ({ start: l.start, end: l.end, text: "" }));
    this.translation = out;
    this.log(`translating in the browser (Mozilla's engine, ${mozillaLang(from)} → ${to})`);
    const BATCH = 12;
    for (let i = 0; i < lines.length; i += BATCH) {
      if (gen !== this.generation) return;
      this.setStatus(`Translating… ${Math.min(i + BATCH, lines.length)}/${lines.length}`);
      let got: string[];
      try {
        got = await send({ type: "translate", from: mozillaLang(from), to: mozillaLang(to), texts: lines.slice(i, i + BATCH).map((l) => l.text), lang: this.lang ?? undefined });
      } catch (e) {
        this.log(`in-browser translation failed: ${e instanceof Error ? e.message : e}`);
        this.setStatus("");
        return;
      }
      if (gen !== this.generation) return;
      got.forEach((t, k) => { out[i + k].text = t; this.setTranscriptTranslation(i + k, t); });
      if (this.current >= i && this.current < i + BATCH) { const c = this.current; this.current = -2; this.show(c); }
    }
    this.setStatus("");
    this.log(`translated ${lines.length} lines in the browser`);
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

  /** Sites build their pages with scripts, sometimes after the player: wait for the transcript's place (up to 20 s). */
  private async placeTranscript() {
    const gen = this.generation;
    if (!this.site.transcriptHost) {
      const player = this.box?.parentElement;
      if (!player) return;
      const host = document.createElement("div");
      host.dataset.wordfinchFloat = "";
      // clicks here are Wordfinch's, not the player's (which would pause)
      for (const type of ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup"]) host.addEventListener(type, (e) => e.stopPropagation());
      player.append(host);
      this.floatHost = host;
      this.buildTranscript(host, true);
      return;
    }
    for (let i = 0; i < 100 && gen === this.generation; i++) {
      const column = this.site.transcriptHost();
      if (column && column.isConnected) { this.buildTranscript(column); return; }
      await new Promise((r) => setTimeout(r, 200));
    }
    if (gen === this.generation) this.log("no place for the transcript (the page's column didn't appear)");
  }

  /** The transcript in the page's column: every line, its time (click to go there), and the video's score. */
  private buildTranscript(column: HTMLElement, folded = false) {
    const panel = document.createElement("section");
    panel.dataset.wordfinchTranscript = "";
    panel.toggleAttribute("data-collapsed", folded);
    const header = document.createElement("header");
    const score = document.createElement("span");
    score.dataset.wordfinchScore = "";
    score.dataset.wordfinchUi = "";
    score.textContent = "wordfinch";
    const toggle = document.createElement("button");
    toggle.dataset.wordfinchUi = "";
    toggle.textContent = folded ? "Show transcript" : "Hide transcript";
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
    this.list = list;
    this.fillTranscript();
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
    if (this.liveMode || this.tokens.length) { this.showScore(); return; }   // live lines are analysed as they come; a remount has them
    const lang = this.lang!, gen = this.generation;
    send({ type: "analyze", lang, texts: this.lines.map((l) => l.text) }).then((tokens) => {
      if (gen !== this.generation) return;
      this.tokens = tokens;
      this.showScore();
    }).catch(() => {});
  }

  /** The transcript's lines (again when live lines came). */
  private fillTranscript() {
    const list = this.list;
    if (!list) return;
    list.replaceChildren();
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
      const t = document.createElement("span");   // also filled in later (in-browser translation)
      t.className = "wordfinch-tr";
      t.dataset.wordfinchUi = "";
      t.textContent = this.translationOf(line);
      li.append(t);
      list.append(li);
      return li;
    });
    this.markCurrent();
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
    if (this.hold) {   // auto-paused after a line: it stays until playback goes on
      if (this.video.paused) return;
      this.hold = false;
    }
    if (this.adShowing()) {   // an ad in the same video element: its times aren't the video's
      this.lastT = -1;
      this.show(-1);
      return;
    }
    const t = this.video.currentTime;
    const prev = this.lastT;
    this.lastT = t;
    // auto-pause: playing (not seeking: seeks reset lastT) across a line's end stops there, once; playing on
    // continues. Up to 3 s between checks counts as playing (a busy machine can be slow to repaint).
    if (this.settings.video.autoPause && !this.recording && !this.video.paused && prev >= 0 && t > prev && t - prev < 3) {
      if (this.floorT >= 0 && t < this.floorT - LEAD_IN - 1) this.floorT = -1;   // went back before it
      // lines ending before the line the keys went to don't count (the video starts a little before it)
      const k = this.lines.findIndex((l) => prev < l.end - 0.08 && l.end - 0.08 <= t && l.end - 0.08 > this.floorT);
      if (k >= 0 && k !== this.autoPaused) {
        this.floorT = -1;
        this.autoPaused = k;
        this.video.pause();
        this.hold = true;   // keep showing the line it paused on, also if the pause lands a frame past its end
        this.current = -2;
        this.show(k);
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
    this.trEl.textContent = line ? this.translationOf(line) : "";
    this.markCurrent();
  }

  private teardown() {
    this.loadAbort?.abort();
    this.loadAbort = null;
    cancelAnimationFrame(this.frame);
    this.videoAbort?.abort();
    this.ro?.disconnect();
    this.box?.remove();
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    this.panel?.remove();
    this.panel = null;
    this.floatHost?.remove();
    this.floatHost = null;
    this.items = [];
    this.tokens = [];
    this.list = null;
    this.liveMode = false;
    this.open = null;
    this.liveTr = new Map();
    this.hold = false;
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
