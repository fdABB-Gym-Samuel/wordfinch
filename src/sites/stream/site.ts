// Streaming sites with Chinese (and other) subtitles: iQIYI, WeTV, Youku, Viki. One adapter for all,
// needing as little of each site as possible, since their players change without notice:
//  1. the video's own subtitle tracks (video.textTracks): every line up front when the track is
//     complete, else as each line becomes active;
//  2. the site's subtitle element at a known place, read as lines show;
//  3. else found: an element over the lower part of the video whose short text keeps changing and
//     is in an installed language.
// The console says which (filter on "wordfinch").
import { detectLanguage, LANGUAGES } from "../../packs/detect";
import type { Line } from "../../video/lines";
import type { LiveSource, LoadContext, Loaded, VideoSite } from "../../video/site";
import { belongs } from "../youtube/site";

type StreamId = "iqiyi" | "wetv" | "youku" | "viki";
interface StreamConfig { id: StreamId; name: string; hosts: RegExp; subtitles: string[]; players: string[] }

const CONFIGS: StreamConfig[] = [
  { id: "iqiyi", name: "iQIYI", hosts: /(^|\.)(iq|iqiyi)\.com$/, subtitles: [".iqp-subtitle", "[class*='subtitle-text']"], players: [".iqp-player", "#playerContainer"] },
  { id: "wetv", name: "WeTV", hosts: /(^|\.)wetv\.vip$/, subtitles: [".txp_subtitles", "[class*='txp_subtitle']"], players: [".txp_player", "#player"] },
  { id: "youku", name: "Youku", hosts: /(^|\.)youku\.(com|tv)$/, subtitles: [".subtitle-text", "[class*='kui-subtitle']"], players: [".youku-player", "#ykPlayer"] },
  { id: "viki", name: "Viki", hosts: /(^|\.)viki\.com$/, subtitles: [".vjs-text-track-display", "[class*='SubtitleText']"], players: [".video-js", "[class*='VideoPlayer']"] },
];

const fake = () => import.meta.env.MODE === "test" && !!document.querySelector("[data-wordfinch-fake='stream']");
const tidy = (s: string) => s.replace(/<[^>]*>/g, "").replace(/\s*\n\s*/g, " ").replace(/[ \t]+/g, " ").trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

/** The text of an element, line breaks as spaces (as in subtitle files). */
function textOf(el: Element | null): string {
  if (!el) return "";
  const parts: string[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) parts.push((n as Text).data);
    else if (n.nodeName === "BR") parts.push("\n");
    else n.childNodes.forEach(walk);
  };
  walk(el);
  return tidy(parts.join(""));
}

export class StreamSite implements VideoSite {
  readonly id: StreamId;
  readonly name: string;
  screenshot = true;
  /** Hides the site's own subtitles while Wordfinch's show (set once they're found). */
  css = "";
  private config: StreamConfig;
  private reload: (() => void) | null = null;
  private grow: ReturnType<typeof setInterval> | null = null;

  static here(): StreamSite | null {
    if (fake()) {
      const id = new URLSearchParams(location.search).get("site") ?? "viki";
      const c = CONFIGS.find((x) => x.id === id);
      return c ? new StreamSite(c) : null;
    }
    const c = CONFIGS.find((x) => x.hosts.test(location.hostname));
    return c ? new StreamSite(c) : null;
  }

  private constructor(config: StreamConfig) {
    this.config = config;
    this.id = config.id;
    this.name = config.name;
  }

  current(): string | null {
    return this.video() ? location.origin + location.pathname + location.search : null;
  }

  watch(on: { changed(): void; leaving(): void; reload(): void }, signal: AbortSignal): void {
    // single-page sites: the address changes without a page load, and the video may come late
    this.reload = () => on.reload();
    let last = this.current();
    const poll = setInterval(() => { const now = this.current(); if (now !== last) { last = now; on.changed(); } }, 500);
    signal.addEventListener("abort", () => { clearInterval(poll); if (this.grow) clearInterval(this.grow); });
  }

  /** The largest video on the page. */
  video(): HTMLVideoElement | null {
    let best: HTMLVideoElement | null = null, area = 0;
    for (const v of document.querySelectorAll("video")) {
      const r = v.getBoundingClientRect();
      if (r.width * r.height > area) { area = r.width * r.height; best = v; }
    }
    return best;
  }

  player(): HTMLElement | null {
    const v = this.video();
    if (!v) return null;
    for (const sel of this.config.players) {
      const p = v.closest<HTMLElement>(sel);
      if (p) return p;
    }
    return v.parentElement;
  }

  link(_t: number): string { return location.href; }

  async load(ctx: LoadContext): Promise<Loaded | null> {
    const fromTracks = await this.fromTracks(ctx);
    if (fromTracks || ctx.stale()) return fromTracks;
    return this.fromElement(ctx);
  }

  // ----- 1. the video's own subtitle tracks -----

  private async fromTracks({ wanted, stale, translation, languages, log }: LoadContext): Promise<Loaded | null> {
    const video = this.video();
    if (!video) return null;
    for (let i = 0; i < 10 && !video.textTracks.length && !stale(); i++) await sleep(200);   // tracks added as the player starts
    const tracks = Array.from(video.textTracks).filter((t) => t.kind === "subtitles" || t.kind === "captions");
    if (!tracks.length) return null;
    log(`subtitle tracks on the video: ${tracks.map((t) => t.language || t.label).join(", ")}`);
    let pick: { track: TextTrack; lang: string } | null = null;
    for (const id of languages) {
      const t = tracks.find((x) => belongs(x.language, id));
      if (t) { pick = { track: t, lang: id }; break; }
    }
    if (!pick) { log(`no track in an installed language (${languages.join(", ")})`); return null; }
    const other = translation && !belongs(pick.track.language, translation) ? tracks.find((t) => belongs(t.language, translation)) : undefined;
    for (const t of [pick.track, other]) if (t && t.mode === "disabled") t.mode = "hidden";   // load its cues, without the browser drawing them
    if (pick.track.mode === "showing") pick.track.mode = "hidden";   // Wordfinch draws the line
    const cues = async (t: TextTrack) => {
      for (let i = 0; i < 25 && !(t.cues?.length) && !stale(); i++) await sleep(200);
      return Array.from(t.cues ?? []) as VTTCue[];
    };
    const mine = await cues(pick.track);
    if (stale()) return null;
    const lines = (list: VTTCue[]): Line[] => list.map((c) => ({ start: c.startTime, end: c.endTime, text: tidy(c.text) })).filter((l) => l.text);
    const title = document.title;
    if (mine.length) {
      const second = other ? lines(await cues(other)) : [];
      log(`${mine.length} lines from the video's ${pick.track.language} track${other ? `, ${second.length} from its ${other.language} track` : ""}`);
      // a streamed track gets more cues as the video plays: load again with them (at most every 30 s)
      if (this.grow) clearInterval(this.grow);
      const track = pick.track, had = mine.length;
      let last = Date.now();
      this.grow = setInterval(() => {
        if (stale()) { clearInterval(this.grow!); return; }
        if ((track.cues?.length ?? 0) > had && Date.now() - last > 30_000) {
          last = Date.now();
          clearInterval(this.grow!);
          log("more subtitle lines arrived: loading them");
          this.reload?.();
        }
      }, 5000);
      return { lines: lines(mine), translation: second, lang: pick.lang, trackLang: pick.track.language, videoId: wanted, title };
    }
    // no cues to read (yet): the line that's active, as it changes
    log(`reading the ${pick.track.language} track's lines as they become active`);
    const track = pick.track;
    const live: LiveSource = {
      watch(onText, signal) {
        const now = () => tidy(Array.from(track.activeCues ?? [], (c) => (c as VTTCue).text).join("\n"));
        let shown = "";
        const check = () => { const t = now(); if (t !== shown) { shown = t; onText(t); } };
        track.addEventListener("cuechange", check);
        signal.addEventListener("abort", () => track.removeEventListener("cuechange", check));
        check();
      },
    };
    return { lines: [], translation: [], lang: pick.lang, trackLang: pick.track.language, videoId: wanted, title, live };
  }

  // ----- 2 and 3. the site's subtitle element -----

  /** Elements over the lower part of the video with short text: where subtitles are drawn. */
  private candidates(): HTMLElement[] {
    const video = this.video();
    if (!video) return [];
    const vr = video.getBoundingClientRect();
    const out: HTMLElement[] = [];
    const root = this.player()?.parentElement ?? document.body;
    const inArea = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.top >= vr.top + vr.height * 0.5 && r.bottom <= vr.bottom + 4 && r.right >= vr.left && r.left <= vr.right;
    };
    for (const el of root.querySelectorAll<HTMLElement>("div, span, p")) {
      if (el.closest("[data-wordfinch-ui], [data-wordfinch-subs], [data-wordfinch-float], [data-wordfinch-transcript]")) continue;
      if (!inArea(el)) continue;
      const t = textOf(el);
      if (!t || t.length > 120) continue;
      // the outermost element over the lower part of the video holding just this text
      const parent = el.parentElement;
      if (parent && parent !== root && inArea(parent) && textOf(parent) === t) continue;
      out.push(el);
    }
    return out;
  }

  /** A CSS selector that finds this element again after the site rebuilds it. */
  private static selectorFor(el: Element): string {
    const cls = Array.from(el.classList).find((c) => /^[A-Za-z_-][\w-]*$/.test(c));
    return cls ? `.${cls}` : el.id ? `#${CSS.escape(el.id)}` : el.tagName.toLowerCase();
  }

  private async fromElement({ wanted, stale, languages, log }: LoadContext): Promise<Loaded | null> {
    let selector: string | null = null;
    let lang: string | null = null;
    const changes = new Map<HTMLElement, { texts: Set<string> }>();
    let initial: Set<string> | null = null;   // what was over the video when Wordfinch started looking (not subtitles)
    let told = false;
    for (let i = 0; ; i++) {
      if (stale()) return null;
      // 2. a known place
      for (const sel of this.config.subtitles) {
        const el = document.querySelector(sel);
        const t = textOf(el);
        const l = t ? detectLanguage(t, languages) : null;
        if (el && l) { selector = sel; lang = l; log(`subtitles found at ${sel}`); break; }
      }
      if (selector) break;
      // 3. found: text in an installed language over the lower part of the video that changed,
      //    appeared after Wordfinch started looking, or sits like a subtitle (centred, a real line;
      //    short texts such as a "next episode" button don't count)
      const now = this.candidates();
      const video = this.video();
      const centred = (el: Element) => {
        if (!video) return false;
        const r = el.getBoundingClientRect(), v = video.getBoundingClientRect();
        return Math.abs((r.left + r.right) / 2 - (v.left + v.right) / 2) < v.width * 0.1;
      };
      if (!initial) initial = new Set(now.map(textOf));
      for (const el of now) {
        const t = textOf(el);
        const seen = changes.get(el) ?? { texts: new Set<string>() };
        seen.texts.add(t);
        changes.set(el, seen);
        const l = detectLanguage(t, languages);
        if (l && (seen.texts.size >= 2 || (i > 0 && !initial.has(t)) || (centred(el) && Array.from(t).length >= 5))) {
          selector = StreamSite.selectorFor(el);
          lang = l;
          log(`subtitles found: ${selector} (a line that appeared over the video)`);
          break;
        }
      }
      if (selector) break;
      if (i === 40 && !told) { log("no subtitles found yet: turn the site's subtitles on in a language you learn"); told = true; }
      await sleep(300);
    }
    const sel = selector!;
    this.css = `${sel} { visibility: hidden !important; }`;
    const trackLang = LANGUAGES.find((l) => l.id === lang)?.bcp47 ?? lang!;
    const live: LiveSource = {
      watch(onText, signal) {
        let shown = "";
        const check = () => {
          const t = textOf(document.querySelector(sel));
          if (t !== shown) { shown = t; onText(t); }
        };
        const mo = new MutationObserver(check);
        mo.observe(document.body, { childList: true, subtree: true, characterData: true });
        const poll = setInterval(check, 250);
        signal.addEventListener("abort", () => { mo.disconnect(); clearInterval(poll); });
        check();
      },
    };
    return { lines: [], translation: [], lang: lang!, trackLang, videoId: wanted, title: document.title, live };
  }
}
