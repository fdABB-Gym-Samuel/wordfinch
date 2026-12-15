import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, relay, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, rangesIn, sleep } from "./page-helpers";

const EMPTY = { format: "wordfinch-statuses", version: 1, statuses: [] };

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => {
    await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" });
    await ctx.bg({ type: "__saveSettings", patch: { disabledSites: [] } });
  });

  const ready = async () => {
    const page = await ctx.open(server.url("zh-simple.html"));
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 5000, "page painted");
    return page;
  };
  const toolbarFor = async (page: Page) => {
    const tabId = await relay<number>(page, { type: "__tabId" });
    const tb = await ctx.extensionPage(`popup.html?tab=${tabId}`);
    await tb.waitForSelector("main[data-loaded]");   // everything it shows has arrived
    return tb;
  };
  const text = (p: Page, sel: string) => p.$eval(sel, (e) => (e as HTMLElement).innerText);

  test("links to the player for video files", async () => {
    const page = await ready();
    const tb = await toolbarFor(page);
    const href = await tb.$eval("[data-open-player]", (a) => (a as HTMLAnchorElement).href);
    expect(href).toMatch(/^(chrome|moz)-extension:\/\/[^/]+\/player\.html$/);
    const player = await ctx.extensionPage("player.html");
    expect(await player.$$eval("input[data-pick]", (els) => els.length)).toBe(3);
    await player.close();
  });

  test("shows the page's score", async () => {
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 我: "known" } });
    const page = await ready();
    await sleep(1200);
    const score = await relay<{ percent: number }>(page, { type: "__score" });
    const tb = await toolbarFor(page);
    await eventually(async () => (await text(tb, "[data-score]")).includes(`${score.percent}%`), 3000, "score shown");
    expect(await text(tb, "[data-unknown]")).toMatch(/\d+ unknown/);
  });

  test("mark remaining unknown as known, then undo", async () => {
    const page = await ready();
    const before = (await rangesIn(page, "wordfinch-unknown")).sort();
    const tb = await toolbarFor(page);
    await tb.click("[data-bulk-known]");
    await page.bringToFront();
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).length === 0, 3000, "all known");
    await tb.waitForSelector("[data-undo]");
    await tb.evaluate(() => document.querySelector<HTMLButtonElement>("[data-undo]")!.click());   // Firefox can't focus extension tabs from the driver
    await page.bringToFront();
    await eventually(async () => JSON.stringify((await rangesIn(page, "wordfinch-unknown")).sort()) === JSON.stringify(before), 3000, "undone");
  });

  test("switching a site off", async () => {
    const page = await ready();
    const tb = await toolbarFor(page);
    await tb.click("[data-site-toggle]");
    await sleep(300);
    await page.bringToFront();
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.wordfinch === "ready");
    await sleep(1500);
    expect(await page.evaluate(() => document.documentElement.dataset.wordfinchLang ?? null)).toBeNull();
  });
});
