import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { ElementHandle, Page } from "puppeteer-core";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, rangesIn, seek, subs } from "./page-helpers";

const EMPTY = { format: "wordfinch-statuses", version: 1, statuses: [] };
const FIX = resolve(import.meta.dirname, "../fixtures");

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => {
    await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" });
    await ctx.bg({ type: "__saveSettings", patch: { video: { translation: "en", translationMode: "shown", autoPause: false, showSubs: "always", engine: false } } });
  });
  const opened: Page[] = [];
  afterEach(async () => { for (const p of opened.splice(0)) await p.close().catch(() => {}); });

  const pick = async (page: Page, sel: string, file: string) => {
    const input = (await page.waitForSelector(sel)) as ElementHandle<HTMLInputElement>;
    await input.uploadFile(resolve(FIX, file));
  };

  /** Drop fixture files on the page (as if dragged from the file manager). */
  const drop = (page: Page, ...files: string[]) => page.evaluate(async (urls) => {
    const dt = new DataTransfer();
    for (const u of urls) dt.items.add(new File([await (await fetch(u)).blob()], u.split("/").pop()!));
    dispatchEvent(new DragEvent("drop", { dataTransfer: dt, cancelable: true }));
  }, files.map((f) => server.url(f)));

  const watched = async (page: Page) => {
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 8000, "line shown");
    await eventually(async () => (await subs(page))?.translation === "I think you study Chinese at home.", 3000, "translation");
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 5000, "words underlined");
  };

  // Firefox's test driver can't pick files on extension pages: there, only dropping is tested
  test.skipIf(name === "firefox")("files picked: the video, its subtitles, a translation file", async () => {
    const page = await ctx.extensionPage("player.html");
    opened.push(page);
    await pick(page, "[data-pick='video']", "pages/media/test.webm");
    await pick(page, "[data-pick='subtitles']", "pages/local/movie.zh.srt");
    await pick(page, "[data-pick='translation']", "pages/local/movie.en.vtt");
    await watched(page);
  });

  test("files dropped on the page: Wordfinch's subtitles, the translation below, a transcript", async () => {
    const page = await ctx.extensionPage("player.html");
    opened.push(page);
    await drop(page, "media/test.webm", "local/movie.zh.srt", "local/movie.en.vtt");
    await watched(page);
    await eventually(async () => page.evaluate(() => document.querySelectorAll("[data-wordfinch-transcript] li").length === 2), 5000, "transcript");
    await eventually(async () => /understood/.test(await page.evaluate(() => document.querySelector("[data-wordfinch-score]")?.textContent ?? "")), 5000, "score");
    expect(await page.evaluate(() => document.title)).toContain("test.webm");
  });

  test("a subtitle file in no language Wordfinch knows: says so", async () => {
    const page = await ctx.extensionPage("player.html");
    opened.push(page);
    await drop(page, "media/test.webm", "local/movie.en.vtt");
    await eventually(async () => /language/i.test(await page.evaluate(() => document.querySelector("[data-player-status]")?.textContent ?? "")), 5000, "message");
    expect(await subs(page)).toBeNull();
  });

  test("a new video starts afresh: the last video's translation file doesn't stay", async () => {
    const page = await ctx.extensionPage("player.html");
    opened.push(page);
    await drop(page, "media/test.webm", "local/movie.zh.srt", "local/movie.en.vtt");
    await watched(page);
    await drop(page, "media/test.webm", "local/movie.zh.srt");   // the next episode, no translation file for it
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 8000, "line");
    await new Promise((r) => setTimeout(r, 500));
    expect((await subs(page))?.translation).toBe("");
  });
});
