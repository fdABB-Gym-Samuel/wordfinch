// Video files from the user's disk, played in Wordfinch's player page (src/entrypoints/player).
// Subtitles come from a subtitle file next to it; a second file is the translation line.
import { detectLanguage } from "../../packs/detect";
import { recordLine } from "../../video/capture";
import { parseSubtitles } from "../../video/subfile";
import type { LoadContext, Loaded, VideoSite } from "../../video/site";

export interface LocalFiles { video: File | null; subtitles: File | null; translation: File | null }

export class LocalSite implements VideoSite {
  id = "local" as const;
  name = "video file";
  css = "";
  screenshot = true;
  private files: LocalFiles = { video: null, subtitles: null, translation: null };
  private changed: () => void = () => {};

  /** say: tells the person what happened (no subtitles, unknown language, …). */
  constructor(private stage: HTMLElement, private side: HTMLElement, private say: (text: string) => void) {}

  /** New files picked: load again. */
  setFiles(files: Partial<LocalFiles>): void {
    this.files = { ...this.files, ...files };
    this.changed();
  }

  current(): string | null {
    const { video, subtitles, translation } = this.files;
    return video && subtitles ? [video, subtitles, translation].map((f) => f && `${f.name}:${f.size}:${f.lastModified}`).join("|") : null;
  }

  watch(on: { changed(): void; leaving(): void }): void { this.changed = on.changed; }
  player() { return this.stage; }
  video() { return this.stage.querySelector("video"); }
  transcriptHost() { return this.side; }
  record(start: number, end: number, clip = false) {
    const v = this.video();
    return v ? recordLine(v, start, end, clip) : Promise.reject(new Error("no video"));
  }
  link() { return ""; }   // a file on this computer: no link

  async load({ stale, log }: LoadContext): Promise<Loaded | null> {
    const { video, subtitles, translation } = this.files;
    if (!video || !subtitles) return null;
    const lines = parseSubtitles(await subtitles.text());
    if (stale()) return null;
    if (!lines.length) { this.say(`${subtitles.name} has no subtitles Wordfinch can read (SRT, WebVTT or ASS).`); return null; }
    const lang = detectLanguage(lines.map((l) => l.text).join("\n").slice(0, 20_000));
    if (!lang) { this.say(`The subtitles in ${subtitles.name} aren't in a language Wordfinch has.`); return null; }
    const tr = translation ? parseSubtitles(await translation.text()) : [];
    if (stale()) return null;
    log(`${lines.length} lines${translation ? `, ${tr.length} translated` : ""}`);
    this.say("");
    return { lines, translation: tr, lang, trackLang: lang, videoId: video.name, title: video.name };
  }
}
