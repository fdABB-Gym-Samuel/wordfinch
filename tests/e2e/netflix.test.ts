import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, rangesIn, seek, sleep, subs } from "./page-helpers";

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

  test("a manifest only in the player's state (as on the real site): Netflix's own tracks, both lines", async () => {
    const page = await ctx.open(server.url("netflix.html?watch=81&via=state"));
    opened.push(page);
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");
    expect((await subs(page))!.translation).toBe("I think you study Chinese at home.");   // Netflix's English track
    const items = await page.evaluate(() => document.querySelectorAll("[data-wordfinch-transcript] li").length);
    expect(items).toBe(2);   // the whole file up front, not lines as they show
  });

  test("a subtitle list that reaches the player's state late takes over from reading lines off the page", async () => {
    const page = await ctx.open(server.url("netflix.html?watch=81&via=state&late=6000&draw=1"));
    opened.push(page);
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");   // read off the page first (no translation: the engine is off here)
    expect((await subs(page))!.translation).toBe("");
    await eventually(async () => (await subs(page))?.translation === "I think you study Chinese at home.", 15_000, "Netflix's English line");
    expect(await page.evaluate(() => document.querySelectorAll("[data-wordfinch-transcript] li").length)).toBe(2);
  });

  test("a subtitle list that reaches the player's state before any line shows is used", async () => {
    const page = await ctx.open(server.url("netflix.html?watch=81&via=state&late=5000"));
    opened.push(page);
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.translation === "I think you study Chinese at home.", 15_000, "Netflix's tracks");
  });

  test("when Netflix rebuilds its player (new elements, new video), the subtitles come back on the new one", async () => {
    const page = await watch(81);
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");
    await page.evaluate(() => (window as unknown as { __rebuild(): void }).__rebuild());
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    await lineShown(page, "我想你们在家里学习中文。");
    expect(await page.evaluate(() => !!document.querySelector(".watch-video--player-view [data-wordfinch-subs]"))).toBe(true);
    await seek(page, 4);   // follows the new video element
    await lineShown(page, "今天天气很好。");
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".player-timedtext")!).display)).toBe("none");
  });

  test("a manifest with another movie id than the URL's is used when it came while the URL showed this video", async () => {
    const page = await ctx.open(server.url("netflix.html?watch=81&mid=9081"));
    opened.push(page);
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");
  });

  test("without a manifest: the lines Netflix draws become Wordfinch's, clickable, one transcript line each", async () => {
    const page = await ctx.open(server.url("netflix.html?watch=81&via=none"));
    opened.push(page);
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 5000, "words underlined");
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".player-timedtext")!).display)).toBe("none");
    await seek(page, 4);
    await lineShown(page, "今天 天气很好。");
    await seek(page, 1);   // back: the line seen before, not a second copy of it
    await lineShown(page, "我想你们在家里学习中文。");
    await sleep(800);      // Netflix redraws the same line meanwhile
    const items = await page.evaluate(() => Array.from(document.querySelectorAll("[data-wordfinch-transcript] li [data-wordfinch-text]"), (e) => e.textContent));
    expect(items).toEqual(["我想你们在家里学习中文。", "今天 天气很好。"]);
  });

  test("without a manifest: pause after each line stops when Netflix's line ends", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: true } } });
    const page = await ctx.open(server.url("netflix.html?watch=81&via=none"));
    opened.push(page);
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");   // reading Netflix's lines (after 3 s without a manifest)
    await seek(page, 2.2, true);
    await eventually(() => page.evaluate(() => document.querySelector("video")!.paused), 5000, "paused at the line's end");
    const t = await page.evaluate(() => document.querySelector("video")!.currentTime);
    expect(t).toBeGreaterThan(2.9);
    expect(t).toBeLessThan(3.6);
    expect((await subs(page))?.line).toBe("我想你们在家里学习中文。");   // the line it stopped after stays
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
    await eventually(async () => page.evaluate(() => (window as unknown as { __seeks: number[] }).__seeks.some((ms) => ms >= 200 && ms < 300)), 3000, "a: previous line, from 0.3 s before it");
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
