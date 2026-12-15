// Talking between a content script and a site's page-world script (window.postMessage, tagged).
// What comes back from the page is untrusted: the content side checks shapes and uses it as data.

/** Content-script side: ask the page-world script something, wait for its answer. */
export class PageChannel {
  private nextId = 1;
  private waiting = new Map<number, (data: Record<string, unknown>) => void>();
  private abort = new AbortController();

  constructor(private tag: string) {
    addEventListener("message", (e) => {
      if (e.source !== window || e.data?.source !== `${tag}-main` || typeof e.data.id !== "number") return;
      const w = this.waiting.get(e.data.id);
      if (w) { this.waiting.delete(e.data.id); w(e.data as Record<string, unknown>); }
    }, { signal: this.abort.signal });
  }

  ask(type: string, extra: Record<string, unknown> = {}, timeoutMs = 5000): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waiting.delete(id); reject(new Error(`the page didn't answer ${type}`)); }, timeoutMs);
      this.waiting.set(id, (d) => {
        clearTimeout(t);
        if (typeof d.error === "string") reject(new Error(d.error)); else resolve(d);
      });
      window.postMessage({ source: this.tag, type, id, ...extra }, location.origin);
    });
  }

  destroy(): void {
    this.abort.abort();
    this.waiting.clear();
  }
}

/** Page-world side: answer the content script's requests. A handler's error goes back as { error }. */
export function servePage(tag: string, handlers: Record<string, (data: Record<string, unknown>) => Promise<Record<string, unknown>>>): void {
  addEventListener("message", async (e) => {
    if (e.source !== window || e.data?.source !== tag) return;
    const { type, id } = e.data as { type: string; id: number };
    const h = handlers[type];
    if (!h) return;
    let answer: Record<string, unknown>;
    try { answer = await h(e.data); } catch (err) { answer = { error: String(err instanceof Error ? err.message : err) }; }
    window.postMessage({ source: `${tag}-main`, id, ...answer }, location.origin);
  });
}
