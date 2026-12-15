import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { Frame, Page } from "puppeteer-core";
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

  /** The watch page and its player frame (where the video, and Wordfinch's subtitles, are). */
  const watch = async (ep: string, extra = "") => {
    const page = await ctx.open(server.url(`crunchyroll.html?ep=${ep}${extra}`));
    opened.push(page);
    let frame: Frame | undefined;
    await eventually(async () => !!(frame = page.frames().find((f) => f.url().includes("crunchyroll-player"))), 5000, "player frame");
    await frame!.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    return { page, frame: frame! as unknown as Page };
  };

  test("Crunchyroll's Chinese track in the player frame, English below, its own subtitles hidden; signs left out", async () => {
    const { frame } = await watch("G1");
    await seek(frame, 1);
    await eventually(async () => (await subs(frame))?.line === "我想你们在家里学习中文。", 10_000, "line shown");
    expect((await subs(frame))!.translation).toBe("I think you study Chinese at home.");
    await eventually(async () => (await rangesIn(frame, "wordfinch-unknown")).includes("学习"), 5000, "words underlined");
    expect(await frame.evaluate(() => getComputedStyle(document.querySelector("#velocity-canvas")!).display)).toBe("none");
    // the transcript floats in the player: its lines are the dialogue only
    await eventually(async () => frame.evaluate(() => document.querySelectorAll("[data-wordfinch-transcript] li").length === 2), 5000, "transcript");
  });

  test("the next episode loads its own subtitles", async () => {
    const { page, frame } = await watch("G1");
    await seek(frame, 1);
    await eventually(async () => (await subs(frame))?.line === "我想你们在家里学习中文。", 10_000, "episode 1");
    await page.evaluate(() => (window as unknown as { __episode(ep: string): void }).__episode("G2"));
    await seek(frame, 1);
    await eventually(async () => (await subs(frame))?.line === "发展中国家的经济正在快速增长。", 15_000, "episode 2");
    expect(await frame.$$eval("[data-wordfinch-subs]", (els) => els.length)).toBe(1);
  });

  test("an episode without Chinese subtitles keeps Crunchyroll's own", async () => {
    const { frame } = await watch("G3");
    await seek(frame, 1);
    await new Promise((r) => setTimeout(r, 3000));
    expect(await subs(frame)).toBeNull();
    expect(await frame.evaluate(() => getComputedStyle(document.querySelector("#velocity-canvas")!).display)).not.toBe("none");
  });

  test("play data loaded before Wordfinch started on the page still reaches the player", async () => {
    const { frame } = await watch("G1", "&early=1");
    await seek(frame, 1);
    await eventually(async () => (await subs(frame))?.line === "我想你们在家里学习中文。", 10_000, "line shown");
  });
});
