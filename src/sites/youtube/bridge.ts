// The content-script side of the YouTube page-world script (src/entrypoints/youtube-main.content.ts).
// Everything that comes back is untrusted: checked for shape, used only as data.
import type { RecordedLine } from "../../video/capture";

export interface Track { languageCode: string; kind: string; baseUrl: string; name: string }
export interface VideoInfo { videoId: string | null; title: string; tracks: Track[] }

const OUT = "wordfinch-yt";
const IN = "wordfinch-yt-main";
const str = (v: unknown) => (typeof v === "string" ? v : "");

export class YouTubeBridge {
  private nextId = 1;
  private waiting = new Map<number, (data: Record<string, unknown>) => void>();
  private subtitleListeners = new Set<(url: string, body: string) => void>();
  private abort = new AbortController();

  constructor() {
    addEventListener("message", (e) => {
      if (e.source !== window || e.data?.source !== IN) return;
      const d = e.data as Record<string, unknown>;
      if (d.type === "timedtext") {
        for (const l of this.subtitleListeners) l(str(d.url), str(d.body));
        return;
      }
      const w = typeof d.id === "number" ? this.waiting.get(d.id) : undefined;
      if (w) { this.waiting.delete(d.id as number); w(d); }
    }, { signal: this.abort.signal });
  }

  destroy(): void {
    this.abort.abort();
    this.waiting.clear();
    this.subtitleListeners.clear();
  }

  private ask(type: string, extra: Record<string, unknown> = {}, timeoutMs = 5000): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waiting.delete(id); reject(new Error(`YouTube page didn't answer ${type}`)); }, timeoutMs);
      this.waiting.set(id, (d) => { clearTimeout(t); resolve(d); });
      window.postMessage({ source: OUT, type, id, ...extra }, location.origin);
    });
  }

  async video(): Promise<VideoInfo> {
    const d = await this.ask("tracks");
    const tracks = Array.isArray(d.tracks) ? (d.tracks as Record<string, unknown>[]).map((t) => ({
      languageCode: str(t?.languageCode), kind: str(t?.kind), baseUrl: str(t?.baseUrl), name: str(t?.name),
    })).filter((t) => t.languageCode) : [];
    return { videoId: typeof d.videoId === "string" ? d.videoId : null, title: str(d.title), tracks };
  }

  /** Ask the player for a track (translated to tlang if given) and wait for the subtitle file it
   *  downloads; returns that download's URL and body. */
  async enable(languageCode: string, videoId: string | null, tlang?: string, timeoutMs = 10_000): Promise<{ url: string; body: string }> {
    return new Promise((resolve, reject) => {
      const done = (fn: () => void) => { clearTimeout(t); this.subtitleListeners.delete(listener); fn(); };
      const listener = (url: string, body: string) => {
        try {
          const p = new URL(url).searchParams;
          if (p.get("lang") === languageCode && (p.get("tlang") ?? null) === (tlang ?? null)
              && (!videoId || !p.get("v") || p.get("v") === videoId)) done(() => resolve({ url, body }));
        } catch { /* not a URL */ }
      };
      const t = setTimeout(() => done(() => reject(new Error("the player didn't load the subtitles"))), timeoutMs);
      this.subtitleListeners.add(listener);
      this.ask("enable", { languageCode, videoId, tlang: tlang ?? null }).catch((e) => done(() => reject(e)));
    });
  }

  /** Put YouTube's own caption choice back as it was before enable(). */
  async restore(): Promise<void> {
    await this.ask("restore").catch(() => {});
  }

  /** Record the line from start to end (seconds) in the page: its audio, and with clip a video clip; base64. */
  async record(start: number, end: number, clip = false): Promise<RecordedLine> {
    const d = await this.ask("record", { start, end, clip }, (end - start) * 1000 + 20_000);
    if (d.error) throw new Error(str(d.error));
    return { audio: str(d.data), ...(typeof d.clip === "string" && d.clip ? { clip: d.clip } : {}) };
  }

  /** Fetch a subtitle URL from the page (with the player's token in it). */
  async fetch(url: string): Promise<string> {
    const d = await this.ask("fetch", { url }, 15_000);
    if (d.error) throw new Error(str(d.error));
    return str(d.body);
  }
}

/** A subtitle URL like `template` (keeping the player's token and client parameters), for json3, with extra params. */
export function subtitleUrl(template: string, base: string | null, extra: Record<string, string> = {}): string {
  const t = new URL(template);
  const u = base ? new URL(base, t.origin) : new URL(t.href);
  for (const [k, v] of t.searchParams) if (!u.searchParams.has(k) && !["lang", "tlang", "kind", "name", "fmt"].includes(k)) u.searchParams.set(k, v);
  u.searchParams.set("fmt", "json3");
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
  return u.href;
}
