import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, popupStyle, popupText, rangesIn, sleep, wordCenter, wordRect } from "./page-helpers";

const EMPTY = { format: "wordfinch-statuses", version: 1, statuses: [] };

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => { await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" }); });

  const ready = async (file: string) => {
    const page = await ctx.open(server.url(file));
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 5000, "page painted");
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

  test("clicking the word whose popup is open closes it; clicking another word opens that one", async () => {
    const page = await ready("zh-simple.html");
    const c = await wordCenter(page, "#s1", "学习");
    await page.mouse.click(c.x, c.y);
    await shown(page, "学习");
    await page.mouse.click(c.x, c.y);
    await eventually(async () => (await popupText(page)) === null, 2000, "popup closed");
    await sleep(300);
    expect(await popupText(page)).toBeNull();   // and stays closed
    await page.mouse.click(c.x, c.y);
    await shown(page, "学习");                 // a third click opens it again
    const o = await wordCenter(page, "#s1", "中文");
    await page.mouse.click(o.x, o.y);
    await shown(page, "中文");
  });

  test("keys set the status", async () => {
    const page = await ready("zh-simple.html");
    const c = await wordCenter(page, "#s1", "学习");
    await page.mouse.click(c.x, c.y);
    await shown(page, "学习");
    await page.keyboard.press("3");
    await eventually(async () => !(await rangesIn(page, "wordfinch-unknown")).includes("学习"), 2000, "学习 known");
    await eventually(async () => (await popupStyle(page, "[data-status='known']", "--current")) === "1", 2000, "known marked current");
  });

  test("selecting text looks it up", async () => {
    const page = await ready("zh-simple.html");
    const r = await wordRect(page, "#s1", "家里学");    // drag across it with the real mouse
    const y = r.y + r.height / 2;
    await page.mouse.move(r.x + 1, y);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2, y, { steps: 4 });
    await page.mouse.move(r.x + r.width - 1, y, { steps: 4 });
    await page.mouse.up();
    await shown(page, "家里");
    expect(await popupText(page)).toContain("jiālǐ");
  });

  test("popup is unaffected by page CSS", async () => {
    const page = await ready("popup-css.html");
    const c = await wordCenter(page, "#s1", "学习");
    await page.mouse.click(c.x, c.y);
    await shown(page, "学习");
    const color = await popupStyle(page, "[data-headword]", "color");
    expect(color?.replace(/\s/g, "")).toBe("rgb(236,231,221)");   // the theme's text colour (Finch)
  });

  test("clicking outside closes", async () => {
    const page = await ready("zh-simple.html");
    const c = await wordCenter(page, "#s1", "学习");
    await page.mouse.click(c.x, c.y);
    await shown(page, "学习");
    await page.mouse.click(5, 5);
    await eventually(async () => (await popupText(page)) === null, 2000, "closed");
  });

  test("a long entry stays on screen wherever the word is", async () => {
    const page = await ctx.browser.newPage();
    await page.setViewport({ width: 420, height: 560 });
    await page.goto(server.url("popup-edge.html"));
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("的"), 5000, "painted");
    for (const sel of ["#top", "#middle", "#bottom"]) {
      const c = await wordCenter(page, sel, "的");
      await page.mouse.click(c.x, c.y);
      await eventually(async () => /\bde\b/.test((await popupText(page)) ?? ""), 3000, `popup for ${sel}`);
      await sleep(300);
      const r = await page.evaluate(() => {
        const el = document.querySelector("wordfinch-ui")!.shadowRoot!.querySelector<HTMLElement>("[data-popup]")!;
        const b = el.getBoundingClientRect();
        return { top: b.top, bottom: b.bottom, h: innerHeight, scrolls: el.scrollHeight > el.clientHeight };
      });
      expect(r.top, sel).toBeGreaterThanOrEqual(0);
      expect(r.bottom, sel).toBeLessThanOrEqual(r.h);
      await page.keyboard.press("Escape");
    }
    await page.close();
  });
});
