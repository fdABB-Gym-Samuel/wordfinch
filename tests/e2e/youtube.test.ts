import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, relay, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, popupText, rangesIn, seek, sleep, subs, wordCenter } from "./page-helpers";

const EMPTY = { format: "wordfinch-statuses", version: 1, statuses: [] };

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => {
    await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" });
    await ctx.bg({ type: "__saveSettings", patch: { video: { translation: "en", translationMode: "shown", autoPause: false, showSubs: "always" } } });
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
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 5000, "words underlined");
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
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 8000, "words underlined");
    const c = await wordCenter(page, "[data-wordfinch-line]", "学习");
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

  test("a, d and r move between lines, starting each a little before it (0.3 s)", async () => {
    const page = await ready("vid1", 4);             // line 2: 3.5–6
    await page.keyboard.press("d");
    await eventually(async () => Math.abs((await time(page)) - 6.2) < 0.2, 3000, "next line");
    await page.keyboard.press("a");                  // still counts as on line 3 (just before it)
    await eventually(async () => Math.abs((await time(page)) - 3.2) < 0.2, 3000, "previous line");
    await seek(page, 5);
    await page.keyboard.press("r");
    await eventually(async () => Math.abs((await time(page)) - 3.2) < 0.5, 3000, "replay from just before the line's start");
    expect(await page.evaluate(() => document.querySelector("video")!.paused)).toBe(false);
  });

  test("q turns on auto-pause, which stops at the end of each line", async () => {
    const page = await ready("vid1", 1);
    await page.keyboard.press("q");
    await eventually(async () => ((await ctx.bg<{ video: { autoPause: boolean } }>({ type: "__getSettings" })).video.autoPause), 3000, "setting saved");
    await seek(page, 1.5, true);
    await eventually(async () => page.evaluate(() => document.querySelector("video")!.paused), 5000, "paused");
    const t = await time(page);
    expect(t).toBeGreaterThan(2.7);
    expect(t).toBeLessThan(3.3);
    expect((await subs(page))!.line).toBe("我想你们在家里学习中文。");   // still showing the line it paused on
  });

  test("e cycles the translation: shown, blurred, hidden", async () => {
    const page = await ready("vid1", 1);
    const mode = () => page.evaluate(() => (document.querySelector("[data-wordfinch-subs]") as HTMLElement).dataset.mode);
    await eventually(async () => (await mode()) === "shown", 3000, "starts shown");   // settings may still be applying
    await page.keyboard.press("e");
    await eventually(async () => (await mode()) === "blurred", 3000, "blurred");
    await page.keyboard.press("e");
    await eventually(async () => (await mode()) === "hidden", 3000, "hidden");
    expect(await page.evaluate(() => (document.querySelector("[data-wordfinch-translation]") as HTMLElement).checkVisibility())).toBe(false);
    // let the saves land before the next test resets the settings
    await eventually(async () => (await ctx.bg<{ video: { translationMode: string } }>({ type: "__getSettings" })).video.translationMode === "hidden", 3000, "saved");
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
    await ctx.bg({ type: "__saveSettings", patch: { video: { showSubs: "unknown" } } });
    const page = await watch("vid1");
    await seek(page, 1);
    const lineVisible = () => page.evaluate(() => (document.querySelector("[data-wordfinch-line]") as HTMLElement | null)?.checkVisibility({ visibilityProperty: true }) ?? null);
    // the subtitle line's own words (the transcript has the same words)
    const inLine = (word: string, status: string) => page.evaluate((w, st) => Array.from(document.querySelectorAll("[data-wordfinch-line] wordfinch-word"))
      .some((e) => e.textContent === w && (e as HTMLElement).dataset.wordfinchStatus === st), word, status);
    await eventually(() => inLine("学习", "known"), 8000, "line analysed");
    expect(await lineVisible()).toBe(false);
    await seek(page, 4);
    await eventually(() => inLine("天气", "unknown"), 5000, "line 2 analysed");
    expect(await lineVisible()).toBe(true);
  });

  const transcript = (p: Page) => p.evaluate(() => {
    const panel = document.querySelector("#secondary [data-wordfinch-transcript]");
    if (!panel) return null;
    const lineText = (li: Element) => {
      let out = "";
      const el = li.querySelector("[data-wordfinch-text]")!;
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (!n.parentElement?.closest("rt")) out += (n as Text).data;
      return out;
    };
    return {
      score: (panel.querySelector("[data-wordfinch-score]") as HTMLElement).innerText,
      lines: Array.from(panel.querySelectorAll("li"), lineText),
      current: Array.from(panel.querySelectorAll("li")).findIndex((li) => li.hasAttribute("data-current")),
    };
  });

  test("the transcript lists the lines with the video's score", async () => {
    const page = await watch("vid1");
    await eventually(async () => (await transcript(page))?.lines.length === 4, 8000, "transcript");
    expect((await transcript(page))!.lines[2]).toBe("我们去公园散步吧。");
    await eventually(async () => /\b0%/.test((await transcript(page))!.score), 3000, "score 0%");
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 我: "known", 想: "known", 你们: "known" } });
    await eventually(async () => !/\b0%/.test((await transcript(page))!.score), 3000, "score updated");
    const pct = Number(/(\d+)%/.exec((await transcript(page))!.score)![1]);
    expect(pct).toBeGreaterThan(0);
    expect((await relay<{ percent: number }>(page, { type: "__score" })).percent).toBe(pct);   // the toolbar shows the video's
  });

  test("clicking a line's time seeks there; the current line is marked", async () => {
    const page = await watch("vid1");
    await eventually(async () => (await transcript(page))?.lines.length === 4, 8000, "transcript");
    await page.evaluate(() => (document.querySelectorAll("#secondary [data-wordfinch-transcript] li [data-wordfinch-time]")[2] as HTMLElement).click());
    await eventually(async () => Math.abs((await time(page)) - 6.5) < 0.3, 3000, "seeked");
    await eventually(async () => (await transcript(page))!.current === 2, 3000, "current line");
  });

  test("no transcript without Chinese subtitles", async () => {
    const page = await watch("none");
    await sleep(3000);
    expect(await transcript(page)).toBeNull();
  });

  // ----- from the final review -----

  test("saving from a playing video: after the popup closes it plays on", async () => {
    const page = await watch("vid1");
    await seek(page, 3.6, true);
    await eventually(async () => page.evaluate(() => Array.from(document.querySelectorAll("[data-wordfinch-line] wordfinch-word")).some((w) => w.textContent === "天气")), 8000, "words");
    const c = await wordCenter(page, "[data-wordfinch-line]", "天气");
    await page.mouse.click(c.x, c.y);
    await eventually(async () => (await popupText(page))?.includes("tiānqì") ?? false, 3000, "popup");
    await page.keyboard.press("s");
    await eventually(async () => /saved\./i.test((await popupText(page)) ?? ""), 15_000, "saved");
    await page.keyboard.press("Escape");
    await eventually(async () => page.evaluate(() => !document.querySelector("video")!.paused), 3000, "playing again");
  });

  test("two videos with the same subtitle language, one after the other", async () => {
    const page = await watch("vid1");
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 8000, "vid1");
    await page.evaluate(() => (window as unknown as { __navigate(v: string): void }).__navigate("vid3"));
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "他每天早上六点起床。", 8000, "vid3");
  });

  test("navigation without YouTube's navigation events (mobile) is noticed", async () => {
    const page = await watch("vid1");
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 8000, "vid1");
    await page.evaluate(() => (window as unknown as { __navigate(v: string, o: object): void }).__navigate("vid2", { silent: true }));
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "发展中国家的经济正在快速增长。", 8000, "vid2");
  });

  test("ads: no subtitles, no study keys, no auto-pause", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: true } } });
    const page = await ready("vid1", 1);
    await page.evaluate(() => (window as unknown as { __ad(on: boolean): void }).__ad(true));
    await seek(page, 2.5, true);
    await eventually(async () => (await subs(page))?.line === "", 3000, "no line during the ad");
    await page.keyboard.press("d");
    await sleep(1500);   // plays past 3.0, a line end
    expect(await page.evaluate(() => document.querySelector("video")!.paused)).toBe(false);
    expect(await time(page)).toBeGreaterThan(3);
    expect(await time(page)).toBeLessThan(6.4);   // "d" didn't jump to the next line
    await page.evaluate(() => (window as unknown as { __ad(on: boolean): void }).__ad(false));
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 3000, "lines back after the ad");
  });

  test("YouTube's own caption setting is put back", async () => {
    const page = await watch("vid1");   // the fake player starts with captions off
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 8000, "line");
    await eventually(async () => page.evaluate(() => (window as unknown as { __captions: unknown }).__captions === null), 3000, "captions off again");
  });

  test("the popup shows in fullscreen", async () => {
    const page = await watch("vid1");
    await seek(page, 1);
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 8000, "words");
    await page.click("#secondary");
    await page.evaluate(() => document.querySelector("#movie_player")!.requestFullscreen());
    await eventually(async () => page.evaluate(() => !!document.fullscreenElement), 3000, "fullscreen");
    await sleep(500);
    const c = await wordCenter(page, "[data-wordfinch-line]", "学习");
    await page.mouse.click(c.x, c.y);
    await eventually(async () => (await popupText(page))?.includes("xuéxí") ?? false, 3000, "popup");
    expect(await page.evaluate(() => document.fullscreenElement!.contains(document.querySelector("wordfinch-ui")))).toBe(true);
    await page.evaluate(() => document.exitFullscreen());
  });

  test("the toolbar says when a video has no Chinese subtitles", async () => {
    const page = await watch("none");
    await sleep(2500);
    const tabId = await relay<number>(page, { type: "__tabId" });
    const tb = await ctx.extensionPage(`popup.html?tab=${tabId}`);
    await tb.waitForSelector("main[data-loaded]");
    await eventually(async () => /no subtitles in a language you learn/i.test(await tb.evaluate(() => document.body.innerText)), 3000, "notice");
    await tb.close();
  });

  test("the YouTube settings are on the settings page", async () => {
    const opts = await ctx.extensionPage("options.html");
    await opts.waitForSelector("[data-setting='video.showSubs']");
    await opts.$eval("[data-setting='video.showSubs']", (e) => {
      const el = e as HTMLSelectElement;
      el.value = "unknown";
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await eventually(async () => (await ctx.bg<{ video: { showSubs: string } }>({ type: "__getSettings" })).video.showSubs === "unknown", 3000, "saved");
    for (const key of ["video.enabled", "video.translation", "video.translationMode", "video.autoPause"]) {
      expect(await opts.$(`[data-setting='${key}']`), key).not.toBeNull();
    }
    await opts.close();
  });

  test("the transcript waits for YouTube's right column", async () => {
    const page = await ctx.open(server.url("youtube.html?v=vid1&late=1"));
    opened.push(page);
    await eventually(async () => (await transcript(page))?.lines.length === 4, 10_000, "transcript after the column appears");
  });

  test("the popup has a close button, and a click outside it only closes it", async () => {
    const page = await watch("vid1");
    await seek(page, 1, true);
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 8000, "words");
    const c = await wordCenter(page, "[data-wordfinch-line]", "学习");
    await page.mouse.click(c.x, c.y);
    await eventually(async () => (await popupText(page))?.includes("xuéxí") ?? false, 3000, "popup");
    await page.evaluate(() => document.querySelector("wordfinch-ui")!.shadowRoot!.querySelector<HTMLElement>("[data-close]")!.click());
    await eventually(async () => (await popupText(page)) === null, 2000, "closed by the button");
    await eventually(async () => page.evaluate(() => !document.querySelector("video")!.paused), 2000, "playing again");
    // open it again, then click the video beside it: the popup closes and the video plays on (the player doesn't toggle)
    await page.mouse.click(c.x, c.y);
    await eventually(async () => (await popupText(page))?.includes("xuéxí") ?? false, 3000, "popup again");
    await page.mouse.click(60, 60);   // top-left of the player
    await eventually(async () => (await popupText(page)) === null, 2000, "closed by clicking outside");
    await sleep(500);
    expect(await page.evaluate(() => document.querySelector("video")!.paused)).toBe(false);
  });

  test("the transcript uses YouTube's theme colours (dark theme)", async () => {
    const page = await ctx.open(server.url("youtube.html?v=vid1&dark=1"));
    opened.push(page);
    await eventually(async () => (await transcript(page))?.lines.length === 4, 8000, "transcript");
    const color = await page.evaluate(() => getComputedStyle(document.querySelector("[data-wordfinch-transcript] li [data-wordfinch-text]")!).color);
    const [r, g, b] = color.match(/\d+/g)!.map(Number);
    expect(r + g + b, color).toBeGreaterThan(600);   // light text on the dark page
  });

  test("drag the subtitles anywhere on the video; the place is remembered", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { position: null } } });
    const page = await watch("vid1");
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 8000, "line");
    const box = () => page.evaluate(() => {
      const b = document.querySelector("[data-wordfinch-subs]")!.getBoundingClientRect();
      const p = document.querySelector("#movie_player")!.getBoundingClientRect();
      return { top: b.top - p.top, left: b.left - p.left, bottom: p.bottom - b.bottom };
    });
    const before = await box();
    await page.hover("[data-wordfinch-line]");
    const grip = await page.evaluate(() => {
      const g = document.querySelector("[data-wordfinch-grip]")!.getBoundingClientRect();
      return { x: g.x + g.width / 2, y: g.y + g.height / 2 };
    });
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    await page.mouse.move(grip.x - 100, grip.y - 200, { steps: 8 });
    await page.mouse.up();
    const after = await box();
    expect(after.top).toBeLessThan(before.top - 150);
    expect(after.top).toBeGreaterThanOrEqual(0);   // still inside the video
    await eventually(async () => (await ctx.bg<{ video: { position: unknown } }>({ type: "__getSettings" })).video.position !== null, 3000, "remembered");
    const again = await watch("vid1");
    await seek(again, 1);
    await eventually(async () => (await subs(again))?.line === "我想你们在家里学习中文。", 8000, "line");
    const there = await again.evaluate(() => document.querySelector("[data-wordfinch-subs]")!.getBoundingClientRect().top - document.querySelector("#movie_player")!.getBoundingClientRect().top);
    expect(Math.abs(there - after.top)).toBeLessThan(20);
    await ctx.bg({ type: "__saveSettings", patch: { video: { position: null } } });
  });

  test("h hides wordfinch's subtitles for this video only", async () => {
    const page = await ready("vid1", 1);
    await page.keyboard.press("h");
    await eventually(async () => (await subs(page))?.visible === false, 2000, "hidden");
    await page.evaluate(() => (window as unknown as { __navigate(v: string): void }).__navigate("vid2"));
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "发展中国家的经济正在快速增长。" && (await subs(page))!.visible, 8000, "shown on the next video");
  });

  test("the transcript header can hide the subtitles too", async () => {
    const page = await watch("vid1");
    await seek(page, 1);
    await eventually(async () => (await transcript(page))?.lines.length === 4, 8000, "transcript");
    await page.evaluate(() => document.querySelector<HTMLButtonElement>("[data-wordfinch-transcript] [data-wordfinch-hide-subs]")!.click());
    await eventually(async () => (await subs(page))?.visible === false, 2000, "hidden");
  });

  test.runIf(!!process.env.WORDFINCH_MT_DIR)("when YouTube won't translate, the lines are translated in the browser", async () => {
    await ctx.bg({ type: "__mtBase", value: { records: server.url("mt/records"), attachments: server.url("mt/att/") } });
    const page = await ctx.open(server.url("youtube.html?v=vid2&notl=1"));
    opened.push(page);
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "发展中国家的经济正在快速增长。", 8000, "line");
    await eventually(async () => /develop/i.test((await subs(page))?.translation ?? ""), 90_000, "translated in the browser");
    await eventually(async () => (await transcript(page))?.lines.length === 2, 3000, "transcript");
    expect(await page.evaluate(() => Array.from(document.querySelectorAll("[data-wordfinch-transcript] .wordfinch-tr"), (e) => e.textContent ?? "")
      .every((t) => t.length > 3))).toBe(true);
    await ctx.bg({ type: "__mtBase", value: null });
  }, 120_000);

  test("a new line shows its words and pinyin at once", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { readings: { ruby: "all" } } });
    const page = await watch("vid1");
    await seek(page, 1);
    await eventually(async () => /understood/.test((await transcript(page))?.score ?? ""), 8000, "lines analysed");
    // watch the line: when its new text lands, are the word elements (with pinyin) already there?
    await page.evaluate(() => {
      const w = window as unknown as { __firstLook: { words: boolean; rt: boolean } | null };
      w.__firstLook = null;
      const line = document.querySelector("[data-wordfinch-line]")!;
      const mo = new MutationObserver(() => {
        let text = "";   // the line's own text, without pinyin
        const tw = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        for (let n = tw.nextNode(); n; n = tw.nextNode()) if (!n.parentElement?.closest("rt")) text += (n as Text).data;
        if (w.__firstLook || !text.includes("天气")) return;
        w.__firstLook = { words: !!line.querySelector("wordfinch-word"), rt: !!line.querySelector("rt") };
        mo.disconnect();
      });
      mo.observe(line, { childList: true, subtree: true, characterData: true });
    });
    await seek(page, 4);
    await eventually(async () => page.evaluate(() => !!(window as unknown as { __firstLook: unknown }).__firstLook), 3000, "line changed");
    expect(await page.evaluate(() => (window as unknown as { __firstLook: unknown }).__firstLook)).toEqual({ words: true, rt: true });
    await ctx.bg({ type: "__saveSettings", patch: { readings: { ruby: "off" } } });
  });

  test("a key doesn't change a setting your system configuration locks", async () => {
    await ctx.bg({ type: "__managedStub", value: { video: { translationMode: "blurred" } } });
    try {
      const page = await ready("vid1", 1);
      const mode = () => page.evaluate(() => (document.querySelector("[data-wordfinch-subs]") as HTMLElement).dataset.mode);
      await eventually(async () => (await mode()) === "blurred", 3000, "the policy's mode");
      await page.keyboard.press("e");
      await eventually(async () => /system configuration/i.test(await page.evaluate(() => document.querySelector("[data-wordfinch-toast]")?.textContent ?? "")), 2000, "says why");
      await new Promise((r) => setTimeout(r, 800));
      expect(await mode()).toBe("blurred");
    } finally {
      await ctx.bg({ type: "__managedStub", value: null });
    }
  });

  test("a player that takes long to describe the video (a pre-roll ad): Wordfinch keeps trying, no reload needed", async () => {
    const page = await ctx.open(server.url("youtube.html?v=vid1&slow=12000"));
    opened.push(page);
    await page.waitForFunction(() => (document.querySelector("video") as HTMLVideoElement).readyState >= 1);
    await seek(page, 1);
    await eventually(async () => (await subs(page))?.line === "我想你们在家里学习中文。", 40_000, "subtitles once the player is ready");
  }, 70_000);

  test("keys of your own: the chosen one works, the default one is left to the page", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { keys: { next: "j" } } });
    try {
      const page = await ready("vid1", 4);             // line 2: 3.5–6
      await page.keyboard.press("d");
      await sleep(600);
      expect(await time(page)).toBeLessThan(6);       // d is the page's again
      await page.keyboard.press("j");
      await eventually(async () => Math.abs((await time(page)) - 6.2) < 0.2, 3000, "next line with j");
    } finally {
      await ctx.bg({ type: "__saveSettings", patch: { keys: { next: "d" } } });
    }
  });
});
