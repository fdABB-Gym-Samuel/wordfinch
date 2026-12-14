import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, popupText, rangesIn, sleep, wordCenter } from "./page-helpers";

const EMPTY = { format: "glean-statuses", version: 1, statuses: [] };

/** Text of glean's subtitle line / translation line (pinyin left out). */
export const subs = (p: Page) => p.evaluate(() => {
  const text = (el: Element | null) => {
    if (!el) return null;
    let out = "";
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (!n.parentElement?.closest("rt")) out += (n as Text).data;
    return out;
  };
  const box = document.querySelector("[data-glean-subs]");
  return box ? { line: text(box.querySelector("[data-glean-line]")), translation: text(box.querySelector("[data-glean-translation]")),
    visible: (box as HTMLElement).checkVisibility() } : null;
});

export async function seek(p: Page, t: number, play = false) {
  await p.evaluate(async (t, play) => {
    const v = document.querySelector("video")!;
    v.muted = true;   // headless Firefox's audio clock can stall after another tab played sound
    v.currentTime = t;
    if (play) await v.play(); else v.pause();
  }, t, play);
}

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => {
    await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" });
    await ctx.bg({ type: "__saveSettings", patch: { youtube: { translation: "en", translationMode: "shown", autoPause: false, showSubs: "always" } } });
  });

  // each test closes its pages: a video left playing in another tab stalls playback in Firefox
  const opened: Page[] = [];
  afterEach(async () => { for (const p of opened.splice(0)) await p.close().catch(() => {}); });
  const watch = async (v: string) => {
    const page = await ctx.open(server.url(`youtube.html?v=${v}`));
    opened.push(page);
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    return page;
  };

  test("subtitles from the player's own download, words underlined, YouTube's captions hidden", async () => {
    const page = await watch("vid1");
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 8000, "line shown");
    expect((await subs(page))!.translation).toBe("I think you study Chinese at home.");
    await eventually(async () => (await rangesIn(page, "glean-unknown")).includes("学习"), 5000, "words underlined");
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".ytp-caption-window-container")!).display)).toBe("none");
    expect(await page.evaluate(() => (window as unknown as { __requests: string[] }).__requests[0])).toMatch(/lang=zh-Hans/);
  });

  test("the line follows the video", async () => {
    const page = await watch("vid1");
    await seek(page, 4);
    await eventually(async () => (await subs(page))?.line === "今天天气很好。", 8000, "second line");
    await seek(page, 3.2);
    await eventually(async () => (await subs(page))?.line === "", 3000, "between lines: empty");
    await seek(page, 10);
    await eventually(async () => (await subs(page))?.line === "这是一个测试。", 3000, "last line");
  });

  test("auto-generated track with YouTube's translation", async () => {
    const page = await watch("vid2");
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "发展中国家的经济正在快速增长。", 8000, "asr line");
    expect((await subs(page))!.translation).toBe("The economies of developing countries are growing fast.");
  });

  test("a video without Chinese subtitles is left alone", async () => {
    const page = await watch("none");
    await seek(page, 1);
    await sleep(3000);
    expect(await subs(page)).toBeNull();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".ytp-caption-window-container")!).display)).not.toBe("none");
  });

  test("moving to another video swaps the subtitles", async () => {
    const page = await watch("vid1");
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 8000, "vid1 line");
    await page.evaluate(() => (window as unknown as { __navigate(v: string): void }).__navigate("vid2"));
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "发展中国家的经济正在快速增长。", 8000, "vid2 line");
    await seek(page, 10);   // vid1 had a line here, vid2 doesn't
    await sleep(800);
    expect((await subs(page))!.line).toBe("");
  });

  test("the popup works on subtitle words and pauses the video", async () => {
    const page = await watch("vid1");
    await seek(page, 1, true);
    await eventually(async () => (await rangesIn(page, "glean-unknown")).includes("学习"), 8000, "words underlined");
    const c = await wordCenter(page, "[data-glean-line]", "学习");
    await page.mouse.click(c.x, c.y);
    await eventually(async () => (await popupText(page))?.includes("xuéxí") ?? false, 3000, "popup");
    expect(await page.evaluate(() => document.querySelector("video")!.paused)).toBe(true);
    await page.keyboard.press("Escape");
    await eventually(async () => page.evaluate(() => !document.querySelector("video")!.paused), 3000, "playing again");
  });

  const time = (p: Page) => p.evaluate(() => document.querySelector("video")!.currentTime);
  const ready = async (v: string, t: number) => {
    const page = await watch(v);
    await seek(page, t);
    await eventually(async () => !!(await subs(page))?.line, 8000, "subtitles");
    await page.click("#secondary");   // focus the page, not an input
    return page;
  };

  test("a, d and r move between lines", async () => {
    const page = await ready("vid1", 4);             // line 2: 3.5–6
    await page.keyboard.press("d");
    await eventually(async () => Math.abs((await time(page)) - 6.5) < 0.3, 3000, "next line");
    await page.keyboard.press("a");
    await eventually(async () => Math.abs((await time(page)) - 3.5) < 0.3, 3000, "previous line");
    await seek(page, 5);
    await page.keyboard.press("r");
    await eventually(async () => Math.abs((await time(page)) - 3.5) < 0.6, 3000, "replay from the line's start");
    expect(await page.evaluate(() => document.querySelector("video")!.paused)).toBe(false);
  });

  test("q turns on auto-pause, which stops at the end of each line", async () => {
    const page = await ready("vid1", 1);
    await page.keyboard.press("q");
    await eventually(async () => ((await ctx.bg<{ youtube: { autoPause: boolean } }>({ type: "__getSettings" })).youtube.autoPause), 3000, "setting saved");
    await seek(page, 1.5, true);
    await eventually(async () => page.evaluate(() => document.querySelector("video")!.paused), 5000, "paused");
    const t = await time(page);
    expect(t).toBeGreaterThan(2.7);
    expect(t).toBeLessThan(3.3);
    expect((await subs(page))!.line).toBe("我想你们在家里学习中文。");   // still showing the line it paused on
  });

  test("e cycles the translation: shown, blurred, hidden", async () => {
    const page = await ready("vid1", 1);
    const mode = () => page.evaluate(() => (document.querySelector("[data-glean-subs]") as HTMLElement).dataset.mode);
    expect(await mode()).toBe("shown");
    await page.keyboard.press("e");
    await eventually(async () => (await mode()) === "blurred", 3000, "blurred");
    await page.keyboard.press("e");
    await eventually(async () => (await mode()) === "hidden", 3000, "hidden");
    expect(await page.evaluate(() => (document.querySelector("[data-glean-translation]") as HTMLElement).checkVisibility())).toBe(false);
  });

  test("keys do nothing while typing a comment", async () => {
    const page = await ready("vid1", 4);
    await page.click("#comment-box");
    await page.keyboard.type("dq");
    await sleep(500);
    expect(Math.abs((await time(page)) - 4)).toBeLessThan(0.3);
    expect(await page.$eval("#comment-box", (e) => (e as HTMLTextAreaElement).value)).toBe("dq");
  });

  test("only lines with unknown words, when asked", async () => {
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 我: "known", 想: "known", 你们: "known", 在: "known", 家里: "known", 学习: "known", 中文: "known" } });
    await ctx.bg({ type: "__saveSettings", patch: { youtube: { showSubs: "unknown" } } });
    const page = await watch("vid1");
    await seek(page, 1);
    const lineVisible = () => page.evaluate(() => (document.querySelector("[data-glean-line]") as HTMLElement | null)?.checkVisibility({ visibilityProperty: true }) ?? null);
    await eventually(async () => (await rangesIn(page, "glean-known")).includes("学习"), 8000, "line analysed");
    expect(await lineVisible()).toBe(false);
    await seek(page, 4);
    await eventually(async () => (await rangesIn(page, "glean-unknown")).includes("天气"), 5000, "line 2 analysed");
    expect(await lineVisible()).toBe(true);
  });
});
