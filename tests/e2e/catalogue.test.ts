import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, popupText, rangesIn, wordCenter } from "./page-helpers";

// A fresh install: no dictionary until one is added from the catalogue (sources: stand-ins on the test server).
forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer();
    ctx = await launch(name, server, {}, { dictionary: false });
    await ctx.bg({ type: "__catalogueBase", value: server.url("").replace(/\/$/, "") });
  });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  const opened: Page[] = [];
  afterEach(async () => { for (const p of opened.splice(0)) await p.close().catch(() => {}); });
  const text = (p: Page, sel: string) => p.$eval(sel, (e) => (e as HTMLElement).innerText);

  test("from a fresh install: nothing is read, the guide installs the dictionary, pages are read, HSK words get marked", async () => {
    // 1. nothing installed: pages are left alone, the toolbar points to the setup guide
    const page = await ctx.open(server.url("zh-tiny.html"));
    opened.push(page);
    await new Promise((r) => setTimeout(r, 1500));
    expect(await rangesIn(page, "wordfinch-unknown")).toEqual([]);
    const tb = await ctx.extensionPage("popup.html?tab=-1");
    opened.push(tb);
    await tb.waitForSelector("[data-setup-note]");

    // 2. the setup guide: install the Chinese dictionary
    const guide = await ctx.extensionPage("setup.html");
    opened.push(guide);
    await guide.waitForSelector("[data-step='dictionary'] [data-catalogue-item='zh-cedict'] [data-install]");
    expect(await text(guide, "[data-step='lists']")).toMatch(/Install a dictionary first/);
    await guide.click("[data-step='dictionary'] [data-catalogue-item='zh-cedict'] [data-install]");
    await eventually(async () => /Installed: 7 entries/.test(await text(guide, "[data-step='dictionary']")), 15_000, "installed");
    expect(await guide.$("[data-step='dictionary'] [data-step-done]")).not.toBeNull();

    // 3. the open page is read now, without a reload (in front: Chromium draws nothing in background tabs)
    await page.bringToFront();
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 8000, "page read");

    // 4. HSK 2.0 level 1 marked known: those words are no longer underlined
    if (name === "chromium") await guide.bringToFront();   // Chromium only clicks in the front tab; Firefox can't bring extension pages forward
    await guide.waitForSelector("[data-catalogue-item='hsk2-1'] [data-known]");
    await guide.click("[data-catalogue-item='hsk2-1'] [data-known]");
    await eventually(async () => /3 words marked known/.test(await text(guide, "[data-catalogue-item='hsk2-1']")), 8000, "marked");
    await page.bringToFront();
    await eventually(async () => !(await rangesIn(page, "wordfinch-unknown")).includes("今天"), 5000, "known words not underlined");
    expect(await rangesIn(page, "wordfinch-unknown")).toContain("学习");
  });

  test("removing the dictionary: pages aren't read; the settings page offers it again", async () => {
    const opts = await ctx.extensionPage("options.html");
    opened.push(opts);
    await opts.waitForSelector("[data-dictionaries] [data-catalogue-item='zh-cedict'] [data-remove]");
    await opts.click("[data-dictionaries] [data-catalogue-item='zh-cedict'] [data-remove]");
    await opts.waitForSelector("[data-dictionaries] [data-catalogue-item='zh-cedict'] [data-install]");
    expect(await ctx.bg({ type: "installedLanguages" })).toEqual([]);
    const page = await ctx.open(server.url("zh-tiny.html"));
    opened.push(page);
    await new Promise((r) => setTimeout(r, 1500));
    expect(await rangesIn(page, "wordfinch-unknown")).toEqual([]);
    // a video with Chinese subtitles keeps the site's own captions
    const video = await ctx.open(server.url("youtube.html?v=vid1"));
    opened.push(video);
    await new Promise((r) => setTimeout(r, 3000));
    expect(await video.$("[data-wordfinch-subs]")).toBeNull();
    expect(await video.evaluate(() => getComputedStyle(document.querySelector(".ytp-caption-window-container")!).display)).not.toBe("none");
  });

  test("another language: Spanish from WikDict, recognised by its words, meanings in the popup, common words marked known", async () => {
    const opts = await ctx.extensionPage("options.html");
    opened.push(opts);
    await opts.waitForSelector("[data-catalogue-item='es-wikdict'] [data-install]");
    await opts.click("[data-catalogue-item='es-wikdict'] [data-install]");
    await eventually(async () => /Installed: 4 entries/.test(await text(opts, "[data-catalogue-item='es-wikdict']")), 15_000, "installed");
    const page = await ctx.open(server.url("es-tiny.html"));
    opened.push(page);
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("casa"), 8000, "Spanish page read");
    // a plural: looked up (and kept) as its dictionary form (first: the popup below it would cover the line)
    const p2 = await wordCenter(page, "#t", "perros");
    await page.mouse.click(p2.x, p2.y);
    await eventually(async () => /\(noun\) dog[\s\S]*Mis hermanos tienen dos perros/.test((await popupText(page)) ?? ""), 3000, "popup: perros → perro, dog");
    await page.keyboard.press("Escape");
    const c = await wordCenter(page, "#s", "casa");
    await page.mouse.click(c.x, c.y);
    await eventually(async () => /house, home/.test((await popupText(page)) ?? ""), 3000, "popup: casa");
    // the most common Spanish words, marked known (from the settings page)
    if (name === "chromium") await opts.bringToFront();
    await opts.waitForSelector("[data-catalogue-item='es-freq-1'] [data-known]");
    await opts.click("[data-catalogue-item='es-freq-1'] [data-known]");
    await eventually(async () => /11 words marked known/.test(await text(opts, "[data-catalogue-item='es-freq-1']")), 8000, "marked");
    await page.bringToFront();
    await eventually(async () => !(await rangesIn(page, "wordfinch-unknown")).includes("pero"), 5000, "common words known");
    expect(await rangesIn(page, "wordfinch-unknown")).toContain("perro");
  });

  test("Japanese from JMdict: conjugated words as one, their dictionary form in the popup, furigana, common words known", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { readings: { ruby: "off", colors: "off" } } });
    const opts = await ctx.extensionPage("options.html");
    opened.push(opts);
    if (name === "chromium") await opts.bringToFront();
    await opts.waitForSelector("[data-catalogue-item='ja-jmdict'] [data-install]");
    await opts.click("[data-catalogue-item='ja-jmdict'] [data-install]");
    await eventually(async () => /Installed: 78 entries/.test(await text(opts, "[data-catalogue-item='ja-jmdict']")), 15_000, "installed");
    const page = await ctx.open(server.url("ja-tiny.html"));
    opened.push(page);
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("食べました"), 8000, "Japanese page read");
    expect(await rangesIn(page, "wordfinch-unknown")).toContain("勉強しています");
    const c = await wordCenter(page, "#t", "食べました");
    await page.mouse.click(c.x, c.y);
    await eventually(async () => /polite past of 食べる[\s\S]*eat/.test((await popupText(page)) ?? ""), 3000, "popup: 食べました → 食べる");
    await page.keyboard.press("Escape");
    // furigana over the kanji only, for the form on the page
    await ctx.bg({ type: "__saveSettings", patch: { readings: { ruby: "all" } } });
    await eventually(async () => (await page.evaluate(() => Array.from(document.querySelectorAll("#t rt"), (r) => r.textContent))).includes("た"), 5000, "furigana");
    const ruby = await page.evaluate(() => Array.from(document.querySelectorAll("#t ruby"), (r) => r.textContent));
    expect(ruby).toContain("食たべました");   // 食 with た above it, then べました with nothing above
    await ctx.bg({ type: "__saveSettings", patch: { readings: { ruby: "off" } } });
    // the most common words (from the dictionary's own ranking, nothing downloaded)
    if (name === "chromium") await opts.bringToFront();
    await opts.waitForSelector("[data-catalogue-item='ja-common-1'] [data-known]");
    await opts.click("[data-catalogue-item='ja-common-1'] [data-known]");
    await eventually(async () => /words marked known/.test(await text(opts, "[data-catalogue-item='ja-common-1']")), 8000, "marked");
    await page.bringToFront();
    await eventually(async () => !(await rangesIn(page, "wordfinch-unknown")).includes("私"), 5000, "common words known");
  });

  /** A file picked in a file input (Firefox's driver can't set files on extension pages: made in the page). */
  const pickFile = (p: Page, sel: string, path: string, fileName: string) => p.evaluate(async (s, url, n) => {
    const bytes = await (await fetch(url)).arrayBuffer();
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], n));
    const input = document.querySelector(s) as HTMLInputElement;
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, sel, server.url(path), fileName);

  const ownPanel = async (opts: Page, id: string) => {
    if (name === "chromium") await opts.bringToFront();
    await opts.waitForSelector(`[data-catalogue-item='${id}'] [data-own-toggle]`);
    await opts.click(`[data-catalogue-item='${id}'] [data-own-toggle]`);
    await opts.waitForSelector(`[data-catalogue-item='${id}'] [data-own-file]`);
  };

  test("your own copy of a dictionary, from a link: used instead of the catalogue's", async () => {
    const opts = await ctx.extensionPage("options.html");
    opened.push(opts);
    await ownPanel(opts, "es-wikdict");
    expect(await text(opts, "[data-catalogue-item='es-wikdict']")).toMatch(/TEI/);   // which format it takes
    await opts.type("[data-catalogue-item='es-wikdict'] [data-own-url]", server.url("catalogue/download.wikdict.com/dictionaries/tei/recommended/spa-eng.tei"));
    await opts.click("[data-catalogue-item='es-wikdict'] [data-own-url-use]");
    await eventually(async () => /Installed: 4 entries/.test(await text(opts, "[data-catalogue-item='es-wikdict']")), 15_000, "installed");
    await eventually(async () => /your own copy/i.test(await text(opts, "[data-catalogue-item='es-wikdict']")), 5000, "shown as your own");
    const page = await ctx.open(server.url("es-tiny.html"));
    opened.push(page);
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("perro"), 8000, "Spanish read");
  });

  test("your own file: Japanese from a JMdict file; a file that isn't one is refused and the dictionary stays", async () => {
    const opts = await ctx.extensionPage("options.html");
    opened.push(opts);
    await ownPanel(opts, "ja-jmdict");
    await pickFile(opts, "[data-catalogue-item='ja-jmdict'] [data-own-file]", "catalogue/www.edrdg.org/pub/Nihongo/JMdict_e.gz", "JMdict_e.gz");
    await eventually(async () => /Installed: 78 entries/.test(await text(opts, "[data-catalogue-item='ja-jmdict']")), 15_000, "installed");
    expect(await text(opts, "[data-catalogue-item='ja-jmdict']")).toMatch(/JMdict_e\.gz/);
    const page = await ctx.open(server.url("ja-tiny.html"));
    opened.push(page);
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("食べました"), 8000, "Japanese read");
    // a page, not a dictionary
    await ownPanel(opts, "ja-jmdict");
    await pickFile(opts, "[data-catalogue-item='ja-jmdict'] [data-own-file]", "zh-simple.html", "zh-simple.html");
    await eventually(async () => /Couldn't install it: .*JMdict/.test(await text(opts, "[data-catalogue-item='ja-jmdict']")), 15_000, "refused");
    expect((await ctx.bg<Record<string, { entries: number }>>({ type: "catalogue" }) as unknown as { installed: Record<string, { entries: number }> }).installed.ja.entries).toBe(78);
  });
});
