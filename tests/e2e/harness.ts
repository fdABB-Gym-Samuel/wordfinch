// End-to-end harness: real Firefox and Chromium (from the nix dev shell) with
// the built extension installed, plus a local server for fixture pages.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { describe } from "vitest";

export type BrowserName = "firefox" | "chromium";

const ROOT = resolve(import.meta.dirname, "../..");
const FIXTURES = resolve(ROOT, "tests/fixtures/pages");
const OUTPUT: Record<BrowserName, string> = {
  firefox: resolve(ROOT, ".output/firefox-mv3"),
  chromium: resolve(ROOT, ".output/chrome-mv3"),
};
// Firefox gives each install a random internal UUID; pin it so tests can open
// extension pages (moz-extension://<uuid>/...).
const FIREFOX_UUID = "6a1c1d2e-0b7f-4c55-9d38-6f0e5a3b9c11";
const GECKO_ID = "glean@fdabb-gym-samuel";

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css" };

export async function startFixtureServer(): Promise<{ url(path: string): string; close(): Promise<void> }> {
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

export interface Launched {
  browser: Browser;
  name: BrowserName;
  /** Base URL of the extension's own pages, e.g. `${base}/popup.html`. */
  extensionBase: string;
  open(url: string): Promise<Page>;
  /** Send a runtime message to the background from an extension page. */
  bg<T = unknown>(req: unknown): Promise<T>;
  close(): Promise<void>;
}

export async function launch(name: BrowserName): Promise<Launched> {
  const executablePath = name === "firefox" ? process.env.GLEAN_FIREFOX_BIN : process.env.GLEAN_CHROMIUM_BIN;
  if (!executablePath) throw new Error(`set GLEAN_${name.toUpperCase()}_BIN (run inside \`nix develop\`)`);
  const browser = await puppeteer.launch({
    browser: name === "firefox" ? "firefox" : "chrome",
    executablePath,
    headless: true,
    pipe: name === "chromium",
    enableExtensions: name === "chromium",
    args: name === "chromium" ? ["--no-sandbox"] : [],
    extraPrefsFirefox: name === "firefox"
      ? { "extensions.webextensions.uuids": JSON.stringify({ [GECKO_ID]: FIREFOX_UUID }) }
      : undefined,
  });
  const ext = await browser.installExtension(OUTPUT[name]);
  const extensionBase = name === "firefox" ? `moz-extension://${FIREFOX_UUID}` : `chrome-extension://${ext.id}`;
  let helper: Page | null = null;
  const launched: Launched = {
    browser, name, extensionBase,
    async open(url) {
      const page = await browser.newPage();
      await page.goto(url);
      return page;
    },
    async bg<T>(req: unknown) {
      if (!helper || helper.isClosed()) {
        helper = await browser.newPage();
        await helper.goto(`${extensionBase}/test.html`);
      }
      return helper.evaluate((r) => (globalThis as any).chrome.runtime.sendMessage(r), req as any) as Promise<T>;
    },
    close: () => browser.close(),
  };
  return launched;
}

export const BROWSERS: BrowserName[] = (process.env.GLEAN_BROWSERS?.split(",") as BrowserName[]) ?? ["firefox", "chromium"];

/** Run a describe block once per browser. */
export function forEachBrowser(fn: (name: BrowserName) => void): void {
  describe.each(BROWSERS)("%s", (name) => fn(name));
}
