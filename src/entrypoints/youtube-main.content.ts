// Runs in YouTube's own page world (not the extension's), because only YouTube's player can
// download subtitles now: the subtitle URLs need a proof-of-origin token the player makes.
// This script asks the player for a track, passes on what the player downloads, and lists the
// tracks. It talks to wordfinch's content script with window.postMessage (tagged "wordfinch-yt").
//
// Kept tiny on purpose: everything it hands over is treated as untrusted data on the other side.
import { recordLine } from "../video/capture";

const IN = "wordfinch-yt";
const OUT = "wordfinch-yt-main";

export default defineContentScript({
  matches: import.meta.env.MODE === "test"
    ? ["*://www.youtube.com/*", "*://m.youtube.com/*", "http://127.0.0.1/*"]
    : ["*://www.youtube.com/*", "*://m.youtube.com/*"],
  world: "MAIN",
  runAt: "document_start",
  main() {
    if (location.hostname === "127.0.0.1" && !document.documentElement) return;
    const post = (msg: Record<string, unknown>) => window.postMessage({ source: OUT, ...msg }, location.origin);
    const isSubs = (url: string) => url.includes("/api/timedtext");
    const captured: { url: string; body: string }[] = [];
    const seen = (url: string, body: string) => {
      captured.push({ url, body });
      if (captured.length > 20) captured.shift();
      post({ type: "timedtext", url, body });
    };

    // Pass on subtitle downloads the player makes (XHR and fetch).
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
      const u = String(url);
      if (isSubs(u)) this.addEventListener("load", () => { if (typeof this.responseText === "string") seen(new URL(u, location.href).href, this.responseText); });
      return (open as (...a: unknown[]) => void).call(this, method, url, ...rest);
    } as typeof XMLHttpRequest.prototype.open;
    const originalFetch = window.fetch;
    window.fetch = async function (input: RequestInfo | URL, init?: RequestInit) {
      const res = await originalFetch.call(this, input, init);
      const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (isSubs(u)) res.clone().text().then((body) => seen(new URL(u, location.href).href, body), () => {});
      return res;
    };

    const player = () => document.getElementById("movie_player") as (HTMLElement & {
      getPlayerResponse?(): unknown; loadModule?(m: string): void; unloadModule?(m: string): void;
      setOption?(m: string, o: string, v: unknown): void; getOption?(m: string, o: string): unknown;
    }) | null;

    // YouTube's own caption choice before wordfinch asked for a track (put back once wordfinch has the file)
    let before: { languageCode?: string } | null | undefined;

    window.addEventListener("message", async (e) => {
      if (e.source !== window || e.data?.source !== IN) return;
      const { type, id } = e.data;
      if (type === "tracks") {
        const pr = player()?.getPlayerResponse?.() as {
          videoDetails?: { videoId?: string; title?: string };
          captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: { languageCode?: string; kind?: string; baseUrl?: string; name?: { simpleText?: string } }[] } };
        } | undefined;
        const tracks = (pr?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []).map((t) => ({
          languageCode: t.languageCode ?? "", kind: t.kind ?? "", baseUrl: t.baseUrl ?? "", name: t.name?.simpleText ?? "",
        }));
        post({ type: "tracks", id, videoId: pr?.videoDetails?.videoId ?? null, title: pr?.videoDetails?.title ?? "", tracks });
      } else if (type === "enable") {
        // already downloaded for this video? hand it over again; otherwise ask the player for it
        const lang = String(e.data.languageCode);
        const v = e.data.videoId ? String(e.data.videoId) : null;
        const tl = e.data.tlang ? String(e.data.tlang) : null;
        const prior = captured.filter((c) => {
          const q = new URL(c.url).searchParams;
          return q.get("lang") === lang && (q.get("tlang") ?? null) === tl && (!v || q.get("v") === v);
        }).at(-1);
        if (prior) post({ type: "timedtext", url: prior.url, body: prior.body });
        else {
          const p = player();
          if (before === undefined) {   // only the user's own choice, not one wordfinch made a moment ago
            const track = p?.getOption?.("captions", "track") as { languageCode?: string } | undefined;
            before = track && track.languageCode ? { languageCode: track.languageCode } : null;
          }
          p?.loadModule?.("captions");
          // a translation too is asked of the player: YouTube refuses translation requests from anywhere else
          const languageName = tl ? (new Intl.DisplayNames(["en"], { type: "language" }).of(tl) ?? tl) : "";
          p?.setOption?.("captions", "track", tl ? { languageCode: lang, translationLanguage: { languageCode: tl, languageName } } : { languageCode: lang });
        }
        post({ type: "enabled", id });
      } else if (type === "restore") {
        // wordfinch has the subtitle file: YouTube's captions go back to how the user had them
        const p = player();
        if (before === null) p?.unloadModule?.("captions");
        else if (before) p?.setOption?.("captions", "track", before);
        before = undefined;
        post({ type: "restored", id });
      } else if (type === "record") {
        // the line's audio (and a clip), recorded here: Firefox doesn't let an extension's MediaRecorder record the page's video
        try {
          const video = document.querySelector<HTMLVideoElement>("#movie_player video");
          if (!video) throw new Error("no video");
          const r = await recordLine(video, Number(e.data.start), Number(e.data.end), e.data.clip === true);
          post({ type: "recorded", id, data: r.audio, clip: r.clip });
        } catch (err) {
          post({ type: "recorded", id, error: String(err) });
        }
      } else if (type === "fetch") {
        // a variant of a subtitle URL the player made (other format, translation): from the page, like the player
        try {
          const url = new URL(String(e.data.url), location.href);
          if (!isSubs(url.pathname) || url.origin !== location.origin) throw new Error("not a subtitle URL");
          const res = await originalFetch(url.href, { credentials: "include" });
          post({ type: "fetched", id, body: await res.text() });
        } catch (err) {
          post({ type: "fetched", id, error: String(err) });
        }
      }
    });
  },
});
