import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, popupText, rangesIn, sleep, wordCenter } from "./page-helpers";

const EMPTY = { format: "wordfinch-statuses", version: 1, statuses: [] };

/** The translation lines under the lyrics, in order. */
const translations = (page: Page) =>
  page.evaluate(() => Array.from(document.querySelectorAll("[data-wordfinch-lyric-tr]"), (e) => e.textContent));

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer();
    ctx = await launch(name, server);
    await ctx.bg({ type: "__fakeMt", value: true });
  });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => {
    await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" });
    await ctx.bg({ type: "__saveSettings", patch: { lyrics: { spotify: true, translate: true }, video: { translation: "en", translationMode: "shown" } } });
  });
  const opened: Page[] = [];
  afterEach(async () => { for (const p of opened.splice(0)) await p.close().catch(() => {}); });
  const open = async (layout: string) => {
    const page = await ctx.open(server.url(`spotify.html?layout=${layout}`));
    opened.push(page);
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 8000, "lyrics read");
    return page;
  };

  for (const layout of ["testid", "style"]) {
    test(`lyrics (${layout}): words marked, a translation under every line`, async () => {
      const page = await open(layout);
      await eventually(async () => (await translations(page)).length === 2, 8000, "two translations");
      expect(await translations(page)).toEqual(["[en] 我想你们在家里学习中文。", "[en] 今天天气很好。"]);
    });
  }

  test("clicking a word opens the popup without jumping in the song; clicking beside the words still does", async () => {
    const page = await open("testid");
    const c = await wordCenter(page, "#lyrics", "学习");
    await page.mouse.click(c.x, c.y);
    await eventually(async () => (await popupText(page))?.includes("学习") ?? false, 3000, "popup");
    expect(await page.evaluate(() => (window as unknown as { __seeked: string | null }).__seeked)).toBeNull();
    const box = await page.evaluate(() => { const r = document.querySelector("[data-testid=lyrics-line]")!.getBoundingClientRect(); return { x: r.right - 10, y: r.top + 12 }; });
    await page.mouse.click(box.x, box.y);
    await eventually(async () => !!(await page.evaluate(() => (window as unknown as { __seeked: string | null }).__seeked)), 3000, "seeked");
  });

  test("the next song's lines are read and translated", async () => {
    const page = await open("testid");
    await eventually(async () => (await translations(page)).length === 2, 8000, "first song");
    await page.evaluate(() => (window as unknown as { __nextSong(): void }).__nextSong());
    await eventually(async () => (await translations(page)).includes("[en] 我们学习。"), 8000, "second song translated");
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("我们"), 5000, "second song read");
  });

  test("with translations off, the lyrics are still read but not translated", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { lyrics: { translate: false } } });
    const page = await open("testid");
    await sleep(1500);
    expect(await translations(page)).toEqual([]);
  });

  test("Spotify switched off in the settings: no translations", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { lyrics: { spotify: false } } });
    const page = await open("testid");
    await sleep(1500);
    expect(await translations(page)).toEqual([]);
  });
});
