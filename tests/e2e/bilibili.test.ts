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
    // no in-browser translation here (it would download Mozilla's model)
    await ctx.bg({ type: "__saveSettings", patch: { video: { translation: "en", translationMode: "shown", autoPause: false, showSubs: "always", engine: false } } });
  });
  const opened: Page[] = [];
  afterEach(async () => { for (const p of opened.splice(0)) await p.close().catch(() => {}); });
  const watch = async (query: string) => {
    const page = await ctx.open(server.url(`bilibili.html?${query}`));
    opened.push(page);
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    return page;
  };

  test("Bilibili's subtitles with Wordfinch's words, the English track below, Bilibili's own hidden", async () => {
    const page = await watch("bv=BV1test&p=1");
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 10_000, "line shown");
    expect((await subs(page))!.translation).toBe("I think you study Chinese at home.");
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 5000, "words underlined");
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".bpx-player-subtitle-wrap")!).display)).toBe("none");
    // the transcript at the top of the right column, with the video's score
    await eventually(async () => page.evaluate(() =>
      document.querySelector(".right-container-inner")?.firstElementChild?.matches("[data-wordfinch-transcript]") ?? false), 5000, "transcript");
    await eventually(async () => /understood/.test(await page.evaluate(() => document.querySelector("[data-wordfinch-score]")?.textContent ?? "")), 5000, "score");
  });

  test("switching to another part loads that part's subtitles", async () => {
    const page = await watch("bv=BV1test&p=1");
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 10_000, "part 1");
    await page.evaluate(() => (window as unknown as { __part(p: number): void }).__part(2));
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "发展中国家的经济正在快速增长。", 10_000, "part 2");
    expect((await subs(page))!.translation).toBe("");   // part 2 has only Bilibili's AI Chinese
    expect(await page.$$eval("[data-wordfinch-subs]", (els) => els.length)).toBe(1);
    expect(await page.$$eval("[data-wordfinch-transcript]", (els) => els.length)).toBe(1);
  });

  test("a video without Chinese subtitles keeps Bilibili's own", async () => {
    const page = await watch("bv=BVnone");
    await seek(page, 1);
    await new Promise((r) => setTimeout(r, 2500));
    expect(await subs(page)).toBeNull();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".bpx-player-subtitle-wrap")!).display)).not.toBe("none");
  });

  test("switched off for Bilibili in the settings: Bilibili's own subtitles stay", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { sites: { bilibili: false } } } });
    try {
      const page = await watch("bv=BV1test&p=1");
      await seek(page, 1);
      await new Promise((r) => setTimeout(r, 2500));
      expect(await subs(page)).toBeNull();
      // and the settings page shows the switch off
      const opts = await ctx.extensionPage("options.html");
      opened.push(opts);
      await opts.waitForSelector("[data-setting='video.sites.bilibili']");
      expect(await opts.$eval("[data-setting='video.sites.bilibili']", (e) => (e as HTMLInputElement).checked)).toBe(false);
    } finally {
      await ctx.bg({ type: "__saveSettings", patch: { video: { sites: { bilibili: true } } } });
    }
  });

  test("another video (URL first, page state later): its own subtitles, never the last video's", async () => {
    const page = await watch("bv=BV1test&p=1");
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 10_000, "first video");
    await page.evaluate(() => (window as unknown as { __video(bv: string): void }).__video("BV2test"));
    // while the page state still describes the first video, nothing of it is shown again
    const seen: (string | null)[] = [];
    for (let i = 0; i < 12; i++) {
      seen.push((await subs(page))?.line ?? null);
      await new Promise((r) => setTimeout(r, 150));
    }
    expect(seen.slice(3)).not.toContain("我想你们在家里学习中文。");
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "发展中国家的经济正在快速增长。", 10_000, "second video");
  });
});
