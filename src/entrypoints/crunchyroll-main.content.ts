// Runs in Crunchyroll's page world: passes on the play data the player loads for an episode (its
// subtitle and caption tracks) to Wordfinch's content script (window.postMessage, "wordfinch-cr-main").
export default defineContentScript({
  matches: import.meta.env.MODE === "test" ? ["*://www.crunchyroll.com/*", "http://127.0.0.1/*"] : ["*://www.crunchyroll.com/*"],
  world: "MAIN",
  runAt: "document_start",
  main() {
    // e.g. https://cr-play-service.prd.crunchyrollsvc.com/v1/GY2P1Q98Y/web/firefox/play
    const PLAY = /\/v1\/([A-Z0-9]+)\/[^/]+\/[^/]+\/play\b/;
    // the last one is kept: Wordfinch's content script may start after the player loaded it, and asks again
    let last: { id: string; data: unknown } | null = null;
    const announce = () => { if (last) window.postMessage({ source: "wordfinch-cr-main", type: "play", ...last }, location.origin); };
    const seen = (url: string, body: string) => {
      const id = PLAY.exec(url)?.[1];
      if (!id) return;
      try {
        const data = JSON.parse(body);
        last = { id, data: { subtitles: data?.subtitles, captions: data?.captions } };
        announce();
      } catch { /* not JSON */ }
    };
    addEventListener("message", (e) => { if (e.source === window && e.data?.source === "wordfinch-cr" && e.data.type === "replay") announce(); });
    const open = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
      const u = String(url);
      if (PLAY.test(u)) this.addEventListener("load", () => { if (typeof this.responseText === "string") seen(u, this.responseText); });
      return (open as (...a: unknown[]) => void).call(this, method, url, ...rest);
    } as typeof XMLHttpRequest.prototype.open;
    const originalFetch = window.fetch;
    window.fetch = async function (input: RequestInfo | URL, init?: RequestInit) {
      const res = await originalFetch.call(this, input, init);
      const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (PLAY.test(u)) res.clone().text().then((b) => seen(u, b), () => {});
      return res;
    };
  },
});
