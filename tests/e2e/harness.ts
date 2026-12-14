// End-to-end harness: real Firefox and Chromium (from the nix dev shell) with
// the test build of the extension installed, plus a local server for fixture pages.
//
// Test builds (`--mode test`) add a relay to the content script: a page can
// window.postMessage({ gleanTest: id, req }) and gets { gleanTestReply: id, res }
// back, where res is the background's answer to req. The background also answers
// { type: "__openPage", path } by opening that extension page in a new tab.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { describe } from "vitest";

export type BrowserName = "firefox" | "chromium";

const ROOT = resolve(import.meta.dirname, "../..");
const FIXTURES = resolve(ROOT, "tests/fixtures/pages");
const OUTPUT: Record<BrowserName, string> = {
  firefox: resolve(ROOT, ".output/firefox-mv3-test"),
  chromium: resolve(ROOT, ".output/chrome-mv3-test"),
};

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };

export interface FixtureServer { url(path: string): string; close(): Promise<void> }

export async function startFixtureServer(): Promise<FixtureServer> {
  const server = createServer(async (req, res) => {
    const path = resolve(FIXTURES, "." + decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname));
    if (!path.startsWith(FIXTURES)) { res.writeHead(403).end(); return; }
    try {
      const body = await readFile(path);
      res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as { port: number }).port;
  return {
    url: (p) => `http://127.0.0.1:${port}/${p}`,
    close: () => new Promise((ok) => server.close(() => ok())),
  };
}

/** Ask the background something through the test relay of the content script in `page`. */
export function relay<T = unknown>(page: Page, req: unknown): Promise<T> {
  return page.evaluate((r) => new Promise((ok) => {
    const id = Math.random().toString(36).slice(2);
    const onMsg = (e: MessageEvent) => {
      if (e.source === window && e.data?.gleanTestReply === id) { removeEventListener("message", onMsg); ok(e.data.res); }
    };
    addEventListener("message", onMsg);
    postMessage({ gleanTest: id, req: r }, "*");
  }), req as never) as Promise<T>;
}

export interface Launched {
  browser: Browser;
  name: BrowserName;
  open(url: string): Promise<Page>;
  /** Send a request to the background (through a helper page's relay). */
  bg<T = unknown>(req: unknown): Promise<T>;
  /** Open an extension page (e.g. "popup.html?tab=3") and return it. */
  extensionPage(path: string): Promise<Page>;
  close(): Promise<void>;
}

export async function launch(name: BrowserName, server: FixtureServer): Promise<Launched> {
  const executablePath = name === "firefox" ? process.env.GLEAN_FIREFOX_BIN : process.env.GLEAN_CHROMIUM_BIN;
  if (!executablePath) throw new Error(`set GLEAN_${name.toUpperCase()}_BIN (run inside \`nix develop\`)`);
  const browser = await puppeteer.launch({
    browser: name === "firefox" ? "firefox" : "chrome",
    executablePath,
    headless: true,
    pipe: name === "chromium",
    enableExtensions: name === "chromium",
    args: name === "chromium" ? ["--no-sandbox"] : [],
    // Firefox only lets the driver script extension pages with this set.
    env: name === "firefox" ? { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" } : process.env,
  });
  await browser.installExtension(OUTPUT[name]);
  let helper: Page | null = null;
  const open = async (url: string) => {
    const page = await browser.newPage();
    await page.goto(url);
    await page.waitForFunction(() => document.documentElement.dataset.glean === "ready", { timeout: 10_000 });
    return page;
  };
  const bg = async <T,>(req: unknown): Promise<T> => {
    if (!helper || helper.isClosed()) helper = await open(server.url("hello.html"));
    return relay<T>(helper, req);
  };
  return {
    browser, name, open, bg,
    async extensionPage(path) {
      const before = new Set(await browser.pages());
      await bg({ type: "__openPage", path });
      for (let i = 0; i < 100; i++) {
        for (const page of await browser.pages()) {
          if (before.has(page)) continue;
          // Firefox's driver keeps reporting about:blank for extension tabs, so ask the page itself.
          const href = await page.evaluate(() => location.href).catch(() => "");
          if (/^(moz|chrome)-extension:/.test(href)) {
            await page.waitForFunction(() => document.readyState === "complete");
            return page;
          }
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error(`extension page ${path} did not open`);
    },
    close: () => browser.close(),
  };
}

export const BROWSERS: BrowserName[] = (process.env.GLEAN_BROWSERS?.split(",") as BrowserName[] | undefined) ?? ["firefox", "chromium"];

/** Run a describe block once per browser. */
export function forEachBrowser(fn: (name: BrowserName) => void): void {
  describe.each(BROWSERS)("%s", (name) => fn(name));
}
