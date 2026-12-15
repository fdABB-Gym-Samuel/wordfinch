// The connection to wordfinch-helper (native messaging host "wordfinch").

/** The parts of runtime.Port the link uses. `error` is set when the port disconnected with one. */
export interface NativePort {
  postMessage(message: unknown): void;
  onMessage: { addListener(listener: (message: unknown) => void): void };
  onDisconnect: { addListener(listener: (port?: unknown) => void): void };
  disconnect(): void;
  error?: { message?: string } | null;
}

interface Pending { resolve(v: unknown): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }

const NOT_INSTALLED = /not found|no such native application/i;
/** The helper is there but doesn't list this extension's id (e.g. a store copy and an older helper). */
const FORBIDDEN = /forbidden/i;
export const HELPER_FORBIDDEN = "this wordfinch-helper doesn't know this copy of Wordfinch; please update it";

/** Requests to the helper over one native port, reconnecting on the next request after it goes away. */
export class AnkiLink {
  private port: NativePort | null = null;
  private pending = new Map<number, Pending>();
  private nextId = 1;
  private idle: ReturnType<typeof setTimeout> | null = null;

  /** idleMs: close the helper after this long with nothing pending (so its collection is free). */
  constructor(private connect: () => NativePort, private opts: { idleMs?: number } = {}) {}

  request<T>(cmd: string, args: Record<string, unknown> = {}, timeoutMs = 120_000): Promise<T> {
    if (this.idle) { clearTimeout(this.idle); this.idle = null; }
    const port = this.ensure();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.armIdle();
        reject(new Error(`the helper timed out on ${cmd}`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      try {
        port.postMessage({ id, cmd, args });
      } catch (e) {
        this.fail(e instanceof Error ? e.message : String(e));
      }
    });
  }

  private armIdle() {
    if (!this.opts.idleMs || this.pending.size || !this.port) return;
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => { this.idle = null; if (!this.pending.size) this.close(); }, this.opts.idleMs);
  }

  close(): void {
    if (this.idle) { clearTimeout(this.idle); this.idle = null; }
    const port = this.port;
    this.port = null;   // the next request connects again
    port?.disconnect();
    this.fail("closed");
  }

  private ensure(): NativePort {
    if (this.port) return this.port;
    const port = this.connect();
    this.port = port;
    port.onMessage.addListener((m) => {
      const msg = m as { id?: number; ok?: boolean; result?: unknown; error?: string };
      const p = msg && typeof msg.id === "number" ? this.pending.get(msg.id) : undefined;
      if (!p) return;
      this.pending.delete(msg.id!);
      clearTimeout(p.timer);
      this.armIdle();
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new Error(msg.error ?? "the helper failed"));
    });
    port.onDisconnect.addListener(() => {
      if (this.port !== port) return;
      this.port = null;
      const why = port.error?.message ?? "";
      this.fail(NOT_INSTALLED.test(why) ? "helper not installed" : FORBIDDEN.test(why) ? HELPER_FORBIDDEN : why || "the helper stopped");
    });
    return port;
  }

  private fail(message: string) {
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error(message)); }
    this.pending.clear();
  }
}
