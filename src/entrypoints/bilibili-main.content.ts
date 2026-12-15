// Runs in Bilibili's page world: keeps the subtitle tracks the player asks its API for (the player
// API needs a signature only the page makes), and fetches subtitle files the way the player does.
// Talks to Wordfinch's content script through src/video/page-channel.ts (tag "wordfinch-bili").
import { recordAudio } from "../video/capture";
import { servePage } from "../video/page-channel";

interface Seen { cid: number; bvid: string; tracks: unknown[] }

export default defineContentScript({
  matches: import.meta.env.MODE === "test" ? ["*://www.bilibili.com/*", "http://127.0.0.1/*"] : ["*://www.bilibili.com/*"],
  world: "MAIN",
  runAt: "document_start",
  main() {
    const isApi = (url: string) => /\/x\/player\/(wbi\/)?v2\b/.test(url);
    const seen: Seen[] = [];
    const keep = (body: string) => {
      try {
        const d = JSON.parse(body)?.data;
        if (!d || typeof d.cid !== "number") return;
        seen.push({ cid: d.cid, bvid: String(d.bvid ?? ""), tracks: Array.isArray(d.subtitle?.subtitles) ? d.subtitle.subtitles : [] });
        if (seen.length > 20) seen.shift();
      } catch { /* not the JSON we know */ }
    };
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
      if (isApi(String(url))) this.addEventListener("load", () => { if (typeof this.responseText === "string") keep(this.responseText); });
      return (open as (...a: unknown[]) => void).call(this, method, url, ...rest);
    } as typeof XMLHttpRequest.prototype.open;
    const originalFetch = window.fetch;
    window.fetch = async function (input: RequestInfo | URL, init?: RequestInit) {
      const res = await originalFetch.call(this, input, init);
      const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (isApi(u)) res.clone().text().then(keep, () => {});
      return res;
    };

    const state = () => (window as unknown as { __INITIAL_STATE__?: {
      bvid?: string; aid?: number; cid?: number; p?: number; videoData?: { title?: string; pages?: { cid?: number; page?: number }[] };
    } }).__INITIAL_STATE__;

    servePage("wordfinch-bili", {
      /** The part's subtitle tracks, once the player has asked for them ({ pending } until then). */
      async tracks(d) {
        const s = state();
        const p = Number(d.p) || 1;
        const cid = s?.videoData?.pages?.find((x) => x.page === p)?.cid ?? s?.cid;
        const hit = [...seen].reverse().find((x) => (cid ? x.cid === cid : x.bvid === d.bvid));
        if (hit) return { cid: hit.cid, title: s?.videoData?.title ?? "", tracks: hit.tracks };
        return { pending: true };
      },
      /** A subtitle file (on Bilibili's subtitle server, like the player fetches it). */
      async subtitle(d) {
        const url = new URL(String(d.url), location.href);
        const ok = url.hostname.endsWith(".hdslb.com") || (import.meta.env.MODE === "test" && url.host === location.host);
        if (!ok) throw new Error("not a subtitle URL");
        const res = await originalFetch(url.href);
        return { body: await res.text() };
      },
      /** The line's audio (Firefox doesn't let an extension's MediaRecorder record the page's video). */
      async record(d) {
        const video = document.querySelector<HTMLVideoElement>(".bpx-player-container video, #bilibili-player video");
        if (!video) throw new Error("no video");
        return { data: await recordAudio(video, Number(d.start), Number(d.end)) };
      },
    });
  },
});
