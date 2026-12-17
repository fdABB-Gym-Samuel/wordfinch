// Runs in Spotify's page world. The lyrics view doesn't say in the page which line is playing, and the
// audio element isn't in the page either (it's made with createElement and kept by the player), so this
// keeps both: the media elements the player makes (for where the song is and whether it plays) and the
// lyrics data it downloads (each line's start time). The player may ask for the lyrics in protobuf: then this
// asks the same service again for JSON, with the player's own request headers. It can also move the song a
// little earlier, so replaying a line doesn't cut its first word.
// Talks to Wordfinch's content script through src/video/page-channel.ts (tag "wordfinch-spfy").
import { servePage } from "../video/page-channel";

export interface LyricTiming { start: number; text: string }

export default defineContentScript({
  matches: import.meta.env.MODE === "test" ? ["*://open.spotify.com/*", "http://127.0.0.1/*"] : ["*://open.spotify.com/*"],
  world: "MAIN",
  runAt: "document_start",
  main() {
    const media = new Set<HTMLMediaElement>();
    let current: HTMLMediaElement | null = null;
    const keep = (el: HTMLMediaElement) => {
      if (media.has(el)) return;
      media.add(el);
      el.addEventListener("playing", () => { current = el; });
    };
    const create = Document.prototype.createElement;
    Document.prototype.createElement = function (this: Document, tag: string, opts?: ElementCreationOptions) {
      const el = create.call(this, tag, opts);
      if (el instanceof HTMLMediaElement) keep(el);
      return el;
    } as typeof Document.prototype.createElement;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      keep(this);
      current = this;
      return play.call(this);
    };
    const el = () => current ?? [...media].find((m) => !m.paused) ?? null;

    // the lyrics: { lyrics: { syncType, lines: [{ startTimeMs: "1234", words: "…" }] } }. The player also fetches
    // songs ahead (the next in the queue), so the last few are kept; the content script uses the one on screen.
    const KEEP = 8;
    let lyrics: { sets: LyricTiming[][]; n: number } = { sets: [], n: 0 };
    const consider = (v: unknown) => {
      try {
        const l = (v as { lyrics?: { lines?: unknown; syncType?: unknown } } | null)?.lyrics;
        if (!l || !Array.isArray(l.lines) || l.syncType === "UNSYNCED") return;
        const lines = (l.lines as { startTimeMs?: unknown; words?: unknown }[])
          .map((x) => ({ start: Number(x.startTimeMs) / 1000, text: String(x.words ?? "") }))
          .filter((x) => Number.isFinite(x.start));
        if (!lines.length) return;
        const same = (a: LyricTiming[]) => a.length === lines.length && a.every((x, i) => x.start === lines[i].start && x.text === lines[i].text);
        lyrics = { sets: [...lyrics.sets.filter((s) => !same(s)), lines].slice(-KEEP), n: lyrics.n + 1 };
      } catch { /* not lyrics */ }
    };
    const parse = JSON.parse;
    JSON.parse = function (text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown) {
      const value = parse.call(JSON, text, reviver);
      if (typeof text === "string" && text.includes("startTimeMs")) consider(value);
      return value;
    } as typeof JSON.parse;
    const json = Response.prototype.json;
    Response.prototype.json = async function (this: Response) {
      const value = await json.call(this);
      consider(value);
      return value;
    };

    // the player's lyrics request (color-lyrics/v2/track/<id>…): read its answer; not JSON, ask for JSON
    const seen = { requests: 0, error: "" };
    const LYRICS = /\/color-lyrics\/v2\/track\//;
    const fetch0 = window.fetch;
    const readLyrics = async (res: Response, url: string, input: RequestInfo | URL, init?: RequestInit) => {
      const before = lyrics.n;
      try { consider(await json.call(res)); } catch { /* protobuf */ }
      if (lyrics.n !== before) return;
      try {
        const u = new URL(url, location.href);
        u.searchParams.set("format", "json");
        const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
        headers.set("accept", "application/json");
        const again = await fetch0.call(window, u.toString(), { headers, credentials: init?.credentials ?? "same-origin" });
        if (!again.ok) { seen.error = `asked for JSON: HTTP ${again.status}`; return; }
        consider(await json.call(again));
        if (lyrics.n === before) seen.error = "the answer had no synced lines";
      } catch (e) {
        seen.error = String(e instanceof Error ? e.message : e);
      }
    };
    window.fetch = async function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
      const res = await fetch0.call(this ?? window, input, init);
      try {
        const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
        if (LYRICS.test(url) && res.ok) { seen.requests++; void readLyrics(res.clone(), url, input, init); }
      } catch { /* not ours to break */ }
      return res;
    } as typeof window.fetch;

    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    servePage("wordfinch-spfy", {
      state: async () => {
        const m = el();
        return { media: !!m, paused: m ? m.paused : null, time: m ? m.currentTime : null, lyricsN: lyrics.n,
          requests: seen.requests, lyricsError: seen.error };   // not "error": that means the request failed
      },
      lyrics: async () => ({ sets: lyrics.sets, n: lyrics.n }),
      /** After the player has jumped to a line (near `near`), put the song at `to`. */
      nudge: async (d) => {
        const near = Number(d.near), to = Number(d.to);
        const m = el();
        if (!m || !Number.isFinite(near) || !Number.isFinite(to)) return { done: false };
        for (let i = 0; i < 30 && (m.seeking || Math.abs(m.currentTime - near) > 1); i++) await wait(50);
        const before = m.currentTime;
        if (Math.abs(before - near) > 1) return { done: false, before };
        m.currentTime = Math.max(0, to);
        return { done: true, before, after: m.currentTime };
      },
    });
  },
});
