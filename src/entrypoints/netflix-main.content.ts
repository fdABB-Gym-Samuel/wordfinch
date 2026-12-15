// Runs in Netflix's page world. Netflix's subtitle track list only exists in the playback manifest
// its player parses, so this keeps the manifests it sees (JSON.parse), asks for WebVTT copies of
// the text tracks (JSON.stringify of the manifest request), downloads a track like the player does,
// and seeks through Netflix's player (setting the video's time directly crashes it).
// Talks to Wordfinch's content script through src/video/page-channel.ts (tag "wordfinch-nflx").
import { servePage } from "../video/page-channel";

export default defineContentScript({
  matches: import.meta.env.MODE === "test" ? ["*://www.netflix.com/*", "http://127.0.0.1/*"] : ["*://www.netflix.com/*"],
  world: "MAIN",
  runAt: "document_start",
  main() {
    const manifests = new Map<string, unknown>();   // movie id → its timedtexttracks
    const parse = JSON.parse;
    JSON.parse = function (text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown) {
      const value = parse.call(JSON, text, reviver);
      try {
        const r = (value?.result ?? value) as { movieId?: unknown; timedtexttracks?: unknown } | undefined;
        if (r && Array.isArray(r.timedtexttracks) && r.movieId !== undefined) {
          manifests.set(String(r.movieId), r.timedtexttracks);
          if (manifests.size > 10) manifests.delete(manifests.keys().next().value!);
        }
      } catch { /* not a manifest */ }
      return value;
    } as typeof JSON.parse;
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
        const t = manifests.get(String(d.movieId));
        return t ? { tracks: t, title: document.title.replace(/\s*\|\s*Netflix$/, "") } : { pending: true };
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
