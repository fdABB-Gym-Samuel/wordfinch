// Runs in Netflix's page world. Netflix's subtitle track list only exists in the playback manifest
// its player reads, so this keeps the manifests it sees (JSON.parse, Response.json, XHR), asks for WebVTT copies of
// the text tracks (JSON.stringify of the manifest request), downloads a track like the player does,
// and seeks through Netflix's player (setting the video's time directly crashes it).
// Talks to Wordfinch's content script through src/video/page-channel.ts (tag "wordfinch-nflx").
import { servePage } from "../video/page-channel";

export default defineContentScript({
  matches: import.meta.env.MODE === "test" ? ["*://www.netflix.com/*", "http://127.0.0.1/*"] : ["*://www.netflix.com/*"],
  world: "MAIN",
  runAt: "document_start",
  main() {
    // movie id → its timedtexttracks and when it came. The player may read its manifest with
    // JSON.parse, Response.json() or an XHR with responseType "json": all three are watched.
    const manifests = new Map<string, { tracks: unknown; at: number }>();
    const seen = { manifests: 0 };
    const consider = (value: unknown) => {
      try {
        const v = value as { result?: unknown } | null;
        const r = (v && typeof v === "object" && "result" in v ? v.result : v) as { movieId?: unknown; timedtexttracks?: unknown } | undefined;
        if (r && Array.isArray(r.timedtexttracks)) {
          seen.manifests++;
          const id = String(r.movieId ?? "");
          manifests.delete(id);   // newest last
          manifests.set(id, { tracks: r.timedtexttracks, at: Date.now() });
          if (manifests.size > 10) manifests.delete(manifests.keys().next().value!);
        }
      } catch { /* not a manifest */ }
    };
    const parse = JSON.parse;
    JSON.parse = function (text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown) {
      const value = parse.call(JSON, text, reviver);
      consider(value);
      return value;
    } as typeof JSON.parse;
    const json = Response.prototype.json;
    Response.prototype.json = async function (this: Response) {
      const value = await json.call(this);
      consider(value);
      return value;
    };
    const response = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "response");
    if (response?.get) {
      const get = response.get;
      Object.defineProperty(XMLHttpRequest.prototype, "response", {
        ...response,
        get(this: XMLHttpRequest) {
          const value = get.call(this);
          if (this.responseType === "json" && this.readyState === 4) consider(value);
          return value;
        },
      });
    }
    const stringify = JSON.stringify;
    JSON.stringify = function (value: unknown, ...rest: unknown[]) {
      try {   // a manifest request: also ask for WebVTT text tracks (easy to read, and to download)
        const profiles = (value as { params?: { profiles?: unknown } })?.params?.profiles;
        if (Array.isArray(profiles) && profiles.some((p) => typeof p === "string" && /dfxp|imsc|simplesdh/.test(p))
            && !profiles.includes("webvtt-lssdh-ios8")) profiles.push("webvtt-lssdh-ios8");
      } catch { /* not a request */ }
      return (stringify as (...a: unknown[]) => string).call(JSON, value, ...rest);
    } as typeof JSON.stringify;

    const player = () => {
      const vp = (window as unknown as { netflix?: { appContext?: { state?: { playerApp?: { getAPI?(): { videoPlayer?: {
        getAllPlayerSessionIds?(): string[]; getVideoPlayerBySessionId?(id: string): { seek?(ms: number): void } | undefined;
      } } } } } } }).netflix?.appContext?.state?.playerApp?.getAPI?.().videoPlayer;
      const id = vp?.getAllPlayerSessionIds?.().find((s) => s.startsWith("watch")) ?? vp?.getAllPlayerSessionIds?.()[0];
      return id ? vp?.getVideoPlayerBySessionId?.(id) : undefined;
    };

    servePage("wordfinch-nflx", {
      async tracks(d) {
        // this video's manifest; else (the URL may name the show, not the episode) the newest one
        // that came after Wordfinch started looking for this video
        const exact = manifests.get(String(d.movieId));
        const newest = [...manifests.entries()].at(-1);
        const use = exact ?? (newest && newest[1].at >= Number(d.since) ? newest[1] : undefined);
        const title = document.title.replace(/\s*\|\s*Netflix$/, "");
        if (use) return { tracks: use.tracks, title, matched: !!exact, movieId: exact ? String(d.movieId) : newest![0] };
        return { pending: true, seen: seen.manifests, ids: [...manifests.keys()] };
      },
      async subtitle(d) {
        const url = new URL(String(d.url), location.href);
        const ok = /(^|\.)(nflxvideo|netflix)\.(net|com)$/.test(url.hostname) || (import.meta.env.MODE === "test" && url.host === location.host);
        if (!ok) throw new Error("not a subtitle URL");
        return { body: await (await fetch(url.href)).text() };
      },
      async seek(d) {
        const p = player();
        if (!p?.seek) throw new Error("no Netflix player");
        p.seek(Math.round(Number(d.t) * 1000));
        return {};
      },
    });
  },
});
