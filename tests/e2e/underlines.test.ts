import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { colorBelow, eventually, highlightInside, rangesIn, sleep } from "./page-helpers";

const RED = "#f38ba8";
const EMPTY = { format: "glean-statuses", version: 1, statuses: [] };

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => { await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" }); });

  // Hidden tabs are painted when shown (Chromium runs no IntersectionObserver callbacks for them).
  const painted = async (page: Awaited<ReturnType<Launched["open"]>>, word: string) => {
    await page.bringToFront();
    await eventually(async () => (await rangesIn(page, "glean-unknown")).includes(word), 5000, `${word} underlined`);
  };

  test("zh page painted", async () => {
    const page = await ctx.open(server.url("zh-simple.html"));
    await painted(page, "学习");
    expect(await page.evaluate(() => document.documentElement.dataset.gleanLang)).toBe("zh");
    expect(await colorBelow(page, "#s1", "学习", RED)).toBe(true);
    expect(await rangesIn(page, "glean-unknown")).not.toContain("。");
  });

  test("status change repaints every open tab", async () => {
    const a = await ctx.open(server.url("zh-simple.html"));
    const b = await ctx.open(server.url("zh-simple.html"));
    await painted(a, "学习");
    await painted(b, "学习");
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 学习: "known" } });
    for (const p of [a, b]) {
      await eventually(async () => !(await rangesIn(p, "glean-unknown")).includes("学习"), 2000, "学习 repainted");
    }
    expect(await colorBelow(a, "#s1", "学习", RED)).toBe(false);
  });

  test("traditional text is keyed by simplified", async () => {
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 学习: "learning" } });
    const page = await ctx.open(server.url("zh-traditional.html"));
    await eventually(async () => (await rangesIn(page, "glean-learning")).includes("學習"), 5000, "學習 learning");
    expect(await rangesIn(page, "glean-unknown")).not.toContain("學習");
  });

  test("english page untouched", async () => {
    const before = (await ctx.bg<{ analyze: number }>({ type: "stats" })).analyze;
    const page = await ctx.open(server.url("english.html"));
    await sleep(3000);
    expect(await page.evaluate(() => document.documentElement.dataset.gleanLang ?? null)).toBeNull();
    expect(await page.evaluate(() => CSS.highlights.size)).toBe(0);
    expect(await page.evaluate(() => document.querySelectorAll("[data-glean-ui]").length)).toBe(0);
    expect((await ctx.bg<{ analyze: number }>({ type: "stats" })).analyze).toBe(before);
  });

  test("long page stays responsive", async () => {
    const page = await ctx.open(server.url("long.html"));
    await eventually(async () => (await rangesIn(page, "glean-unknown")).length > 50, 2000, "visible text painted");
    await sleep(8000);
    const gap = await page.evaluate(() => (window as unknown as { __maxGap: number }).__maxGap);
    expect(gap).toBeLessThan(250);
  });

  test("replaced nodes repainted", async () => {
    const errors: string[] = [];
    const page = await ctx.browser.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(server.url("dynamic.html"));
    await painted(page, "学习");
    await page.waitForFunction(() => (window as unknown as { __replaced: boolean }).__replaced);
    await eventually(async () => page.evaluate(() => {
      const h = CSS.highlights.get("glean-unknown");
      const p = document.querySelector("#a")!.firstChild!;
      return !!h && Array.from(h as Iterable<AbstractRange>).some((r) => r.startContainer === p);
    }), 3000, "new nodes painted");
    expect(await page.evaluate(() => Array.from(CSS.highlights.get("glean-unknown") as Iterable<AbstractRange>)
      .every((r) => r.startContainer.isConnected))).toBe(true);
    expect(errors).toEqual([]);
  });

  test("editables untouched", async () => {
    const page = await ctx.open(server.url("editables.html"));
    await painted(page, "学习");
    for (const sel of ["#in", "#ta", "#ce", "#code"]) {
      expect(await highlightInside(page, "glean-unknown", sel), sel).toBe(false);
    }
    await page.click("#ce");
    await page.evaluate(() => { const ce = document.querySelector("#ce")!; ce.textContent = ""; });
    await page.type("#ce", "你好");
    await sleep(1500);
    expect(await page.evaluate(() => document.querySelector("#ce")!.textContent)).toBe("你好");
    expect(await highlightInside(page, "glean-unknown", "#ce")).toBe(false);
  });

  test.runIf(name === "chromium")("survives service worker stop", async () => {
    const page = await ctx.open(server.url("zh-simple.html"));
    await painted(page, "学习");
    const sw = await ctx.browser.waitForTarget((t) => t.type() === "service_worker");
    await (await sw.worker())!.close();   // what Chromium does to idle extension workers
    expect((await ctx.bg<{ analyze: number }>({ type: "stats" })).analyze).toBe(0);   // a fresh worker answered
    await sleep(500);
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 学习: "known" } });
    await eventually(async () => !(await rangesIn(page, "glean-unknown")).includes("学习"), 3000, "repainted after restart");
  });
});
