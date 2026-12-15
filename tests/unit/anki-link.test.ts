import { expect, test, vi } from "vitest";
import { AnkiLink, HELPER_FORBIDDEN, type NativePort } from "../../src/core/anki-link";

/** A fake native port: replies through `answer`, can be disconnected. */
function fakePort(answer: (msg: { id: number; cmd: string; args: unknown }) => unknown) {
  const msgL: ((m: unknown) => void)[] = [];
  const discL: (() => void)[] = [];
  const port: NativePort & { drop(error?: string): void; sent: unknown[] } = {
    sent: [],
    error: undefined,
    postMessage(m) {
      this.sent.push(m);
      const reply = answer(m as never);
      if (reply !== undefined) queueMicrotask(() => msgL.forEach((l) => l(reply)));
    },
    onMessage: { addListener: (l) => msgL.push(l) },
    onDisconnect: { addListener: (l) => discL.push(l) },
    disconnect() {},
    drop(error) { this.error = error ? { message: error } : undefined; discL.forEach((l) => l()); },
  };
  return port;
}

test("replies are matched to requests by id", async () => {
  const link = new AnkiLink(() => fakePort((m) => ({ id: m.id, ok: true, result: m.cmd })));
  expect(await Promise.all([link.request("a"), link.request("b")])).toEqual(["a", "b"]);
});

test("errors from the helper reject", async () => {
  const link = new AnkiLink(() => fakePort((m) => ({ id: m.id, ok: false, error: "nope" })));
  await expect(link.request("x")).rejects.toThrow("nope");
});

test("a missing host rejects pending requests as not installed, then reconnects", async () => {
  let n = 0;
  let first: ReturnType<typeof fakePort> | null = null;
  const link = new AnkiLink(() => {
    n++;
    const p = fakePort((m) => (n === 1 ? undefined : { id: m.id, ok: true, result: 1 }));
    if (n === 1) first = p;
    return p;
  });
  const pending = link.request("x");
  first!.drop("Specified native messaging host not found.");
  await expect(pending).rejects.toThrow("helper not installed");
  expect(await link.request("y")).toBe(1);
  expect(n).toBe(2);
});

test("requests time out", async () => {
  const link = new AnkiLink(() => fakePort(() => undefined));
  await expect(link.request("x", {}, 20)).rejects.toThrow(/timed out/);
});

test("after close, the next request connects again", async () => {
  let n = 0;
  const link = new AnkiLink(() => {
    n++;
    const p = fakePort((m) => ({ id: m.id, ok: true, result: n }));
    const post = p.postMessage.bind(p);
    let closed = false;
    p.disconnect = () => { closed = true; };
    p.postMessage = (m) => { if (closed) throw new Error("Attempting to use a disconnected port object"); post(m); };
    return p;
  });
  expect(await link.request("a")).toBe(1);
  link.close();
  expect(await link.request("b")).toBe(2);
});

test("closes when idle, never while a request is pending", async () => {
  vi.useFakeTimers();
  try {
    let closes = 0;
    let reply: ((v: unknown) => void) | null = null;
    const link = new AnkiLink(() => {
      const p = fakePort((m) => { if (m.cmd === "slow") return undefined; return { id: m.id, ok: true, result: 1 }; });
      const post = p.postMessage.bind(p);
      p.postMessage = (m) => { post(m); if ((m as { cmd: string }).cmd === "slow") reply = () => p.drop(); };
      p.disconnect = () => { closes++; };
      return p;
    }, { idleMs: 1000 });
    const slow = link.request("slow", {}, 60_000).catch(() => {});
    await vi.advanceTimersByTimeAsync(5000);
    expect(closes).toBe(0);                           // a request is pending: stays open
    reply!(null);
    await slow;
    await link.request("quick");
    await vi.advanceTimersByTimeAsync(500);
    await link.request("quick");                      // new work resets the timer
    await vi.advanceTimersByTimeAsync(700);
    expect(closes).toBe(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(closes).toBe(1);
  } finally {
    vi.useRealTimers();
  }
});

test("a helper that doesn't allow this extension id is a helper to update, not a missing one", async () => {
  let port: ReturnType<typeof fakePort> | null = null;
  const link = new AnkiLink(() => (port = fakePort(() => undefined)));
  const pending = link.request("version");
  port!.drop("Access to the specified native messaging host is forbidden.");
  await expect(pending).rejects.toThrow(HELPER_FORBIDDEN);
});
