// What a video site (or the local-file player) gives the video controller. Everything site-specific
// lives behind this: where the player is, how subtitles are found, when the video changes.
import type { Line } from "./lines";
import type { RecordedLine } from "./capture";

export interface LoadContext {
  /** The video wanted (from site.current()). */
  wanted: string;
  /** True once another load or a navigation took over: stop, change nothing. */
  stale(): boolean;
  /** Language of the second line ("" for none). */
  translation: string;
  /** Languages Wordfinch reads here (installed dictionaries), in order of preference. */
  languages: string[];
  log(msg: string): void;
}

export interface Loaded {
  lines: Line[];
  /** The second line, if the site had one; empty to translate in the browser (if allowed). */
  translation: Line[];
  /** Wordfinch's language for the lines (a pack id). */
  lang: string;
  /** The track's own language code (for the translation engine). */
  trackLang: string;
  videoId: string;
  title: string;
  /** Lines the site only shows as they come (no list up front): lines starts empty and grows. */
  live?: LiveSource;
}

/** A site's subtitles read off the page as it draws them. */
export interface LiveSource {
  /** Calls onText with the line shown now ("" for none) whenever it changes, until signal aborts. */
  watch(onText: (text: string) => void, signal: AbortSignal): void;
}

export interface VideoSite {
  /** Matches a key of settings.video.sites; "local" has no switch. */
  id: "youtube" | "bilibili" | "netflix" | "crunchyroll" | "iqiyi" | "wetv" | "youku" | "viki" | "local";
  /** For the console and messages. */
  name: string;
  /** CSS added while Wordfinch's subtitles show (to hide the site's own). */
  css: string;
  /** Card media: a screenshot of the frame / the line's audio (absent: none, e.g. DRM). */
  screenshot: boolean;
  /** Record the line (by playing it): its audio, and with clip a short video clip too. */
  record?(start: number, end: number, clip?: boolean): Promise<RecordedLine>;
  /** The video in the URL ("" when it can't tell which), or null when not on a video page. */
  current(): string | null;
  /** Calls changed() when the video may have changed, leaving() when the page is about to change it,
   *  reload() when better subtitles became available for the same video (load again). */
  watch(on: { changed(): void; leaving(): void; reload(): void }, signal: AbortSignal): void;
  player(): HTMLElement | null;
  video(): HTMLVideoElement | null;
  load(ctx: LoadContext): Promise<Loaded | null>;
  /** Where the transcript goes (it may appear late: asked again for a while). Absent: floats in the page. */
  transcriptHost?(): HTMLElement | null;
  /** The page's own dark theme, when it says so (else Wordfinch looks at the background). */
  dark?(): boolean;
  /** An ad plays in the same video element. */
  adShowing?(player: HTMLElement): boolean;
  /** Go to t seconds (default: the video element's currentTime). */
  seek?(t: number): void;
  /** A link to the moment t (seconds) in this video. */
  link(t: number): string;
  destroy?(): void;
}
