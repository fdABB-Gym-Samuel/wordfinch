import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { PNG } from "pngjs";
import { colorBelow, eventually, highlightInside, rangesIn, sleep, wordRect } from "./page-helpers";

const RED = "#E66B9D";   // the default underline for unknown words (Finch theme)
const EMPTY = { format: "wordfinch-statuses", version: 1, statuses: [] };

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => { await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" }); });

  // Hidden tabs are painted when shown (Chromium runs no IntersectionObserver callbacks for them).
  const painted = async (page: Awaited<ReturnType<Launched["open"]>>, word: string) => {
    await page.bringToFront();
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes(word), 5000, `${word} underlined`);
  };

  test("zh page painted", async () => {
    const page = await ctx.open(server.url("zh-simple.html"));
    await painted(page, "学习");
    expect(await page.evaluate(() => document.documentElement.dataset.wordfinchLang)).toBe("zh");
    expect(await colorBelow(page, "#s1", "学习", RED)).toBe(true);
    expect(await rangesIn(page, "wordfinch-unknown")).not.toContain("。");
  });

  test("each word gets its own underline", async () => {
    const page = await ctx.open(server.url("zh-simple.html"));
    await painted(page, "学习");
    // 学习 and 中文 are neighbours and both unknown: their underlines must not run together
    const a = await wordRect(page, "#s1", "学习");
    const x = Math.round(a.x + a.width);
    const png = PNG.sync.read(Buffer.from(await page.screenshot({ clip: { x: x - 1, y: Math.floor(a.y + a.height) - 6, width: 2, height: 14 }, type: "png" })));
    let red = 0;
    for (let i = 0; i < png.data.length; i += 4) if (Math.abs(png.data[i] - 0xf3) + Math.abs(png.data[i + 1] - 0x8b) + Math.abs(png.data[i + 2] - 0xa8) < 40) red++;
    expect(red).toBe(0);
    expect(await colorBelow(page, "#s1", "中文", RED)).toBe(true);
  });

  test("status change repaints every open tab", async () => {
    const a = await ctx.open(server.url("zh-simple.html"));
    const b = await ctx.open(server.url("zh-simple.html"));
    await painted(a, "学习");
    await painted(b, "学习");
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 学习: "known" } });
    for (const p of [a, b]) {
      await eventually(async () => !(await rangesIn(p, "wordfinch-unknown")).includes("学习"), 2000, "学习 repainted");
    }
    expect(await colorBelow(a, "#s1", "学习", RED)).toBe(false);
  });

  test("traditional text is keyed by simplified", async () => {
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 学习: "learning" } });
    const page = await ctx.open(server.url("zh-traditional.html"));
    await eventually(async () => (await rangesIn(page, "wordfinch-learning")).includes("學習"), 5000, "學習 learning");
    expect(await rangesIn(page, "wordfinch-unknown")).not.toContain("學習");
  });

  test("english page untouched", async () => {
    const before = (await ctx.bg<{ analyze: number }>({ type: "stats" })).analyze;
    const page = await ctx.open(server.url("english.html"));
    await sleep(3000);
    expect(await page.evaluate(() => document.documentElement.dataset.wordfinchLang ?? null)).toBeNull();
    expect(await page.evaluate(() => document.querySelectorAll("wordfinch-word").length)).toBe(0);
    expect(await page.evaluate(() => document.querySelectorAll("[data-wordfinch-ui]").length)).toBe(0);
    expect((await ctx.bg<{ analyze: number }>({ type: "stats" })).analyze).toBe(before);
  });

  test("long page stays responsive", async () => {
    const page = await ctx.open(server.url("long.html"));
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).length > 50, 2000, "visible text painted");
    expect(await page.evaluate(() => document.querySelectorAll("wordfinch-word").length)).toBeLessThan(20000);   // only near the screen
    await sleep(8000);
    const gap = await page.evaluate(() => (window as unknown as { __maxGap: number }).__maxGap);
    expect(gap).toBeLessThan(250);
  });

  test("replaced nodes repainted, without duplicate text", async () => {
    const errors: string[] = [];
    const page = await ctx.browser.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(server.url("dynamic.html"));
    await painted(page, "学习");
    await page.waitForFunction(() => (window as unknown as { __replaced: boolean }).__replaced);
    await eventually(async () => page.evaluate(() => !!document.querySelector("#a wordfinch-word")), 3000, "new text wrapped");
    expect(await page.evaluate(() => document.querySelector("#a")!.textContent)).toBe("我想你们在家里学习中文。");
    expect(errors).toEqual([]);
  });

  test("a page updating its own text node is followed", async () => {
    const page = await ctx.open(server.url("live.html"));
    await painted(page, "学习");
    await page.evaluate(() => {
      // like React updating a text node in place: the page still holds its original node
      const t = document.querySelector("#b")!.childNodes;
      const original = Array.from(t).find((n) => n.nodeType === Node.TEXT_NODE && !(n as Text).parentElement!.closest("wordfinch-word")) as Text;
      (window as unknown as { __t: Text }).__t = original;
      original.data = "今天天气很好";
    });
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("天气"), 3000, "new text wrapped");
    expect(await page.evaluate(() => document.querySelector("#b")!.textContent)).toBe("今天天气很好");
    await page.evaluate(() => (window as unknown as { __t: Text }).__t.remove());   // and removing it
    await eventually(async () => page.evaluate(() => document.querySelector("#b")!.textContent === ""), 3000, "removed with it");
  });

  test("editables untouched", async () => {
    const page = await ctx.open(server.url("editables.html"));
    await painted(page, "学习");
    for (const sel of ["#in", "#ta", "#ce", "#code"]) {
      expect(await highlightInside(page, "wordfinch-unknown", sel), sel).toBe(false);
    }
    await page.click("#ce");
    await page.evaluate(() => { const ce = document.querySelector("#ce")!; ce.textContent = ""; });
    await page.type("#ce", "你好");
    await sleep(1500);
    expect(await page.evaluate(() => document.querySelector("#ce")!.textContent)).toBe("你好");
    expect(await highlightInside(page, "wordfinch-unknown", "#ce")).toBe(false);
  });

  test.runIf(name === "chromium")("survives service worker stop", async () => {
    const page = await ctx.open(server.url("zh-simple.html"));
    await painted(page, "学习");
    const sw = await ctx.browser.waitForTarget((t) => t.type() === "service_worker");
    await (await sw.worker())!.close();   // what Chromium does to idle extension workers
    await sleep(300);
    expect((await ctx.bg<{ analyze: number }>({ type: "stats" })).analyze).toBe(0);   // a fresh worker answered
    await sleep(500);
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 学习: "known" } });
    await eventually(async () => !(await rangesIn(page, "wordfinch-unknown")).includes("学习"), 3000, "repainted after restart");
  });
});
