// Runs the translation worker and talks to it. Lives in Firefox's background page, or in Chromium's
// offscreen document (Chromium's background service worker can't start workers).
import type { WorkerMessage, WorkerRequest } from "../entrypoints/translator-worker";
import { ATTACHMENTS, RECORDS } from "./models";

export interface Sources { records: string; attachments: string }

export class WorkerHost {
  private worker: Worker | null = null;
  private nextId = 1;
  private waiting = new Map<number, { ok(r: string[]): void; no(e: Error): void; progress(l: number, t: number): void }>();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(browser.runtime.getURL("/translator-worker.js"));
    w.addEventListener("message", (e: MessageEvent<WorkerMessage>) => {
      const m = e.data;
      const p = this.waiting.get(m.id);
      if (!p) return;
      if (m.type === "progress") { p.progress(m.loaded, m.total); return; }
      this.waiting.delete(m.id);
      if (m.ok) p.ok(m.result); else p.no(new Error(m.error));
    });
    w.addEventListener("error", (e) => {
      for (const p of this.waiting.values()) p.no(new Error(`translation worker failed: ${e.message}`));
      this.waiting.clear();
      this.worker = null;
    });
    return (this.worker = w);
  }

  translate(from: string, to: string, texts: string[], sources: Sources, progress: (loaded: number, total: number) => void): Promise<string[]> {
    const id = this.nextId++;
    const w = this.ensure();
    return new Promise((ok, no) => {
      this.waiting.set(id, { ok, no, progress });
      w.postMessage({ id, from, to, texts, ...sources } satisfies WorkerRequest);
    });
  }
}

/** Mozilla's servers, or (test builds) the stand-in the tests set. */
export async function sources(): Promise<Sources> {
  if (import.meta.env.MODE === "test") {
    const { __mtBase } = await browser.storage.local.get("__mtBase");
    if (__mtBase) return __mtBase as Sources;
  }
  return { records: RECORDS, attachments: ATTACHMENTS };
}
