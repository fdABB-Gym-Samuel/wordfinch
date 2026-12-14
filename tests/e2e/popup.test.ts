import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, popupStyle, popupText, rangesIn, sleep, wordCenter } from "./page-helpers";

const EMPTY = { format: "glean-statuses", version: 1, statuses: [] };

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => { await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" }); });

  const ready = async (file: string) => {
    const page = await ctx.open(server.url(file));
    await eventually(async () => (await rangesIn(page, "glean-unknown")).includes("学习"), 5000, "page painted");
    return page;
  };
  const shown = (page: Page, text: string) =>
    eventually(async () => (await popupText(page))?.includes(text) ?? false, 3000, `popup with ${text}`);

  test("shift-hover opens the popup", async () => {
    const page = await ready("zh-simple.html");
    const c = await wordCenter(page, "#s1", "学习");
    await page.mouse.move(c.x, c.y);
    await sleep(300);
    expect(await popupText(page)).toBeNull();          // no modifier: nothing
    await page.keyboard.down("Shift");
    await page.mouse.move(c.x + 1, c.y);
    await shown(page, "学习");
    await page.keyboard.up("Shift");
    const text = (await popupText(page))!;
    expect(text).toContain("xuéxí");
    expect(text).toMatch(/learn/);
    expect(text).toContain("我想你们在家里学习中文");   // the sentence
  });

  test("click opens; clicking a link still navigates", async () => {
    const page = await ready("zh-simple.html");
    const c = await wordCenter(page, "#s1", "学习");
    await page.mouse.click(c.x, c.y);
    await shown(page, "学习");
    await page.keyboard.press("Escape");
    await eventually(async () => (await popupText(page)) === null, 2000, "popup closed");
    const l = await wordCenter(page, "#link a", "链接");
    await page.mouse.click(l.x, l.y);
    await eventually(async () => (await page.evaluate(() => location.hash)) === "#x", 2000, "navigated");
    await sleep(300);
    expect(await popupText(page)).toBeNull();
  });

  test("keys set the status", async () => {
    const page = await ready("zh-simple.html");
    const c = await wordCenter(page, "#s1", "学习");
    await page.mouse.click(c.x, c.y);
    await shown(page, "学习");
    await page.keyboard.press("3");
    await eventually(async () => !(await rangesIn(page, "glean-unknown")).includes("学习"), 2000, "学习 known");
    await eventually(async () => (await popupStyle(page, "[data-status='known']", "--current")) === "1", 2000, "known marked current");
  });

  test("selecting text looks it up", async () => {
    const page = await ready("zh-simple.html");
    await page.evaluate(() => {
      const t = document.querySelector("#s1")!.firstChild as Text;
      const i = t.data.indexOf("家里学");
      const r = document.createRange();
      r.setStart(t, i); r.setEnd(t, i + 3);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(r);
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    });
    await shown(page, "家里");
    expect(await popupText(page)).toContain("jiālǐ");
  });

  test("popup is unaffected by page CSS", async () => {
    const page = await ready("popup-css.html");
    const c = await wordCenter(page, "#s1", "学习");
    await page.mouse.click(c.x, c.y);
    await shown(page, "学习");
    const color = await popupStyle(page, "[data-headword]", "color");
    expect(color?.replace(/\s/g, "")).toBe("rgb(205,214,244)");   // Catppuccin text
  });

  test("clicking outside closes", async () => {
    const page = await ready("zh-simple.html");
    const c = await wordCenter(page, "#s1", "学习");
    await page.mouse.click(c.x, c.y);
    await shown(page, "学习");
    await page.mouse.click(5, 5);
    await eventually(async () => (await popupText(page)) === null, 2000, "closed");
  });
});
