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
    const manifests = new Map<string, { tracks: unknown; url: string | null }>();
    // the video in the address when a manifest came (the manifest's own id may be another: the URL can name the show)
    const videoInUrl = () => /^\/watch\/(\d+)/.exec(location.pathname)?.[1]
      ?? (import.meta.env.MODE === "test" ? new URLSearchParams(location.search).get("watch") : null);
    const seen = { manifests: 0 };
    const consider = (value: unknown) => {
      try {
        const v = value as { result?: unknown } | null;
        const r = (v && typeof v === "object" && "result" in v ? v.result : v) as { movieId?: unknown; timedtexttracks?: unknown } | undefined;
        if (r && Array.isArray(r.timedtexttracks)) {
          seen.manifests++;
          const id = String(r.movieId ?? "");
          manifests.delete(id);   // newest last
          manifests.set(id, { tracks: r.timedtexttracks, url: videoInUrl() });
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

    // Netflix's player may parse its manifest where the hooks above can't see it; it keeps the result in
    // its state, deep inside (e.g. ….playback.segmentWithBoundObservables.manifest.manifestResult). The
    // names are Netflix's internals, so search for an object with a timedtexttracks list instead.
    const inPlayerState = (): { movieId: string; tracks: unknown }[] => {
      const app = (window as unknown as { netflix?: { appContext?: { state?: { playerApp?: { getState?(): unknown } } } } })
        .netflix?.appContext?.state?.playerApp;
      let root: unknown;
      try { root = (app?.getState?.() as { videoPlayer?: unknown } | undefined)?.videoPlayer; } catch { return []; }
      const out: { movieId: string; tracks: unknown }[] = [];
      const seenObjs = new WeakSet<object>();
      const queue: [unknown, number][] = [[root, 0]];
      for (let visited = 0; queue.length && visited < 20_000 && out.length < 5; visited++) {
        const [obj, depth] = queue.shift()!;
        if (!obj || typeof obj !== "object" || seenObjs.has(obj)) continue;
        seenObjs.add(obj);
        let keys: string[];
        try { keys = Object.keys(obj); } catch { continue; }
        const o = obj as Record<string, unknown>;
        try {
          if (Array.isArray(o.timedtexttracks)) { out.push({ movieId: String(o.movieId ?? ""), tracks: o.timedtexttracks }); continue; }
        } catch { /* a getter that throws */ }
        if (depth >= 16 || Array.isArray(obj) && keys.length > 500) continue;
        for (const k of keys) {
          let v: unknown;
          try { v = o[k]; } catch { continue; }
          if (v && typeof v === "object" && !(v instanceof Node) && !ArrayBuffer.isView(v) && !(v instanceof ArrayBuffer)) queue.push([v, depth + 1]);
        }
      }
      return out;
    };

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
        // that came while the address showed this video
        const want = String(d.movieId);
        const exact = manifests.get(want);
        const here = [...manifests.entries()].reverse().find(([, m]) => m.url === want);
        const title = document.title.replace(/\s*\|\s*Netflix$/, "");
        if (exact) return { tracks: exact.tracks, title, matched: true, movieId: want };
        if (here) return { tracks: here[1].tracks, title, matched: false, movieId: here[0] };
        // the player's own state: this video's manifest (one without an id only when it's the only one)
        const inState = inPlayerState();
        const mine = inState.find((m) => m.movieId === want) ?? (inState.length === 1 && !inState[0].movieId ? inState[0] : undefined);
        if (mine) return { tracks: mine.tracks, title, matched: true, movieId: want, from: "player state" };
        if (inState.length) return { pending: true, seen: inState.length, ids: inState.map((m) => m.movieId), from: "player state" };
        return { pending: true, seen: seen.manifests, ids: [...manifests.keys()], stateChecked: true };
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
