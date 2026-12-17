// Bilibili: the subtitle tracks the player got from its API, via the page-world script
// (src/entrypoints/bilibili-main.content.ts).
import type { Line } from "../../video/lines";
import type { RecordedLine } from "../../video/capture";
import { PageChannel } from "../../video/page-channel";
import type { LoadContext, Loaded, VideoSite } from "../../video/site";
import { parseBcc, pickBili, type BiliTrack } from "./tracks";

const fake = () => import.meta.env.MODE === "test" && !!document.querySelector("[data-wordfinch-fake='bilibili']");
const str = (v: unknown) => (typeof v === "string" ? v : "");

export class BilibiliSite implements VideoSite {
  id = "bilibili" as const;
  name = "Bilibili";
  css = ".bpx-player-subtitle-wrap { display: none !important; }";
  screenshot = true;
  private page = new PageChannel("wordfinch-bili");

  static here(): boolean {
    return location.hostname === "www.bilibili.com" || fake();
  }

  private ids(): { bvid: string; p: number } | null {
    const q = new URLSearchParams(location.search);
    const bvid = /\/video\/(BV[0-9A-Za-z]+|av\d+)/.exec(location.pathname)?.[1] ?? (fake() ? q.get("bv") ?? "" : null);
    return bvid === null ? null : { bvid, p: Number(q.get("p")) || 1 };
  }

  current(): string | null {
    const id = this.ids();
    return id && `${id.bvid}:${id.p}`;
  }

  watch(on: { changed(): void; leaving(): void }, signal: AbortSignal): void {
    // parts and related videos change the URL without loading a page
    let last = this.current();
    const poll = setInterval(() => { const now = this.current(); if (now !== last) { last = now; on.changed(); } }, 400);
    signal.addEventListener("abort", () => clearInterval(poll));
    addEventListener("popstate", () => on.changed(), { signal });
  }

  player() { return document.querySelector<HTMLElement>(".bpx-player-container"); }
  video() { return this.player()?.querySelector("video") ?? null; }
  transcriptHost() { return document.querySelector<HTMLElement>(".right-container-inner") ?? document.querySelector<HTMLElement>(".right-container"); }
  async record(start: number, end: number, clip = false): Promise<RecordedLine> {
    const d = await this.page.ask("record", { start, end, clip }, (end - start) * 1000 + 20_000);
    return { audio: str(d.data), ...(typeof d.clip === "string" && d.clip ? { clip: d.clip } : {}) };
  }
  link(t: number) {
    const url = new URL(location.href);
    url.searchParams.set("t", String(Math.floor(t)));
    return url.href;
  }
  destroy() { this.page.destroy(); }

  private async file(track: BiliTrack): Promise<Line[]> {
    return parseBcc(str((await this.page.ask("subtitle", { url: track.subtitle_url }, 15_000)).body));
  }

  async load({ stale, translation: tl, languages, log }: LoadContext): Promise<Loaded | null> {
    const id = this.ids();
    if (!id) return null;
    // the player asks its API for the part's subtitles shortly after (re)loading: wait for that
    let info: Record<string, unknown> | null = null;
    for (let i = 0; i < 50 && !stale(); i++) {
      const d = await this.page.ask("tracks", id).catch(() => null);
      if (d && !d.pending) { info = d; break; }
      await new Promise((r) => setTimeout(r, 200));
    }
    if (stale()) return null;
    if (!info) { log("the player's subtitle list didn't come"); return null; }
    const tracks = (Array.isArray(info.tracks) ? info.tracks : []).map((t: Record<string, unknown>) => ({
      lan: str(t?.lan), lan_doc: str(t?.lan_doc), subtitle_url: str(t?.subtitle_url),
    })).filter((t) => t.lan && t.subtitle_url);
    log(`tracks: ${tracks.map((t) => t.lan).join(", ") || "none"}`);
    const pick = pickBili(tracks, tl, languages);
    if (!pick) return null;
    log(`using ${pick.track.lan}${pick.translation ? `, translation ${pick.translation.lan}` : ""}`);
    const lines = await this.file(pick.track);
    if (stale()) return null;
    const translation = pick.translation ? await this.file(pick.translation).catch(() => []) : [];
    if (stale()) return null;
    log(`${lines.length} lines`);
    const title = str(info.title) || document.title.replace(/_哔哩哔哩_bilibili$/, "");
    return { lines, translation, lang: pick.lang, trackLang: pick.trackLang, videoId: `${id.bvid}-p${id.p}`, title };
  }
}
