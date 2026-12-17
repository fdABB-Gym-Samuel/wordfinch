// Spotify's web player, its lyrics view. The lines are page text, so the page reader marks their words;
// this finds the lines (Spotify's markup changes often, so several known shapes are tried), reads the page
// in the lyrics' language, puts a translation under each line, and keeps a click on a word from making
// Spotify jump to that line. Shadowing (video.autoPause) and the study keys work here too. The line playing
// comes from the song's position and each line's start time, which Wordfinch's page-world script sees
// (src/entrypoints/spotify-main.content.ts); without them, from how Spotify styles the lines. Spotify jumps to
// a line when it's clicked; Wordfinch then moves the song a little earlier, so the first word isn't cut.
import { send } from "../../core/messages";
import { actionOf, forSite, keyLabel, loadManagedSettings, lockedBy, saveSettings, sitePatch, type Settings } from "../../core/settings";
import { mozillaLang } from "../../mt/models";
import { PageChannel } from "../../video/page-channel";
import type { LyricTiming } from "../../entrypoints/spotify-main.content";
import { KEY_HANDLER } from "../../entrypoints/spotify-keys.content";
import { keepUserCssLast } from "../../ui/theme";
import { detectLanguage } from "../../packs/detect";

/** Lyric lines, newest known shapes last. The first that finds any is used. */
const LINE_SELECTORS = [
  '[data-testid="lyrics-line"]',
  '[data-testid="fullscreen-lyric"]',
  '[class*="lyrics-lyricsContent-lyric"]',
  // 2026: hashed class names and no test ids; the lines are dir=auto in a box with Spotify's lyrics colours
  '[style*="--lyrics-color-"] div[dir="auto"]',
];
const LINE = LINE_SELECTORS.join(", ");
const TR = "data-wordfinch-lyric-tr";
const BATCH = 40;
const SETTLE_MS = 250;
const MISSING_MS = 6000;
const RETRY_MS = 60_000;
/** After Wordfinch or the user jumps to a line, the line changing isn't a line ending. */
const JUMP_MS = 1200;
/** Jumping to a line starts this much before it: lyrics are often timed a little late. */
const LEAD_IN = 0.4;
/** Shadowing pauses this much before the next line starts. */
const LEAD_OUT = 0.12;
const POLL_MS = 100;
const MODES = ["shown", "blurred", "hidden"] as const;
const PLAY = '[data-testid="control-button-playpause"]';
/** The play/pause button's label while playing ("Pause", in the interface's language). */
const PAUSE_LABEL = /paus|暂停|暫停|一時停止|일시정지|пауза|parar/i;
/** Classes Spotify has used for the line playing, before its class names were hashed. */
const ACTIVE_CLASS = /(^|[-_])(active|current|isActive)$/i;

const fake = () => import.meta.env.MODE === "test" && !!document.querySelector("[data-wordfinch-fake='spotify']");

const STYLE = `
[${TR}] { display: block; font-size: 0.55em; font-weight: 400; line-height: 1.3; opacity: 0.75; margin-top: 2px;
  letter-spacing: normal; transition: filter 120ms ease; }
[data-wordfinch-lyrics-mode="blurred"] [${TR}] { filter: blur(5px); }
[data-wordfinch-lyrics-mode="blurred"] :hover > [${TR}], [data-wordfinch-lyrics-mode="blurred"] [${TR}]:hover { filter: none; }
/* while shadowing is on: a badge above the player bar */
[data-wordfinch-lyrics-state] { position: fixed; bottom: 104px; left: 50%; transform: translateX(-50%); z-index: 2147483645;
  pointer-events: none; display: flex; align-items: center; gap: 8px; padding: 5px 14px; border-radius: 999px;
  background: color-mix(in srgb, var(--wordfinch-crust, #080808) 90%, transparent); color: var(--wordfinch-text, #fff);
  border: 1.5px solid var(--wordfinch-accent, #F5C400); font: 13px/1.3 var(--wordfinch-font, sans-serif);
  box-shadow: 0 8px 20px -8px rgb(0 0 0 / .6); }
[data-wordfinch-lyrics-state][hidden] { display: none; }
[data-wordfinch-lyrics-state] b { color: var(--wordfinch-accent, #F5C400); font-weight: 650; }
[data-wordfinch-lyrics-state] kbd { font: inherit; font-size: 11.5px; padding: 0 5px; border-radius: 4px; border: 1px solid currentColor; opacity: .8; }
[data-wordfinch-lyrics-toast] { position: fixed; top: 16px; left: 50%; transform: translateX(-50%); z-index: 2147483646;
  pointer-events: none; background: color-mix(in srgb, var(--wordfinch-crust, #080808) 88%, transparent); color: #fff; padding: 5px 14px;
  border-radius: 6px; font: 14px var(--wordfinch-font, sans-serif); }
@media (prefers-reduced-motion: reduce) { [${TR}] { transition: none; } }
`;

function typingIn(e: Event): boolean {
  const t = e.composedPath()[0];
  return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

export interface LyricsHost {
  /** Installed languages. */
  languages(): string[];
  /** Read the page in this language (the lyrics', which may not be the player's). */
  use(lang: string): void;
}

/** A line's own text: without Wordfinch's readings (ruby) and translation. */
function textOf(line: Element): string {
  let out = "";
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement?.closest(`rt, rp, [${TR}]`)) continue;
    out += (n as Text).data;
  }
  return out.replace(/\s+/g, " ").trim();
}

export class SpotifyLyrics {
  /** The settings as Spotify's lyrics use them (their own video settings where set), and as stored. */
  private settings: Settings;
  private raw: Settings;
  private host: LyricsHost | null = null;
  private lang: string | null = null;
  private mo: MutationObserver | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private style: HTMLStyleElement | null = null;
  /** "to|text" → translation. */
  private cache = new Map<string, string>();
  private pending = new Set<string>();
  private failedAt = 0;
  private shape = "";
  private since = 0;
  private reported = false;
  private locked: (path: string) => boolean = () => false;
  /** Watches the lines' classes, to tell the line playing (attributes only, on the lyrics box). */
  private lineMo: MutationObserver | null = null;
  private box: Element | null = null;
  private active = -1;
  /** The line that ended when shadowing paused the song (r replays it), or -1. */
  private pausedAfter = -1;
  private jumpedAt = 0;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private mine: Partial<Settings["video"]> = {};
  private channel: PageChannel | null = null;
  private polling = false;
  /** The player's audio element, as last seen (null: not seen). */
  private media: { paused: boolean; time: number } | null = null;
  /** Spotify's lyrics data: its lines' start times. */
  /** Every lyrics set Spotify fetched lately (the song playing, and songs fetched ahead). */
  private timings: LyricTiming[][] = [];
  private timingsN = 0;
  /** Each line's start (NaN where the data has no matching line), for the lines as last found. */
  private starts: number[] = [];
  private startsFor = "";
  private lastT = -1;
  /** After Wordfinch jumps to line i (a little before it), the lines before i don't end: shadowing starts at i. */
  private floor = -1;
  /** Without Spotify's lyrics data: where lines were seen to start (line → the song's time), as the song plays. */
  private seenStart = new Map<number, number>();
  private requests = 0;
  private requestError = "";
  private handled = new WeakSet<Event>();
  /** The song's time when shadowing paused it. */
  private pausedAt = -1;
  private told = "";
  /** The lyrics on the page are in a language you have installed: only then shadowing and the keys act. */
  private readable = false;

  static here(settings: Settings): SpotifyLyrics | null {
    return location.hostname === "open.spotify.com" || fake() ? new SpotifyLyrics(settings) : null;
  }

  private abort = new AbortController();
  private constructor(settings: Settings) { this.raw = settings; this.settings = forSite(settings, "spotify"); }

  start(host: LyricsHost): void {
    this.host = host;
    this.mo = new MutationObserver(() => this.schedule());
    this.mo.observe(document.body ?? document.documentElement, { childList: true, subtree: true });
    // keys: from the listener that runs before Spotify's scripts (spotify-keys.content.ts), else from here
    (globalThis as Record<string, unknown>)[KEY_HANDLER] = (e: KeyboardEvent) => this.onKey(e);
    const signal = this.abort.signal;
    addEventListener("keydown", (e) => { if (this.onKey(e)) { e.preventDefault(); e.stopPropagation(); } }, { capture: true, signal });
    // the user clicking a line jumps there: not a line ending
    addEventListener("click", (e) => {
      if (e.isTrusted && e.target instanceof Element && e.target.closest(LINE)) { this.jumpedAt = Date.now(); this.pausedAfter = -1; this.lastT = -1; this.floor = -1; }
    }, { capture: true, signal });
    loadManagedSettings().then((p) => { this.locked = lockedBy(p); }).catch(() => {});
    this.channel = new PageChannel("wordfinch-spfy");
    const poll = setInterval(() => void this.poll(), POLL_MS);
    signal.addEventListener("abort", () => clearInterval(poll));
    this.schedule();
  }

  /** Wordfinch switched off: the lyrics view as Spotify draws it, no listeners left. */
  stop(): void {
    this.abort.abort();
    this.mo?.disconnect();
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const g = globalThis as Record<string, unknown>;
    if (g[KEY_HANDLER]) delete g[KEY_HANDLER];
    this.channel?.destroy();
    this.channel = null;
    this.host = null;
    this.clear();
    document.querySelector("[data-wordfinch-lyrics-state]")?.remove();
    document.querySelector("[data-wordfinch-lyrics-toast]")?.remove();
  }

  /** Where the song is, from the page-world script; and the line playing, from the lines' start times. */
  private async poll() {
    if (this.polling || !this.channel || !this.on() || !this.box || document.hidden) return;
    this.polling = true;
    try {
      const st = await this.channel.ask("state", {}, 1000);
      this.media = st.media ? { paused: st.paused === true, time: Number(st.time) } : null;
      this.requests = Number(st.requests) || 0;
      this.requestError = typeof st.lyricsError === "string" ? st.lyricsError : "";
      // played on after a shadowing pause: the line that ended isn't "here" any more
      if (this.pausedAfter >= 0 && this.media && !this.media.paused && this.pausedAt >= 0 && this.media.time > this.pausedAt + 0.4) this.pausedAfter = -1;
      if (typeof st.lyricsN === "number" && st.lyricsN !== this.timingsN) {
        const l = await this.channel.ask("lyrics", {}, 1000);
        this.timingsN = st.lyricsN;
        this.timings = Array.isArray(l.sets) ? (l.sets as unknown[]).filter(Array.isArray).map((set) =>
          (set as LyricTiming[]).filter((x) => typeof x?.start === "number" && typeof x.text === "string")) : [];
        this.startsFor = "";
      }
      this.byTime();
      this.showState();
    } catch {
      this.media = null;   // the page-world script isn't there (or not yet)
    } finally {
      this.polling = false;
    }
  }

  /** The lines' start times: Spotify's lyrics data matched to the lines on the page, by their text. */
  private startsOf(lines: Element[]): number[] {
    const texts = lines.map(textOf);
    const key = this.timingsN + "|" + texts.join("\n");
    if (key === this.startsFor) return this.starts;
    this.startsFor = key;
    // ignore spacing, case and punctuation: the page and the data may write them differently
    const norm = (t: string) => (t.trim() || "♪").replace(/[\s\p{P}]+/gu, "").toLowerCase();
    const match = (set: LyricTiming[]) => {
      const data = set.map((x) => norm(x.text));
      const starts = texts.map(() => NaN);
      let j = 0, matched = 0;
      texts.forEach((t, i) => {
        const n = norm(t);
        for (let k = j; k < Math.min(data.length, j + 4); k++) {
          if (data[k] === n) { starts[i] = set[k].start; j = k + 1; matched++; break; }
        }
      });
      return { starts, matched };
    };
    // the set that matches the lines on screen best (Spotify also fetches songs ahead)
    let best = { starts: [] as number[], matched: 0 };
    for (const set of this.timings) {
      const m = match(set);
      if (m.matched > best.matched) best = m;
    }
    // too few lines match: other lyrics (another song's data) — don't use it
    this.starts = best.matched >= Math.max(2, lines.length * 0.6) ? best.starts : [];
    this.tell(this.starts.length ? `line times from Spotify's lyrics data (${best.matched}/${lines.length} lines)`
      : `the line playing told by how Spotify styles the lines (lyrics data: ${this.timings.length} songs, best match ${best.matched}/${lines.length} lines)`);
    return this.starts;
  }

  private tell(how: string) {
    if (how === this.told) return;
    this.told = how;
    console.info(`wordfinch (Spotify): ${how}; the song's audio: ${this.media ? "found" : "not found"}; lyrics requests seen: ${this.requests}${this.requestError ? ` (${this.requestError})` : ""}`);
  }

  /** The line playing by the song's position, or -1. */
  private lineAt(t: number, starts: number[]): number {
    let i = -1;
    starts.forEach((s, k) => { if (s <= t + 0.05) i = k; });
    return i;
  }

  /** The end of line k: the next line's start. */
  private endOf(k: number, starts: number[]): number {
    for (let n = k + 1; n < starts.length; n++) if (Number.isFinite(starts[n])) return starts[n];
    return Infinity;
  }

  /** Shadowing by time: playing across a line's end pauses there, once. */
  private byTime() {
    const lines = this.lines();
    const starts = this.media && lines.length ? this.startsOf(lines) : [];
    if (!this.media || !starts.length || !this.readable) { this.lastT = -1; return; }
    const t = this.media.time, prev = this.lastT;
    this.lastT = this.media.paused ? -1 : t;
    this.active = this.lineAt(t, starts);
    if (this.pausedAfter >= 0 && !(t >= starts[this.pausedAfter])) this.pausedAfter = -1;   // went back before it
    if (this.pausedAfter >= 0 && !this.media.paused && t > this.endOf(this.pausedAfter, starts) + 0.5) this.pausedAfter = -1;   // played on
    if (!this.settings.video.autoPause || this.media.paused || prev < 0 || t <= prev || t - prev > 1.5) return;
    for (let k = Math.max(0, this.floor); k < starts.length; k++) {
      if (!Number.isFinite(starts[k])) continue;
      const end = this.endOf(k, starts) - LEAD_OUT;
      if (prev < end && end <= t && k !== this.pausedAfter) {
        this.pausedAfter = k;
        this.lastT = -1;
        this.floor = -1;
        this.pause();
        return;
      }
    }
  }

  private pause() {
    setTimeout(() => this.showState(), 200);
    this.pausedAt = this.media?.time ?? -1;
    const b = this.playButton();
    if (b) b.click();
  }

  /** Whether the line playing comes from the lines' times (else from their looks). */
  private timed(): boolean { return !!this.media && this.starts.length > 0; }

  updateSettings(settings: Settings): void {
    this.raw = settings;
    settings = forSite(settings, "spotify");
    // changes made here by key stand until the stored settings have them (older saves may still arrive)
    for (const [k, v] of Object.entries(this.mine)) {
      if (settings.video[k as keyof Settings["video"]] === v) delete this.mine[k as keyof Settings["video"]];
    }
    this.settings = { ...settings, video: { ...settings.video, ...this.mine } };
    this.schedule();
  }

  /** Installed languages changed. */
  reload(): void { this.lang = null; this.schedule(); }

  /** Whether an element is in a lyric line (a click on a word there is for Wordfinch, not for seeking). */
  owns(el: EventTarget | null): boolean {
    return this.on() && el instanceof Element && !!el.closest(LINE);
  }

  /** The card for a word in a line: the line, its translation, the song. */
  cardFor(el: Element | null): { sentence: string; translation: string; url: string; title: string; media: [] } | null {
    const line = this.on() ? el?.closest(LINE) : null;
    if (!line) return null;
    const sentence = textOf(line);
    const to = this.target();
    return { sentence, translation: (to && this.cache.get(`${to}|${sentence}`)) ?? "", url: location.href, title: document.title, media: [] };
  }

  private on(): boolean { return this.settings.lyrics.spotify; }

  private target(): string | null {
    const to = this.settings.video.translation;
    if (!this.settings.lyrics.translate || !to || this.settings.video.translationMode === "hidden") return null;
    return this.lang && mozillaLang(to) === mozillaLang(this.lang) ? null : to;
  }

  private schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.scan(); }, SETTLE_MS);
  }

  private lines(): Element[] {
    for (const sel of LINE_SELECTORS) {
      const found = Array.from(document.querySelectorAll(sel));
      // the outermost: a line's own parts may match too
      const outer = found.filter((el) => !found.some((o) => o !== el && o.contains(el)));
      // the biggest set of lines together (the lyrics view, not a few lines in a card beside it)
      const groups = new Map<Element | null, Element[]>();
      for (const el of outer) {
        let box = el.parentElement;
        while (box && !outer.some((o) => o !== el && box!.contains(o))) box = box.parentElement;
        const g = groups.get(box);
        if (g) g.push(el); else groups.set(box, [el]);
      }
      const lines = [...groups.values()].sort((a, b) => b.length - a.length)[0] ?? [];
      if (lines.length) {
        if (this.shape !== sel) { this.shape = sel; this.reported = false; }
        return lines;
      }
    }
    return [];
  }

  private scan() {
    try { this.scanLines(); } finally { this.showState(); }
  }

  private scanLines() {
    if (!this.host) return;
    if (!this.on()) { this.clear(); return; }
    const lines = this.lines();
    if (!lines.length) { this.missing(); return; }
    this.since = 0;
    const texts = lines.map(textOf);
    // the lyrics' language, never the player's (document.lang is the interface's)
    const lang = detectLanguage(texts.join("\n"), this.host.languages());
    if (!this.reported) {
      this.reported = true;
      console.info(`wordfinch (Spotify): ${lines.length} lyric lines (${this.shape}), language: ${lang ?? "none installed"}`);
    }
    this.readable = !!lang;
    if (!lang) { this.pausedAfter = -1; this.lastT = -1; return; }   // a song in another language: leave it alone
    if (lang !== this.lang) { this.lang = lang; this.host.use(lang); }
    this.follow(lines);
    this.translate(lines, texts);
  }

  /** Watch the lyrics box for the line playing changing (at once, not after the page settles). */
  private follow(lines: Element[]) {
    let box: Element | null = lines[0].parentElement;
    while (box && !lines.every((l) => box!.contains(l))) box = box.parentElement;
    if (!box || box === this.box) { this.track(); return; }
    this.box = box;
    this.seenStart.clear();
    this.active = -1;
    this.pausedAfter = -1;
    this.lineMo?.disconnect();
    this.lineMo = new MutationObserver((records) => this.track(records));
    this.lineMo.observe(box, { attributes: true, subtree: true, attributeFilter: ["class", "aria-current", "data-active"], attributeOldValue: true });
    this.track();
  }

  /** The line playing changed: pause at the end of a line when shadowing. */
  private track(records?: MutationRecord[]) {
    if (this.timed() || !this.readable) return;
    const lines = this.lines();
    let i = SpotifyLyrics.playing(lines);
    if (i < 0 && records) i = SpotifyLyrics.changedTo(lines, records, this.active);
    if (i < 0 || i === this.active) return;
    const prev = this.active;
    this.active = i;
    // a line seen starting while playing on (not jumped to): where it starts, for replaying it early
    if (i === prev + 1 && this.media && !this.media.paused && Date.now() - this.jumpedAt >= JUMP_MS) this.seenStart.set(i, Math.max(0, this.media.time - POLL_MS / 1000));
    if (prev < this.floor) return;   // the lead-in before a line jumped to
    this.floor = -1;
    if (i !== prev + 1 || prev < 0 || !this.settings.video.autoPause || Date.now() - this.jumpedAt < JUMP_MS) {
      this.pausedAfter = -1;
      return;
    }
    if (!this.isPlaying()) return;
    this.pausedAfter = prev;
    this.pause();
  }

  /** Which line is playing: by a known marker, else by the classes. Lines that played, the line playing and
   *  lines to come are styled differently, so the lines fall into runs of the same look: the playing line
   *  is a run of one, between the others (or first, or last). -1 when it can't be told (unsynced lyrics). */
  static playing(lines: Element[]): number {
    const marked = lines.findIndex((l) => l.getAttribute("aria-current") === "true" || l.getAttribute("data-active") === "true"
      || Array.from(l.classList).some((c) => ACTIVE_CLASS.test(c)));
    if (marked >= 0) return marked;
    const looks = lines.map((l) => SpotifyLyrics.look(l, lines));
    // the lines in runs of the same look: played, playing, to come
    const runs: { start: number; len: number }[] = [];
    looks.forEach((s, i) => { if (i && s === looks[i - 1]) runs[runs.length - 1].len++; else runs.push({ start: i, len: 1 }); });
    // (not when the first lines just have an extra class the middle one lacks: those are lit, it is to come)
    if (runs.length === 3 && runs[1].len === 1 && !SpotifyLyrics.marks(looks[runs[0].start], looks[runs[1].start])) return runs[1].start;
    if (runs.length === 2) {
      if (runs[1].len === 1 && runs[0].len > 1 && !SpotifyLyrics.marks(looks[runs[0].start], looks[runs[1].start])) return runs[1].start;
      // lines played and the line playing look alike (Spotify, December 2026: an extra class), lines to come don't
      return runs[0].len - 1;
    }
    // More runs: some lines are styled their own way (a "♪" line, the credits). Then the playing line is where the
    // class lines light up with ends: a class on the first lines (nearly all of them up to its last), on none
    // after, not on all of them. At a song's start only its first line has it.
    const classes = looks.map((x) => new Set(x.split(/[\s|>]+/).filter(Boolean)));
    let lit = -1, litCount = 0;
    for (const c of new Set(classes.flatMap((x) => [...x]))) {
      const has = classes.map((x) => x.has(c));
      const last = has.lastIndexOf(true);
      const count = has.filter(Boolean).length;
      if (count === lines.length || last === lines.length - 1) continue;
      if (has[0] && count >= Math.max(1, (last + 1) * 0.8) && count > litCount) { lit = last; litCount = count; }
    }
    if (lit >= 0) return lit;
    return -1;
  }

  /** Whether look a has every class look b has, and more (lines lit up so far, against lines to come). */
  private static marks(a: string, b: string): boolean {
    const classes = (x: string) => new Set(x.split(/[\s|>]+/).filter(Boolean));
    const ca = classes(a), cb = classes(b);
    return ca.size > cb.size && [...cb].every((c) => ca.has(c));
  }

  /** How a line looks: its classes, its own wrappers' (up to the box the other lines are in) and its children's. */
  static look(l: Element, lines: Element[]): string {
    let sig = "";
    for (let e: Element | null = l; e && !lines.some((o) => o !== l && e!.contains(o)); e = e.parentElement) sig += "|" + e.className;
    for (const c of Array.from(l.children)) if (!c.matches("wordfinch-word, [data-wordfinch-ui]")) sig += ">" + c.className;
    return sig + "|" + (l.getAttribute("aria-current") ?? "") + (l.getAttribute("data-active") ?? "");
  }

  /** The line that became the playing one, from the lines whose look just changed: the one that now looks
   *  like no other (the last of them, as a line ending changes it and the one before); else the line after the
   *  one playing, when only it changed (the last line lit up, when all lines then look alike). -1 if none. */
  static changedTo(lines: Element[], records: MutationRecord[], active = -1): number {
    const changed = new Set<number>();
    for (const r of records) {
      const t = r.target as Element;
      if (t.closest?.("wordfinch-word, [data-wordfinch-ui]")) continue;
      if (r.attributeName && r.oldValue === t.getAttribute(r.attributeName)) continue;   // set to what it was
      const i = lines.findIndex((l) => l === t || l.contains(t) || t.contains(l));
      if (i >= 0 && !(t.contains(lines[i]) && t !== lines[i] && lines.some((o) => o !== lines[i] && t.contains(o)))) changed.add(i);
    }
    if (!changed.size) return -1;
    const looks = lines.map((l) => SpotifyLyrics.look(l, lines));
    const count = new Map<string, number>();
    for (const x of looks) count.set(x, (count.get(x) ?? 0) + 1);
    const unique = [...changed].filter((i) => count.get(looks[i]) === 1);
    if (unique.length) return Math.max(...unique);
    return changed.size === 1 && changed.has(active + 1) && active >= 0 ? active + 1 : -1;
  }

  private playButton(): HTMLElement | null { return document.querySelector<HTMLElement>(PLAY); }

  private isPlaying(): boolean {
    if (this.media) return !this.media.paused;
    const state = navigator.mediaSession?.playbackState;
    if (state === "playing" || state === "paused") return state === "playing";
    return PAUSE_LABEL.test(this.playButton()?.getAttribute("aria-label") ?? "");
  }

  /** Jump to a line (Spotify does when it's clicked; the click isn't the user's, so Wordfinch's popup ignores it). */
  private jump(lines: Element[], i: number) {
    this.jumpedAt = Date.now();
    this.pausedAfter = -1;
    this.lastT = -1;
    this.floor = i;
    (lines[i] as HTMLElement).click();
    const start = this.timed() ? this.starts[i] : this.seenStart.get(i) ?? NaN;
    if (Number.isFinite(start) && start > 0) {
      void this.channel?.ask("nudge", { near: start, to: start - LEAD_IN }, 3000).then((r) => {
        if (!r.done) console.info(`wordfinch (Spotify): couldn't start the line earlier (the song was at ${r.before ?? "?"} s, the line starts at ${start} s)`);
      }).catch(() => {});
    }
  }

  /** The line playing (or that just ended, when shadowing paused the song), or -1. */
  private here(lines: Element[]): number {
    // the line shadowing paused after, until the song plays on (pausedAfter is cleared then): the state
    // polled may not show the pause yet
    if (this.pausedAfter >= 0) return this.pausedAfter;
    if (this.timed()) {
      const i = this.lineAt(this.media!.time, this.starts);
      return this.floor > i ? this.floor : i;   // just jumped to a little before line floor
    }
    let i = SpotifyLyrics.playing(lines);
    if (i < 0) i = this.active;
    return this.floor > i ? this.floor : i;
  }

  /** Study keys, as on videos (Settings → Keys): previous and next line, replay, shadowing, translation. */
  private onKey(e: KeyboardEvent): boolean {
    if (this.handled.has(e) || !e.isTrusted || !this.on() || e.ctrlKey || e.metaKey || e.altKey || typingIn(e)) return false;
    const action = actionOf(this.settings, e.key, ["prev", "next", "replay", "shadow", "translation"]);
    if (!action) return false;
    if (!this.readable) return false;   // lyrics in a language you don't have: the keys are Spotify's (and the page's)
    const lines = this.lines();
    if (!lines.length) return false;
    this.handled.add(e);
    const here = this.here(lines);
    const key = action;
    if (here < 0 && (key === "prev" || key === "next" || key === "replay") && !this.told.startsWith("line times")) this.describe(lines);
    switch (key) {
      case "prev": if (here > 0) this.jump(lines, here - 1); else if (here === 0) this.jump(lines, 0); break;
      case "next": if (here >= 0 && here + 1 < lines.length) this.jump(lines, here + 1); break;
      case "replay": {
        if (here < 0) break;
        this.jump(lines, here);
        // and play (after Spotify has taken the jump)
        setTimeout(() => { if (!this.isPlaying()) this.playButton()?.click(); }, 250);
        break;
      }
      case "shadow": {
        if (this.locked("video.autoPause")) { this.toast("Set by your system configuration"); break; }
        const on = !this.settings.video.autoPause;
        this.toast(on ? "Shadowing (pause after each line): on" : "Shadowing (pause after each line): off");
        this.change({ autoPause: on });
        break;
      }
      case "translation": {
        if (this.locked("video.translationMode")) { this.toast("Set by your system configuration"); break; }
        const next = MODES[(MODES.indexOf(this.settings.video.translationMode) + 1) % MODES.length];
        this.toast(`Translation: ${next}`);
        this.change({ translationMode: next });
        break;
      }
    }
    return true;
  }

  /** The line playing can't be told: say what the lines look like (to fix this for Spotify's current page). */
  private describe(lines: Element[]) {
    const look = (l: Element) => [l, ...Array.from(l.children).filter((c) => !c.matches("wordfinch-word, [data-wordfinch-ui]"))]
      .map((e) => e.tagName.toLowerCase() + (e.className ? "." + String(e.className).trim().split(/\s+/).join(".") : "")).join(" > ");
    const sample = lines.slice(0, 4).map(look);
    console.info(`wordfinch (Spotify): can't tell which line is playing. The song's audio: ${this.media ? "found" : "not found"}; Spotify's lyrics data: ${this.timings.length} songs (lyrics requests seen: ${this.requests}${this.requestError ? `, ${this.requestError}` : ""}). The first lines look like:\n${sample.join("\n")}`);
  }

  /** A video setting changed here: now, and saved (the same settings as on videos). */
  private change(patch: Partial<Settings["video"]>) {
    Object.assign(this.mine, patch);
    this.settings = { ...this.settings, video: { ...this.settings.video, ...patch } };
    void saveSettings(sitePatch(this.raw, "spotify", patch));   // Spotify's own setting, if it has one
    try { this.scan(); } catch (e) { console.warn("wordfinch (Spotify):", e); }
  }

  /** The badge: shown while shadowing is on for lyrics Wordfinch reads; says when it paused the song. */
  private showState() {
    let el = document.querySelector<HTMLElement>("[data-wordfinch-lyrics-state]");
    const show = this.on() && this.readable && this.settings.video.autoPause && !!this.box?.isConnected;
    if (!show) { if (el) el.hidden = true; return; }
    this.ensureStyle();
    if (!el) {
      el = document.createElement("div");
      el.dataset.wordfinchLyricsState = "";
      el.dataset.wordfinchUi = "";
      el.setAttribute("role", "status");
      document.body.append(el);
    }
    el.hidden = false;
    const paused = this.pausedAfter >= 0 && !this.isPlaying();
    const want = paused ? `paused · ${keyLabel(this.settings.keys.replay)} replays the line` : `${keyLabel(this.settings.keys.shadow)} turns it off`;
    if (el.dataset.text === want) return;
    el.dataset.text = want;
    const b = document.createElement("b");
    b.textContent = "Shadowing";
    const rest = document.createElement("span");
    rest.textContent = want;
    el.replaceChildren(b, rest);
  }

  private toast(text: string) {
    this.ensureStyle();
    let el = document.querySelector<HTMLElement>("[data-wordfinch-lyrics-toast]");
    if (!el) {
      el = document.createElement("div");
      el.dataset.wordfinchLyricsToast = "";
      el.dataset.wordfinchUi = "";
      document.body.append(el);
    }
    el.textContent = text;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el!.remove(), 1500);
  }

  /** On the lyrics page with no lines found: say so once (Spotify may have changed its markup). */
  private missing() {
    if (!/\/lyrics/.test(location.pathname) || this.reported) return;
    const now = Date.now();
    if (!this.since) { this.since = now; setTimeout(() => this.schedule(), MISSING_MS + 50); return; }
    if (now - this.since < MISSING_MS) return;
    this.reported = true;
    const coloured = document.querySelectorAll('[style*="--lyrics-color"]').length;
    console.info(`wordfinch (Spotify): no lyric lines found on the lyrics page (tried ${LINE_SELECTORS.join(" | ")}; boxes with lyrics colours: ${coloured})`);
  }

  private translate(lines: Element[], texts: string[]) {
    const to = this.target();
    if (!to) { this.clearTranslations(); return; }
    this.ensureStyle();
    document.documentElement.dataset.wordfinchLyricsMode = this.settings.video.translationMode;
    const want: string[] = [];
    lines.forEach((line, i) => {
      const text = texts[i];
      if (!text) return;
      const key = `${to}|${text}`;
      const tr = this.cache.get(key);
      if (tr !== undefined) this.put(line, text, tr);
      else if (!this.pending.has(key)) { this.pending.add(key); want.push(text); }
    });
    if (want.length && Date.now() - this.failedAt > RETRY_MS) void this.fetch(this.lang!, to, [...new Set(want)]);
    else for (const t of want) this.pending.delete(`${to}|${t}`);
  }

  private async fetch(from: string, to: string, texts: string[]) {
    try {
      for (let i = 0; i < texts.length; i += BATCH) {
        const part = texts.slice(i, i + BATCH);
        const got = await send({ type: "translate", from: mozillaLang(from), to: mozillaLang(to), texts: part, lang: from });
        part.forEach((t, j) => this.cache.set(`${to}|${t}`, got[j] ?? ""));
        this.schedule();
      }
    } catch (e) {
      this.failedAt = Date.now();
      console.warn(`wordfinch (Spotify): couldn't translate the lyrics: ${e instanceof Error ? e.message : e}`);
    } finally {
      for (const t of texts) this.pending.delete(`${to}|${t}`);
    }
  }

  /** The translation under a line (made once; changed when the line or translation is). */
  private put(line: Element, text: string, tr: string) {
    let el = line.querySelector(`:scope > [${TR}]`) as HTMLElement | null;
    if (el && el.dataset.src === text && el.textContent === tr) return;
    if (!tr) { el?.remove(); return; }
    if (!el) {
      el = document.createElement("div");
      el.setAttribute(TR, "");
      el.dataset.wordfinchUi = "";   // not read as page text
      line.append(el);
    }
    el.dataset.src = text;
    el.textContent = tr;
  }

  private ensureStyle() {
    if (this.style?.isConnected) return;
    this.style = document.createElement("style");
    this.style.dataset.wordfinchUi = "";
    this.style.textContent = STYLE;
    document.head.append(this.style);
    keepUserCssLast();
  }

  private clearTranslations() {
    for (const el of document.querySelectorAll(`[${TR}]`)) el.remove();
  }

  private clear() {
    this.lineMo?.disconnect();
    this.lineMo = null;
    this.box = null;
    this.active = -1;
    this.pausedAfter = -1;
    this.clearTranslations();
    this.style?.remove();
    delete document.documentElement.dataset.wordfinchLyricsMode;
  }
}
