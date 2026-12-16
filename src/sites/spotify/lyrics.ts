// Spotify's web player, its lyrics view. The lines are page text, so the page reader marks their words;
// this finds the lines (Spotify's markup changes often, so several known shapes are tried), reads the page
// in the lyrics' language, puts a translation under each line, and keeps a click on a word from making
// Spotify jump to that line. Shadowing (video.autoPause) and the study keys work here too: the line playing
// is told by how Spotify styles it, and Spotify jumps to a line when it's clicked.
import { send } from "../../core/messages";
import { loadManagedSettings, lockedBy, saveSettings, type Settings } from "../../core/settings";
import { mozillaLang } from "../../mt/models";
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
[data-wordfinch-lyrics-toast] { position: fixed; top: 16px; left: 50%; transform: translateX(-50%); z-index: 2147483646;
  pointer-events: none; background: rgba(8, 8, 8, .85); color: #fff; padding: 5px 14px; border-radius: 6px; font: 14px sans-serif; }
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
  private settings: Settings;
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

  static here(settings: Settings): SpotifyLyrics | null {
    return location.hostname === "open.spotify.com" || fake() ? new SpotifyLyrics(settings) : null;
  }

  private constructor(settings: Settings) { this.settings = settings; }

  start(host: LyricsHost): void {
    this.host = host;
    this.mo = new MutationObserver(() => this.schedule());
    this.mo.observe(document.body ?? document.documentElement, { childList: true, subtree: true });
    addEventListener("keydown", (e) => this.onKey(e), { capture: true });
    // the user clicking a line jumps there: not a line ending
    addEventListener("click", (e) => { if (e.isTrusted && e.target instanceof Element && e.target.closest(LINE)) this.jumpedAt = Date.now(); }, { capture: true });
    loadManagedSettings().then((p) => { this.locked = lockedBy(p); }).catch(() => {});
    this.schedule();
  }

  updateSettings(settings: Settings): void {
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
      const lines = found.filter((el) => !found.some((o) => o !== el && o.contains(el)));
      if (lines.length) {
        if (this.shape !== sel) { this.shape = sel; this.reported = false; }
        return lines;
      }
    }
    return [];
  }

  private scan() {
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
    if (!lang) return;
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
    this.active = -1;
    this.pausedAfter = -1;
    this.lineMo?.disconnect();
    this.lineMo = new MutationObserver(() => this.track());
    this.lineMo.observe(box, { attributes: true, subtree: true, attributeFilter: ["class", "aria-current", "data-active"] });
    this.track();
  }

  /** The line playing changed: pause at the end of a line when shadowing. */
  private track() {
    const lines = this.lines();
    const i = SpotifyLyrics.playing(lines);
    if (i < 0 || i === this.active) return;
    const prev = this.active;
    this.active = i;
    if (i !== prev + 1 || prev < 0 || !this.settings.video.autoPause || Date.now() - this.jumpedAt < JUMP_MS) {
      this.pausedAfter = -1;
      return;
    }
    if (!this.isPlaying()) return;
    this.pausedAfter = prev;
    this.playButton()?.click();
  }

  /** Which line is playing: by a known marker, else by the classes. Lines that played, the line playing and
   *  lines to come are styled differently, so the lines fall into runs of the same look: the playing line
   *  is a run of one, between the others (or first, or last). -1 when it can't be told (unsynced lyrics). */
  static playing(lines: Element[]): number {
    const marked = lines.findIndex((l) => l.getAttribute("aria-current") === "true" || l.getAttribute("data-active") === "true"
      || Array.from(l.classList).some((c) => ACTIVE_CLASS.test(c)));
    if (marked >= 0) return marked;
    const looks = lines.map((l) => {
      let sig = "";
      // the line and its own wrappers (up to the box the other lines are in)
      for (let e: Element | null = l; e && !lines.some((o) => o !== l && e!.contains(o)); e = e.parentElement) sig += "|" + e.className;
      return sig;
    });
    const runs: { start: number; len: number }[] = [];
    looks.forEach((s, i) => { if (i && s === looks[i - 1]) runs[runs.length - 1].len++; else runs.push({ start: i, len: 1 }); });
    if (runs.length === 3 && runs[1].len === 1) return runs[1].start;
    if (runs.length === 2) {
      if (runs[0].len === 1 && runs[1].len > 1) return 0;
      if (runs[1].len === 1 && runs[0].len > 1) return runs[1].start;
    }
    return -1;
  }

  private playButton(): HTMLElement | null { return document.querySelector<HTMLElement>(PLAY); }

  private isPlaying(): boolean {
    const state = navigator.mediaSession?.playbackState;
    if (state === "playing" || state === "paused") return state === "playing";
    return PAUSE_LABEL.test(this.playButton()?.getAttribute("aria-label") ?? "");
  }

  /** Jump to a line (Spotify does when it's clicked; the click isn't the user's, so Wordfinch's popup ignores it). */
  private jump(line: Element) {
    this.jumpedAt = Date.now();
    this.pausedAfter = -1;
    (line as HTMLElement).click();
  }

  /** Study keys, as on videos: a previous line, d next line, r replay, q shadowing, e translation. */
  private onKey(e: KeyboardEvent) {
    if (!e.isTrusted || !this.on() || e.ctrlKey || e.metaKey || e.altKey || typingIn(e)) return;
    const lines = this.lines();
    if (!lines.length) return;
    const here = this.pausedAfter >= 0 ? this.pausedAfter : SpotifyLyrics.playing(lines);
    switch (e.key.toLowerCase()) {
      case "a": if (here > 0) this.jump(lines[here - 1]); break;
      case "d": if (here + 1 < lines.length) this.jump(lines[here + 1]); break;
      case "r": {
        if (here < 0) return;
        this.jump(lines[here]);
        // and play (after Spotify has taken the jump)
        setTimeout(() => { if (!this.isPlaying()) this.playButton()?.click(); }, 150);
        break;
      }
      case "q": {
        if (this.locked("video.autoPause")) { this.toast("Set by your system configuration"); break; }
        const on = !this.settings.video.autoPause;
        this.change({ autoPause: on });
        this.toast(on ? "Shadowing (pause after each line): on" : "Shadowing (pause after each line): off");
        break;
      }
      case "e": {
        if (this.locked("video.translationMode")) { this.toast("Set by your system configuration"); break; }
        const next = MODES[(MODES.indexOf(this.settings.video.translationMode) + 1) % MODES.length];
        this.change({ translationMode: next });
        this.toast(`Translation: ${next}`);
        break;
      }
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
  }

  /** A video setting changed here: now, and saved (the same settings as on videos). */
  private change(patch: Partial<Settings["video"]>) {
    Object.assign(this.mine, patch);
    this.settings = { ...this.settings, video: { ...this.settings.video, ...patch } };
    void saveSettings({ video: patch });
    this.scan();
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
        const got = await send({ type: "translate", from: mozillaLang(from), to: mozillaLang(to), texts: part });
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
