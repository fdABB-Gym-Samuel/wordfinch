import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { colorIn, eventually, rangesIn, sleep, wordCenter } from "./page-helpers";

const EMPTY = { format: "glean-statuses", version: 1, statuses: [] };
const PEACH = "#fab387";
const OFF = { readings: { ruby: "off", colors: "off" }, statusColors: { unknown: "#f38ba8", learning: "#f9e2af", tracked: "#cba6f7" } };

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => {
    await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" });
    await ctx.bg({ type: "__saveSettings", patch: OFF });
  });

  const settings = (patch: unknown) => ctx.bg({ type: "__saveSettings", patch });
  const ready = async (file: string) => {
    const page = await ctx.open(server.url(file));
    await eventually(async () => (await rangesIn(page, "glean-unknown")).includes("学习"), 5000, "page painted");
    return page;
  };
  const rts = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll("rt"), (r) => r.textContent));

  test("reading colours always", async () => {
    const page = await ready("zh-simple.html");
    await settings({ readings: { colors: "always" } });
    await eventually(async () => (await rangesIn(page, "glean-class-2")).includes("学"), 3000, "学 in class 2");
    expect(await colorIn(page, "#s1", "学", PEACH)).toBe(true);
  });

  test("reading colours on hover", async () => {
    const page = await ready("zh-simple.html");
    await settings({ readings: { colors: "hover" } });
    await sleep(500);
    expect(await rangesIn(page, "glean-class-2")).toEqual([]);
    const c = await wordCenter(page, "#s1", "学习");
    await page.mouse.move(c.x, c.y);
    await eventually(async () => (await rangesIn(page, "glean-class-2")).includes("学"), 2000, "hover colours");
    await page.mouse.move(5, 400);
    await eventually(async () => (await rangesIn(page, "glean-class-2")).length === 0, 2000, "hover colours cleared");
  });

  test("ruby for unknown words only", async () => {
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 我: "known" } });
    const page = await ready("zh-simple.html");
    await settings({ readings: { ruby: "unknown" } });
    await eventually(async () => (await rts(page)).includes("xuéxí"), 3000, "ruby shown");
    expect(await rts(page)).not.toContain("wǒ");
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 学习: "known" } });
    await eventually(async () => !(await rts(page)).includes("xuéxí"), 3000, "ruby of known word removed");
    await eventually(async () => (await rts(page)).some((r) => /zhōngwén/i.test(r ?? "")), 3000, "other unknown words keep ruby");
    expect(await rts(page)).not.toContain("xuéxí");
    // ruby text is still underlined by status
    await eventually(async () => (await rangesIn(page, "glean-unknown")).includes("中文"), 3000, "underline inside ruby");
  });

  test("ruby already on when the page loads", async () => {
    await settings({ readings: { ruby: "all" } });
    const page = await ctx.open(server.url("zh-simple.html"));
    await eventually(async () => (await rts(page)).includes("xuéxí"), 3000, "ruby on load");
  });

  test("ruby off restores the page exactly", async () => {
    const page = await ready("zh-simple.html");
    const before = await page.evaluate(() => document.body.innerHTML);
    await settings({ readings: { ruby: "all" } });
    await eventually(async () => (await rts(page)).includes("xuéxí"), 3000, "ruby shown");
    await settings({ readings: { ruby: "off" } });
    await eventually(async () => (await rts(page)).length === 0, 3000, "ruby removed");
    expect(await page.evaluate(() => document.body.innerHTML)).toBe(before);
  });

  test("ruby off after the page re-rendered", async () => {
    const errors: string[] = [];
    const page = await ctx.browser.newPage();
    page.on("pageerror", (e) => errors.push(String(e)));
    await settings({ readings: { ruby: "all" } });
    await page.goto(server.url("dynamic.html"));
    await page.waitForFunction(() => (window as unknown as { __replaced: boolean }).__replaced);
    await eventually(async () => (await rts(page)).includes("xuéxí"), 3000, "ruby on new nodes");
    await settings({ readings: { ruby: "off" } });
    await eventually(async () => (await rts(page)).length === 0, 3000, "ruby removed");
    expect(await page.evaluate(() => document.querySelector("#a")!.textContent)).toBe("我想你们在家里学习中文。");
    expect(errors).toEqual([]);
  });

  test("underlines don't move anything", async () => {
    const page = await ready("zh-simple.html");
    const boxes = () => page.evaluate(() => Array.from(document.querySelectorAll("p, a"), (e) => JSON.stringify(e.getBoundingClientRect())));
    const on = await boxes();
    await settings({ statusColors: { unknown: null, learning: null, tracked: null } });
    await sleep(500);
    expect(await boxes()).toEqual(on);
  });
});
