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
  const open = async (layout: string, extra = "") => {
    const page = await ctx.open(server.url(`spotify.html?layout=${layout}${extra}`));
    opened.push(page);
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 8000, "lyrics read");
    return page;
  };

  for (const layout of ["testid", "style"]) {
    test(`lyrics (${layout}): words marked, a translation under every line`, async () => {
      const page = await open(layout);
      await eventually(async () => (await translations(page)).length === 3, 8000, "three translations");
      expect(await translations(page)).toEqual(["[en] 我想你们在家里学习中文。", "[en] 今天天气很好。", "[en] 我们学习。"]);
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
    await eventually(async () => (await translations(page)).length === 3, 8000, "first song");
    await page.evaluate(() => (window as unknown as { __nextSong(): void }).__nextSong());
    await eventually(async () => (await translations(page)).includes("[en] 今天我们学习中文。"), 8000, "second song translated");
    await eventually(async () => page.evaluate(() => !!document.querySelectorAll("[data-testid=lyrics-line]")[1]?.querySelector("wordfinch-word")), 5000, "second song read");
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

  type W = { __playing: boolean; __active: number; __tick(): void };
  const tick = (page: Page) => page.evaluate(() => (window as unknown as W).__tick());
  const state = (page: Page) => page.evaluate(() => ({ playing: (window as unknown as W).__playing, active: (window as unknown as W).__active }));

  for (const layout of ["testid", "style"]) {
    test(`shadowing (${layout}): the song pauses when a line ends; r plays the line again, and it pauses again`, async () => {
      await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: true } } });
      const page = await open(layout, "&auto=0");
      await eventually(async () => (await translations(page)).length === 3, 8000, "ready");
      await tick(page);   // line 1 ends
      await eventually(async () => !(await state(page)).playing, 3000, "paused after a line");
      await tick(page);
      expect((await state(page)).active).toBe(1);   // stays paused
      await page.keyboard.press("r");   // the line that just ended, from its start
      await eventually(async () => (await state(page)).playing, 3000, "playing again");
      expect(await page.evaluate(() => (window as unknown as { __seeked: string }).__seeked)).toContain("我想你们在家里学习中文。");
      await sleep(1500);   // past the jump
      await tick(page);
      await eventually(async () => !(await state(page)).playing, 3000, "paused again");
    });
  }

  test("a and d go to the previous and next line without pausing", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: true } } });
    const page = await open("testid", "&auto=0");
    await sleep(600);
    await page.keyboard.press("d");
    await eventually(async () => (await state(page)).active === 1, 3000, "next line");
    await page.keyboard.press("d");
    await eventually(async () => (await state(page)).active === 2, 3000, "next line again");
    await page.keyboard.press("a");
    await eventually(async () => (await state(page)).active === 1, 3000, "previous line");
    expect((await state(page)).playing).toBe(true);
  });

  test("q turns shadowing on and off, e changes how the translations show", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: false, translationMode: "shown" } } });
    const page = await open("testid", "&auto=0");
    await eventually(async () => (await translations(page)).length === 3, 8000, "translations");
    await page.keyboard.press("q");
    await eventually(async () => (await ctx.bg<{ video: { autoPause: boolean } }>({ type: "__getSettings" })).video.autoPause, 3000, "shadowing on");
    expect(await page.evaluate(() => document.querySelector("[data-wordfinch-lyrics-toast]")?.textContent)).toMatch(/shadowing.*on/i);
    await page.keyboard.press("q");
    await eventually(async () => !(await ctx.bg<{ video: { autoPause: boolean } }>({ type: "__getSettings" })).video.autoPause, 3000, "shadowing off");
    await page.keyboard.press("e");
    await eventually(async () => page.evaluate(() => document.documentElement.dataset.wordfinchLyricsMode === "blurred"), 3000, "blurred");
    await page.keyboard.press("e");
    await eventually(async () => (await translations(page)).length === 0, 3000, "hidden");
    await page.keyboard.press("e");
    await eventually(async () => (await translations(page)).length === 3, 3000, "shown again");
  });

  const media = (page: Page) => page.evaluate(() => {
    const m = (window as unknown as { __media: HTMLVideoElement }).__media;
    return { paused: m.paused, time: m.currentTime };
  });

  test("shadowing by the song's own time: pauses just before the next line; d and r start a line a little early", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: true } } });
    const page = await open("testid", "&player=media");
    await eventually(async () => (await media(page)).time > 0.3, 8000, "playing");
    await eventually(async () => (await media(page)).paused, 5000, "paused at the end of the first line");
    expect((await media(page)).time).toBeGreaterThan(1.0);
    expect((await media(page)).time).toBeLessThan(1.6);
    await page.keyboard.press("d");   // the next line, from a little before it
    await eventually(async () => Math.abs((await media(page)).time - 1.1) < 0.15, 3000, "at 1.1 s");
    await page.keyboard.press("r");   // that line again, playing
    await eventually(async () => !(await media(page)).paused, 3000, "playing again");
    await eventually(async () => (await media(page)).paused, 5000, "paused at the end of the second line");
    expect((await media(page)).time).toBeGreaterThan(2.5);
    expect((await media(page)).time).toBeLessThan(3.1);
  });

  test("without Spotify's lyrics data, shadowing goes by how the lines look", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: true } } });
    const page = await open("style", "&player=media&json=0");
    await eventually(async () => (await media(page)).time > 0.3, 8000, "playing");
    await eventually(async () => (await media(page)).paused, 5000, "paused after a line");
    expect((await media(page)).time).toBeLessThan(2.4);
  });

  test("the player's lyrics come as protobuf: Wordfinch asks again for JSON, with the player's token", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: true } } });
    const page = await open("testid", "&player=media&data=protobuf");
    await eventually(async () => (await media(page)).time > 0.3, 8000, "playing");
    await eventually(async () => (await media(page)).paused, 5000, "paused at the end of the first line");
    expect((await media(page)).time).toBeLessThan(1.6);
    await page.keyboard.press("d");
    await eventually(async () => Math.abs((await media(page)).time - 1.1) < 0.15, 3000, "the next line, from 1.1 s");
  });

  test("Spotify's current looks (lines played and the line playing alike): shadowing, and r from the line's start as seen", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: true } } });
    const page = await open("testid", "&player=media&json=0&looks=lit");
    await eventually(async () => (await media(page)).time > 0.3, 8000, "playing");
    await eventually(async () => (await media(page)).paused, 5000, "paused after the first line");
    expect((await media(page)).time).toBeLessThan(2.4);
    await page.click("[data-testid=control-button-playpause]");   // play on
    await eventually(async () => !(await media(page)).paused, 3000, "playing again");
    await eventually(async () => (await media(page)).paused, 5000, "paused after the second line");
    expect((await media(page)).time).toBeGreaterThan(2.9);
    await page.keyboard.press("r");   // the second line, from a little before where it was seen to start (1.5 s)
    await eventually(async () => { const m = await media(page); return !m.paused && m.time > 0.9 && m.time < 1.45; }, 3000, "replaying from just before 1.5 s");
  });

  test("a song in a language you don't have installed: shadowing and the keys leave it alone", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: true } } });
    const page = await ctx.open(server.url("spotify.html?layout=testid&player=media&json=0&looks=lit&song=en"));
    opened.push(page);
    await eventually(async () => (await media(page)).time > 2.2, 8000, "played past the first line ends");
    expect((await media(page)).paused).toBe(false);
    await page.keyboard.press("r");
    await sleep(500);
    expect(await page.evaluate(() => (window as unknown as { __seeked: string | null }).__seeked)).toBeNull();
  });

  test("the next song's lyrics downloaded after this one's: the lines still get their own times", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: true } } });
    const page = await open("testid", "&player=media&prefetch=1");
    await eventually(async () => (await media(page)).time > 0.3, 8000, "playing");
    await eventually(async () => (await media(page)).paused, 5000, "paused at the end of the first line");
    expect((await media(page)).time).toBeLessThan(1.6);
    await page.keyboard.press("d");   // only with the line times: from 0.4 s before the line
    await eventually(async () => Math.abs((await media(page)).time - 1.1) < 0.15, 3000, "the next line, from 1.1 s");
  });

  test("Spotify's current looks with a line styled unlike the others (credits): the line playing is still found", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: true } } });
    const page = await open("testid", "&player=media&json=0&looks=lit&credits=1");
    await eventually(async () => (await media(page)).time > 0.3, 8000, "playing");
    await eventually(async () => (await media(page)).paused, 5000, "paused after the first line");
    await page.keyboard.press("r");   // the first line again
    await eventually(async () => !(await media(page)).paused && (await media(page)).time < 1.2, 3000, "replaying the first line");
  });

  test("a badge shows while shadowing is on, and says when it paused the song", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { video: { autoPause: false } } });
    const page = await open("testid", "&player=media");
    const badge = () => page.evaluate(() => {
      const b = document.querySelector("[data-wordfinch-lyrics-state]") as HTMLElement | null;
      return b && !b.hidden ? b.textContent : null;
    });
    await sleep(600);
    expect(await badge()).toBeNull();
    await page.keyboard.press("q");
    await eventually(async () => /Shadowing/.test((await badge()) ?? ""), 3000, "badge shown");
    await eventually(async () => (await media(page)).paused, 6000, "paused after a line");
    await eventually(async () => /paused/.test((await badge()) ?? ""), 3000, "badge says it paused");
    await page.keyboard.press("q");
    await eventually(async () => (await badge()) === null, 3000, "badge gone");
  });
});
