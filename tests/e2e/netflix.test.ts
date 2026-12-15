import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, rangesIn, seek, subs } from "./page-helpers";

const EMPTY = { format: "wordfinch-statuses", version: 1, statuses: [] };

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
  const watch = async (id: number) => {
    const page = await ctx.open(server.url(`netflix.html?watch=${id}`));
    opened.push(page);
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    return page;
  };
  const lineShown = (page: Page, line: string) => eventually(async () => (await subs(page))?.line === line, 10_000, line);

  test("Netflix's Chinese track with Wordfinch's words, the English one below, Netflix's own hidden", async () => {
    const page = await watch(81);
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");
    expect((await subs(page))!.translation).toBe("I think you study Chinese at home.");
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 5000, "words underlined");
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".player-timedtext")!).display)).toBe("none");
    // WebVTT text tracks were asked for in the manifest request
    expect(await page.evaluate(() => (window as unknown as { __profiles: string[] }).__profiles)).toContain("webvtt-lssdh-ios8");
  });

  for (const via of ["fetch", "xhr"]) {
    test(`a manifest the player reads with ${via === "fetch" ? "Response.json()" : "an XHR JSON response"} is found too`, async () => {
      const page = await ctx.open(server.url(`netflix.html?watch=81&via=${via}`));
      opened.push(page);
      await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
      await seek(page, 1);
      await lineShown(page, "我想你们在家里学习中文。");
    });
  }

  test("a manifest with another movie id than the URL's is used when it's the one that just came", async () => {
    const page = await ctx.open(server.url("netflix.html?watch=81&mid=9081"));
    opened.push(page);
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");
  });

  test("the transcript floats in the player, folded; its times and the keys seek through Netflix's player", async () => {
    const page = await watch(81);
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");
    await eventually(async () => page.evaluate(() => !!document.querySelector(".watch-video--player-view [data-wordfinch-float] [data-wordfinch-transcript][data-collapsed]")), 5000, "folded transcript");
    await page.evaluate(() => {
      const toggle = Array.from(document.querySelectorAll("[data-wordfinch-transcript] header button")).find((b) => /show transcript/i.test(b.textContent ?? ""));
      (toggle as HTMLButtonElement).click();
    });
    expect(await page.evaluate(() => document.querySelector("[data-wordfinch-transcript]")!.hasAttribute("data-collapsed"))).toBe(false);
    expect(await page.evaluate(() => document.querySelector("video")!.paused)).toBe(true);   // the click didn't reach the player
    await page.evaluate(() => (document.querySelectorAll("[data-wordfinch-transcript] [data-wordfinch-time]")[1] as HTMLButtonElement).click());
    await eventually(async () => page.evaluate(() => (window as unknown as { __seeks: number[] }).__seeks.some((ms) => ms >= 3000 && ms < 3100)), 3000, "seeked through Netflix");
    await lineShown(page, "今天天气很好。");
    await page.keyboard.press("a");
    await eventually(async () => page.evaluate(() => (window as unknown as { __seeks: number[] }).__seeks.some((ms) => ms >= 500 && ms < 600)), 3000, "a: previous line");
  });

  test("the next episode loads its own subtitles", async () => {
    const page = await watch(81);
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");
    await page.evaluate(() => (window as unknown as { __episode(id: number): void }).__episode(82));
    await seek(page, 1);
    await lineShown(page, "发展中国家的经济正在快速增长。");
    expect(await page.$$eval("[data-wordfinch-subs]", (els) => els.length)).toBe(1);
  });

  test("a show without Chinese subtitles keeps Netflix's own", async () => {
    const page = await watch(83);
    await seek(page, 1);
    await new Promise((r) => setTimeout(r, 2500));
    expect(await subs(page)).toBeNull();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".player-timedtext")!).display)).not.toBe("none");
  });
});
