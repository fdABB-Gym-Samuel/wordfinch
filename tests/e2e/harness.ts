// End-to-end harness: real Firefox and Chromium (from the nix dev shell) with
// the test build of the extension installed, plus a local server for fixture pages.
//
// Test builds (`--mode test`) add a relay to the content script: a page can
// window.postMessage({ wordfinchTest: id, req }) and gets { wordfinchTestReply: id, res }
// back, where res is the background's answer to req. The background also answers
// { type: "__openPage", path } by opening that extension page in a new tab.
import { fakeAnkiConnect } from "../fake-ankiconnect";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { describe } from "vitest";

export type BrowserName = "firefox" | "chromium";

const ROOT = resolve(import.meta.dirname, "../..");
const FIXTURES = resolve(ROOT, "tests/fixtures/pages");
const TIMEDTEXT = resolve(ROOT, "tests/fixtures/youtube");
const OUTPUT: Record<BrowserName, string> = {
  firefox: resolve(ROOT, ".output/firefox-mv3-test"),
  chromium: resolve(ROOT, ".output/chrome-mv3-test"),
};

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".webm": "video/webm" };

export interface FixtureServer { url(path: string): string; close(): Promise<void> }

export async function startFixtureServer(): Promise<FixtureServer> {
  const aiRequests: { headers: Record<string, unknown>; body: Record<string, unknown> }[] = [];
  let ankiConnect = fakeAnkiConnect();
  const ankiOrigins = new Set<string>();
  const server = createServer(async (req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    if (u.pathname === "/api/timedtext") {
      // Like YouTube: without the player's proof-of-origin token, an empty 200.
      if (!u.searchParams.get("pot")) { res.writeHead(200, { "content-type": "application/json" }).end(""); return; }
      // Like YouTube: translations requested other than by the player get Google's "Sorry" page.
      if (u.searchParams.get("tlang") && (u.searchParams.get("from") !== "player" || u.searchParams.get("notl"))) {
        res.writeHead(200, { "content-type": "text/html" }).end("<html><head><title>Sorry...</title></head><body>unusual traffic</body></html>");
        return;
      }
      const name = [u.searchParams.get("v"), u.searchParams.get("lang"), u.searchParams.get("tlang")].filter(Boolean).join("-");
      let body: Buffer;
      try { body = await readFile(resolve(TIMEDTEXT, `${name}.json`)); } catch { res.writeHead(404).end(); return; }
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" }).end(body);
      return;
    }
    // Mozilla's translation records and files, from a local copy (WORDFINCH_MT_DIR: model.bin, lex.bin, vocab.spm; the engine ships in the add-on)
    // A stand-in for Claude's Messages API: answers with the word it was asked about; /__ai/last tells what it got
    if (u.pathname === "/v1/messages") {
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
      if (req.method === "OPTIONS") { res.writeHead(204, cors).end(); return; }
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const word = /Word: (.*)/.exec(JSON.stringify(body.messages))?.[1]?.split("\\n")[0] ?? "?";
      aiRequests.push({ headers: req.headers, body });
      res.writeHead(200, { ...cors, "content-type": "application/json" }).end(JSON.stringify({
        id: "msg_test", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", stop_sequence: null,
        content: [{ type: "text", text: `In this sentence ${word} is about the weather.` }], usage: { input_tokens: 1, output_tokens: 1 } }));
      return;
    }
    // A stand-in for an OpenAI-compatible API (OpenAI, Gemini, Ollama, …): its models, and chat completions
    if (u.pathname === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ object: "list", data: [{ id: "tiny-model" }, { id: "big-model" }] }));
      return;
    }
    if (u.pathname === "/v1/chat/completions") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      const word = /Word: (.*)/.exec(body.messages?.[1]?.content ?? "")?.[1] ?? "?";
      aiRequests.push({ headers: req.headers, body });
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "c1", object: "chat.completion", model: body.model,
        choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: `(compatible) ${word} here means the weather.` } }] }));
      return;
    }
    if (u.pathname === "/__ai/last") {
      const last = aiRequests.at(-1);
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(last ? {
        key: last.headers["x-api-key"] ?? last.headers["authorization"], model: last.body.model, count: aiRequests.length } : null));
      return;
    }
    // A stand-in for desktop Anki's AnkiConnect: POST /__ankiconnect/setup {models, cards} resets it;
    // like the add-on, other origins get 403 until requestPermission allowed them; GET /__ankiconnect/state.
    if (u.pathname.startsWith("/__ankiconnect")) {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      if (u.pathname === "/__ankiconnect/setup") {
        ankiConnect = fakeAnkiConnect(raw ? JSON.parse(raw) : {});
        ankiOrigins.clear();
        res.writeHead(200).end("{}");
        return;
      }
      if (u.pathname === "/__ankiconnect/state") {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
          notes: ankiConnect.notes, permissionRequests: ankiConnect.state.permissionRequests, origins: [...ankiOrigins] }));
        return;
      }
      const body = JSON.parse(raw || "{}");
      const origin = req.headers.origin;
      if (body.action === "requestPermission" && origin && ankiConnect.state.allow) ankiOrigins.add(origin);
      else if (origin && !ankiOrigins.has(origin)) { res.writeHead(403).end(); return; }
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" }).end(JSON.stringify(ankiConnect.handle(body)));
      return;
    }
    if (u.pathname === "/slow.js") {   // a script that takes a while (holds up a page's loading)
      await new Promise((r) => setTimeout(r, Number(u.searchParams.get("ms") ?? 1000)));
      res.writeHead(200, { "content-type": "text/javascript" }).end("/* slow */");
      return;
    }
    // Spotify's lyrics service: protobuf by default, JSON when asked with format=json (and the player's token)
    if (u.pathname.startsWith("/color-lyrics/v2/track/")) {
      if (req.headers.authorization !== "Bearer t0k") { res.writeHead(401).end(); return; }
      if (u.searchParams.get("format") === "json") {
        res.writeHead(200, { "content-type": "application/json" }).end(await readFile(resolve(FIXTURES, "spotify/lyrics.json")));
      } else res.writeHead(200, { "content-type": "application/protobuf" }).end(Buffer.from([0x0a, 0x03, 0x01, 0x02, 0x03]));
      return;
    }
    // Crunchyroll's play service: an episode's subtitle and caption tracks (G1: Chinese + English, G2: Chinese, G3: English)
    const play = /^\/v1\/(G\d)\/web\/[^/]+\/play$/.exec(u.pathname);
    if (play) {
      const ep = play[1], file = (f: string) => ({ format: "ass", language: f.split("-")[0] === "zh" ? "zh-CN" : "en-US", url: `http://${req.headers.host}/crunchyroll/${f}` });
      const subtitles = ep === "G1" ? { "zh-CN": file("zh-G1.ass"), "en-US": file("en-G1.ass") }
        : ep === "G2" ? { "zh-CN": file("zh-G2.ass") } : { "en-US": file("en-G1.ass") };
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ url: "https://x/m.mpd", audioLocale: "ja-JP",
        subtitles: { ...subtitles, none: { format: "ass", language: "none", url: "" } }, captions: {} }));
      return;
    }
    // Bilibili's player API: the subtitle tracks of a part (cid); 11/12 are parts 1/2 of BV1test, 13 has none
    if (u.pathname === "/x/player/wbi/v2" || u.pathname === "/x/player/v2") {
      const cid = u.searchParams.get("cid") ?? "";
      const sub = (lan: string, file: string) => ({ id: 1, lan, lan_doc: lan, subtitle_url: `//${req.headers.host}/bilibili/${file}` });
      const subtitles = cid === "11" ? [sub("zh-CN", "zh-11.json"), sub("en-US", "en-11.json")]
        : cid === "12" || cid === "21" ? [sub("ai-zh", "zh-12.json")] : [];
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ code: 0, data: {
        aid: 1, bvid: u.searchParams.get("bvid") ?? "BV1test", cid: Number(cid), subtitle: { allow_submit: false, subtitles } } }));
      return;
    }
    if (u.pathname.startsWith("/bilibili/")) {   // subtitle files (aisubtitle.hdslb.com on the real site)
      res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" })
        .end(await readFile(resolve(ROOT, "tests/fixtures", "." + u.pathname)));
      return;
    }
    if (u.pathname.startsWith("/mt/") && process.env.WORDFINCH_MT_DIR) {
      const dir = process.env.WORDFINCH_MT_DIR;
      if (u.pathname === "/mt/records/translations-models/records") {
        res.writeHead(200, { "content-type": "application/json" }).end(await readFile(resolve(ROOT, "tests/fixtures/mt/models-records.json")));
        return;
      }
      const local: Record<string, string> = {
        "translations-models/052699bf-6f88-4c74-bb14-e49a943b4f59.bin": "model.bin",
        "translations-models/645c720c-6920-470d-9bb7-3f9a6b0a9cae.bin": "lex.bin",
        "translations-models/88a4925d-ff4a-4c76-8813-95e2ac600b14.spm": "vocab.spm",
      };
      const name = local[u.pathname.replace(/^\/mt\/att\/main-workspace\//, "")];
      if (!name) { res.writeHead(404).end(); return; }
      res.writeHead(200, { "content-type": "application/octet-stream" }).end(await readFile(resolve(dir, name)));
      return;
    }
    const path = resolve(FIXTURES, "." + decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname));
    if (!path.startsWith(FIXTURES)) { res.writeHead(403).end(); return; }
    try {
      const body = await readFile(path);
      const type = TYPES[extname(path)] ?? "application/octet-stream";
      // byte ranges: Chromium only seeks in media served with them
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
      if (range) {
        const start = range[1] ? Number(range[1]) : body.length - Number(range[2]);
        const end = range[1] && range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
        res.writeHead(206, { "content-type": type, "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${body.length}`, "content-length": end - start + 1 })
          .end(body.subarray(start, end + 1));
        return;
      }
      // any origin may read fixtures (the player page, an extension page, fetches video and subtitle files)
      res.writeHead(200, { "content-type": type, "accept-ranges": "bytes", "access-control-allow-origin": "*" }).end(body);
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
      if (e.source === window && e.data?.wordfinchTestReply === id) { removeEventListener("message", onMsg); ok(e.data.res); }
    };
    addEventListener("message", onMsg);
    postMessage({ wordfinchTest: id, req: r }, "*");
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

export interface HostOptions {
  /** Install wordfinch-helper as the native messaging host "wordfinch", using this data dir. */
  helperData?: string;
}

/** A temp HOME / profile in which the browser finds wordfinch-helper (the dev shell's Python and this checkout). */
async function nativeHost(name: BrowserName, dir: string, helperData: string): Promise<void> {
  const { mkdir, writeFile, chmod } = await import("node:fs/promises");
  const exe = resolve(dir, "wordfinch-helper");
  await writeFile(exe, `#!/bin/sh\nexport WORDFINCH_DATA='${helperData}'\nexport PYTHONPATH='${process.env.PYTHONPATH ?? ""}'\nexec '${process.env.WORDFINCH_PYTHON ?? "python3"}' -m wordfinch_helper "$@"\n`);
  await chmod(exe, 0o755);
  const manifest = (allowed: Record<string, string[]>) => JSON.stringify({ name: "wordfinch", description: "wordfinch helper (tests)", path: exe, type: "stdio", ...allowed });
  const where = name === "firefox"
    ? resolve(dir, "home/.mozilla/native-messaging-hosts")
    : resolve(dir, "profile/NativeMessagingHosts");
  await mkdir(where, { recursive: true });
  await writeFile(resolve(where, "wordfinch.json"), name === "firefox"
    ? manifest({ allowed_extensions: ["wordfinch@fdabb-gym-samuel"] })
    : manifest({ allowed_origins: ["chrome-extension://aajfjahoceomhabkoicfdbecgfeclnmo/"] }));
}

export async function launch(name: BrowserName, server: FixtureServer, host: HostOptions = {}, opts: { dictionary?: boolean } = {}): Promise<Launched> {
  const { mkdtemp, mkdir } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(resolve(tmpdir(), `wordfinch-e2e-${name}-`));
  await mkdir(resolve(dir, "home/.config"), { recursive: true });
  // Firefox gets a temporary HOME (for ~/.mozilla/native-messaging-hosts); keep the user's fonts.
  const { existsSync } = await import("node:fs");
  const { symlink } = await import("node:fs/promises");
  const realFonts = resolve(process.env.HOME ?? "/", ".config/fontconfig");
  if (existsSync(realFonts)) await symlink(realFonts, resolve(dir, "home/.config/fontconfig"));
  await mkdir(resolve(dir, "profile"), { recursive: true });
  if (host.helperData) await nativeHost(name, dir, host.helperData);
  const executablePath = name === "firefox" ? process.env.WORDFINCH_FIREFOX_BIN : process.env.WORDFINCH_CHROMIUM_BIN;
  if (!executablePath) throw new Error(`set WORDFINCH_${name.toUpperCase()}_BIN (run inside \`nix develop\`)`);
  const browser = await puppeteer.launch({
    browser: name === "firefox" ? "firefox" : "chrome",
    executablePath,
    headless: true,
    pipe: name === "chromium",
    enableExtensions: name === "chromium",
    args: name === "chromium" ? ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] : [],
    extraPrefsFirefox: name === "firefox" ? { "media.autoplay.default": 0, "media.autoplay.blocking_policy": 0 } : undefined,
    // Firefox only lets the driver script extension pages with this set.
    env: name === "firefox"
      ? { ...process.env, HOME: resolve(dir, "home"), MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" }
      : process.env,
    // Chromium looks for user-level native hosts in its profile; Firefox in ~/.mozilla.
    userDataDir: name === "chromium" ? resolve(dir, "profile") : undefined,
  });
  await browser.installExtension(OUTPUT[name]);
  let helper: Page | null = null;
  const open = async (url: string) => {
    const page = await browser.newPage();
    await page.goto(url);
    await page.waitForFunction(() => document.documentElement.dataset.wordfinch === "ready", { timeout: 10_000 });
    return page;
  };
  // Requests go from one of wordfinch's own pages (like the settings page would), so account and
  // data requests that web pages may not send work too. That page is opened via a web page's relay.
  let extPage: Page | null = null;
  const viaRelay = async <T,>(req: unknown): Promise<T> => {
    if (!helper || helper.isClosed()) helper = await open(server.url("hello.html"));
    return relay<T>(helper, req);
  };
  const openExtensionPage = async (path: string): Promise<Page> => {
    const before = new Set(await browser.pages());
    await viaRelay({ type: "__openPage", path });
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
  };
  const bg = async <T,>(req: unknown): Promise<T> => {
    if (!extPage || extPage.isClosed()) extPage = await openExtensionPage("popup.html?tab=-1");
    const reply = await extPage.evaluate((r) => ((globalThis as any).browser ?? (globalThis as any).chrome).runtime.sendMessage(r), req as never);
    return reply as T;
  };
  // Wordfinch ships without dictionaries: install the test one (built by scripts/build-zh-data.ts), as the
  // catalogue would. Tests of the catalogue itself use launch(..., { dictionary: false }).
  if (opts.dictionary !== false) {
    const r = await bg<{ error?: string } | null>({ type: "__preinstall", id: "zh-cedict", lang: "zh", url: server.url("packs/zh/dict.tsv.gz") });
    if (r?.error) throw new Error(`couldn't install the test dictionary: ${r.error}`);
  }
  return {
    browser, name, open, bg,
    extensionPage: openExtensionPage,
    close: () => browser.close(),
  };
}

export const BROWSERS: BrowserName[] = (process.env.WORDFINCH_BROWSERS?.split(",") as BrowserName[] | undefined) ?? ["firefox", "chromium"];

/** Run a describe block once per browser. */
export function forEachBrowser(fn: (name: BrowserName) => void): void {
  describe.each(BROWSERS)("%s", (name) => fn(name));
}
