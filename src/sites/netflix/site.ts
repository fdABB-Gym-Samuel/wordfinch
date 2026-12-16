// Netflix: text tracks from the playback manifest, via the page-world script
// (src/entrypoints/netflix-main.content.ts); when the player's manifest can't be seen, the lines
// Netflix draws into .player-timedtext, read as they show (live). Its video is DRM-protected: cards get text only.
import { PageChannel } from "../../video/page-channel";
import { parseSubtitles } from "../../video/subfile";
import { detectLanguage, LANGUAGES } from "../../packs/detect";
import type { LiveSource, LoadContext, Loaded, VideoSite } from "../../video/site";
import { parseTtml } from "../../video/ttml";
import { netflixTracks, pickNetflix, type NetflixTrack } from "./tracks";

const fake = () => import.meta.env.MODE === "test" && !!document.querySelector("[data-wordfinch-fake='netflix']");
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** The line in Netflix's subtitle element: its text, line breaks as spaces (as in subtitle files). */
export function timedText(root: Element | null): string {
  if (!root) return "";
  const parts: string[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) parts.push((n as Text).data);
    else if (n.nodeName === "BR") parts.push("\n");
    else {
      const block = n instanceof Element && n.classList.contains("player-timedtext-text-container");
      if (block) parts.push("\n");
      n.childNodes.forEach(walk);
      if (block) parts.push("\n");
    }
  };
  walk(root);
  return parts.join("").replace(/\s*\n\s*/g, " ").replace(/[ \t]+/g, " ").trim();
}

export class NetflixSite implements VideoSite {
  id = "netflix" as const;
  name = "Netflix";
  css = ".player-timedtext { display: none !important; }";
  screenshot = false;   // DRM: frames and sound can't be captured
  private page = new PageChannel("wordfinch-nflx");
  private reload: (() => void) | null = null;

  static here(): boolean {
    return location.hostname === "www.netflix.com" || fake();
  }

  current(): string | null {
    return /^\/watch\/(\d+)/.exec(location.pathname)?.[1] ?? (fake() ? new URLSearchParams(location.search).get("watch") : null);
  }

  watch(on: { changed(): void; leaving(): void; reload(): void }, signal: AbortSignal): void {
    this.reload = () => on.reload();
    // the next episode comes without a page load
    let last = this.current();
    const poll = setInterval(() => { const now = this.current(); if (now !== last) { last = now; on.changed(); } }, 400);
    signal.addEventListener("abort", () => clearInterval(poll));
  }

  player() {
    return document.querySelector<HTMLElement>(".watch-video--player-view") ?? document.querySelector<HTMLElement>("[data-uia='player']")
      ?? document.querySelector<HTMLElement>(".watch-video");
  }
  video() { return this.player()?.querySelector("video") ?? null; }
  seek(t: number) { void this.page.ask("seek", { t }).catch((e) => console.warn(`wordfinch (Netflix): couldn't seek: ${e}`)); }
  link(t: number) { return `https://www.netflix.com/watch/${this.current() ?? ""}?t=${Math.floor(t)}`; }
  destroy() { this.page.destroy(); }

  private async file(track: NetflixTrack) {
    const body = str((await this.page.ask("subtitle", { url: track.url }, 15_000)).body);
    return track.format === "webvtt" ? parseSubtitles(body) : parseTtml(body);
  }

  /** The track list for a video, or why there's none yet ({pending} / {error}). */
  private tracksFor(wanted: string): Promise<Record<string, unknown>> {
    return this.page.ask("tracks", { movieId: wanted }).catch((e) => ({ error: String(e) }));
  }
  private static found(d: Record<string, unknown> | null): boolean { return !!d && !d.pending && !d.error; }

  async load(ctx: LoadContext): Promise<Loaded | null> {
    const { wanted, stale, languages, log } = ctx;
    let info: Record<string, unknown> | null = null;
    let last: Record<string, unknown> | null = null;
    for (let i = 0; i < 75 && !stale(); i++) {   // the player loads its manifest as playback starts
      const d = await this.tracksFor(wanted);
      if (NetflixSite.found(d)) { info = d; break; }
      last = d;
      if (i >= 15 && !Number(d?.seen)) break;   // 3 s and no manifest at all: Netflix doesn't show it to pages
      await new Promise((r) => setTimeout(r, 200));
    }
    if (stale()) return null;
    if (!info) {
      // for a bug report: did the page script run, did it see any manifest at all?
      log(last?.error ? `the page script didn't answer (${last.error})`
        : `no subtitle list from the player for ${wanted} (manifests seen: ${Number(last?.seen ?? 0)}${
          Array.isArray(last?.ids) && last.ids.length ? `, for ${last.ids.join(", ")}` : ""}${
          last?.stateChecked ? "; none in the player's state yet" : ""}); reading the lines Netflix shows instead, and looking again now and then`);
      return this.loadLive(ctx);
    }
    return this.fromTracks(info, ctx);
  }

  /** Both lines from the manifest's tracks. */
  private async fromTracks(info: Record<string, unknown>, { wanted, stale, translation: tl, languages, log }: LoadContext): Promise<Loaded | null> {
    if (!info.matched) log(`using the newest manifest (${str(info.movieId)}), not one for ${wanted}`);
    if (info.from) log(`subtitle list from the ${str(info.from)}`);
    const tracks = netflixTracks(info.tracks);
    log(`tracks: ${tracks.map((t) => `${t.language} (${t.kind}, ${t.format})`).join(", ") || "none"}`);
    const pick = pickNetflix(tracks, tl, languages);
    if (!pick) { log(`no text track in an installed language (${languages.join(", ")})`); return null; }
    const lines = await this.file(pick.track);
    if (stale()) return null;
    const translation = pick.translation ? await this.file(pick.translation).catch(() => []) : [];
    if (stale()) return null;
    log(`${lines.length} lines`);
    return { lines, translation, lang: pick.lang, trackLang: pick.track.language, videoId: wanted, title: str(info.title) };
  }

  private timed() { return document.querySelector(".player-timedtext"); }

  /** No track list: wait for Netflix to show a line in an installed language, then read lines as they show.
   *  Meanwhile, and while reading, look for the track list again (the player may only have it once
   *  playback started): when it comes, use it instead. */
  private async loadLive(ctx: LoadContext): Promise<Loaded | null> {
    const { wanted, stale, languages, log } = ctx;
    let told = false;
    for (let i = 0; ; i++) {
      if (stale()) return null;
      if (i % 5 === 4) {
        const d = await this.tracksFor(wanted);
        if (stale()) return null;
        if (NetflixSite.found(d)) { log("the subtitle list came after all"); return this.fromTracks(d, ctx); }
      }
      const text = timedText(this.timed());
      const lang = text ? detectLanguage(text, languages) : null;
      if (lang) {
        log(`Netflix's subtitles are in ${lang}`);
        const live: LiveSource = {
          watch: (onText, signal) => {
            let shown = "";
            const check = () => {
              const now = timedText(this.timed());
              if (now !== shown) { shown = now; onText(now); }
            };
            // Netflix rebuilds the subtitle element often; watch the player, and look now and then too
            const mo = new MutationObserver(check);
            mo.observe(this.player() ?? document.body, { childList: true, subtree: true, characterData: true });
            const poll = setInterval(check, 250);
            // the track list may still come: then load again, with it
            let asking = false;
            const upgrade = setInterval(async () => {
              if (asking) return;
              asking = true;
              const d = await this.tracksFor(wanted);
              asking = false;
              if (signal.aborted || !NetflixSite.found(d)) return;
              clearInterval(upgrade);
              log("the subtitle list came after all: loading Netflix's tracks");
              this.reload?.();
            }, 1500);
            signal.addEventListener("abort", () => { mo.disconnect(); clearInterval(poll); clearInterval(upgrade); });
            check();
          },
        };
        const trackLang = LANGUAGES.find((l) => l.id === lang)?.bcp47 ?? lang;
        return { lines: [], translation: [], lang, trackLang, videoId: wanted, title: document.title.replace(/\s*\|\s*Netflix$/, ""), live };
      }
      if (text && !told) { log("the subtitles Netflix shows aren't in an installed language (choose them in Netflix's subtitle menu)"); told = true; }
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}
