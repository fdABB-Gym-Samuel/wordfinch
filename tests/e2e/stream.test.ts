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
    await ctx.bg({ type: "__saveSettings", patch: { video: { translation: "en", translationMode: "shown", autoPause: false, showSubs: "always", engine: false,
      sites: { viki: true, iqiyi: true, wetv: true, youku: true } } } });
  });
  const opened: Page[] = [];
  afterEach(async () => { for (const p of opened.splice(0)) await p.close().catch(() => {}); });
  const open = async (query: string) => {
    const page = await ctx.open(server.url(`stream.html?${query}`));
    opened.push(page);
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    return page;
  };
  const lineShown = (page: Page, line: string) => eventually(async () => (await subs(page))?.line === line, 12_000, line);

  test("the video's own subtitle tracks: every line up front, the English track as the second line", async () => {
    const page = await open("site=viki&mode=track");
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");
    expect((await subs(page))!.translation).toBe("I think you study Chinese at home.");
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 5000, "words underlined");
    expect(await page.evaluate(() => document.querySelectorAll("[data-wordfinch-transcript] li").length)).toBe(2);
    expect(await page.evaluate(() => Array.from(document.querySelector("video")!.textTracks, (t) => t.mode))).not.toContain("showing");
  });

  test("lines the site draws in an element no selector knows: found, read as they show, the site's own hidden", async () => {
    const page = await open("site=iqiyi&mode=dom");
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".sub-zz91")!).visibility)).toBe("hidden");
    await seek(page, 4);
    await lineShown(page, "今天天气很好。");
  });

  test("Viki's own subtitle element (video.js), at its known place", async () => {
    const page = await open("site=viki&mode=known");
    await seek(page, 1);
    await lineShown(page, "我想你们在家里学习中文。");
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".vjs-text-track-display")!).visibility)).toBe("hidden");
  });

  test("a site switched off in the settings is left alone", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { sites: { wetv: false } } } });
    const page = await open("site=wetv&mode=track");
    await seek(page, 1);
    await new Promise((r) => setTimeout(r, 3000));
    expect(await subs(page)).toBeNull();
  });

  test("a site's own settings: its translation hidden while the general setting shows it; q changes its own shadowing", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { translationMode: "shown", autoPause: false,
      perSite: { viki: { translationMode: "hidden", autoPause: "off" } } } } });
    try {
      const page = await open("site=viki&mode=track");
      await seek(page, 1);
      await lineShown(page, "我想你们在家里学习中文。");
      expect(await page.evaluate(() => (document.querySelector("[data-wordfinch-subs]") as HTMLElement).dataset.mode)).toBe("hidden");
      await page.keyboard.press("q");
      await eventually(async () => (await ctx.bg<{ video: { autoPause: boolean; perSite: { viki: { autoPause: string } } } }>({ type: "__getSettings" })).video.perSite.viki.autoPause === "on", 3000, "Viki's own shadowing on");
      expect((await ctx.bg<{ video: { autoPause: boolean } }>({ type: "__getSettings" })).video.autoPause).toBe(false);   // the general one untouched
    } finally {
      await ctx.bg({ type: "__saveSettings", patch: { video: { perSite: { viki: { translationMode: "default", autoPause: "default" } } } } });
    }
  });
});
