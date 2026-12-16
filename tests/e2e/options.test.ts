import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { colorBelow, eventually, rangesIn } from "./page-helpers";

const EMPTY = { format: "wordfinch-statuses", version: 1, statuses: [] };
const BLUE = "#89b4fa";

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => {
    await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" });
    await ctx.bg({ type: "__saveSettings", patch: { statusColors: { unknown: "#f38ba8" }, readings: { ruby: "off" } } });
    await ctx.bg({ type: "__managedStub", value: null });
  });

  const ready = async () => {
    const page = await ctx.open(server.url("zh-simple.html"));
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes("学习"), 5000, "page painted");
    return page;
  };
  const options = async () => {
    const p = await ctx.extensionPage("options.html");
    await p.waitForSelector("[data-loaded]");
    return p;
  };
  const setValue = (p: Page, sel: string, value: string) => p.$eval(sel, (e, v) => {
    const el = e as HTMLInputElement;
    el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);

  test("a changed colour applies to open pages", async () => {
    const page = await ready();
    const opts = await options();
    await setValue(opts, "[data-setting='statusColors.unknown']", BLUE);
    await page.bringToFront();
    await eventually(() => colorBelow(page, "#s1", "学习", BLUE), 3000, "blue underline");
  });

  test("statuses export and import", async () => {
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 学习: "known", 中文: "tracked" } });
    const opts = await options();
    await opts.click("[data-export]");
    const json = await opts.waitForSelector("[data-export-link]").then(() =>
      opts.$eval("[data-export-link]", async (a) => (await fetch((a as HTMLAnchorElement).href)).text()));
    expect(JSON.parse(json).statuses).toHaveLength(2);
    expect(await opts.$eval("[data-export-link]", (a) => (a as HTMLAnchorElement).download)).toMatch(/^wordfinch-statuses-\d{4}-\d{2}-\d{2}\.json$/);
    await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" });
    await opts.evaluate((text) => {   // the import reads this file input
      const input = document.querySelector<HTMLInputElement>("[data-import-file]")!;
      const dt = new DataTransfer();
      dt.items.add(new File([text], "statuses.json", { type: "application/json" }));
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, json);
    await eventually(async () => (await opts.evaluate(() => document.querySelector("[data-import-result]")?.textContent ?? "")).includes("2"), 3000, "imported");
    const back = await ctx.bg<{ statuses: unknown[] }>({ type: "exportStatuses" });
    expect(back.statuses).toHaveLength(2);
  });

  test("word list import", async () => {
    const page = await ready();
    const opts = await options();
    await setValue(opts, "[data-wordlist]", "学习\n中文");
    await setValue(opts, "[data-wordlist-status]", "known");
    await opts.click("[data-wordlist-import]");
    await eventually(async () => (await opts.evaluate(() => document.querySelector("[data-wordlist-result]")?.textContent ?? "")).includes("2"), 3000, "imported");
    await page.bringToFront();
    await eventually(async () => {
      const r = await rangesIn(page, "wordfinch-unknown");
      return !r.includes("学习") && !r.includes("中文");
    }, 3000, "words known on the page");
  });

  test("settings from the system are locked", async () => {
    await ctx.bg({ type: "__managedStub", value: { readings: { ruby: "all" } } });
    const opts = await options();
    expect(await opts.$eval("[data-setting='readings.ruby']", (e) => (e as HTMLSelectElement).disabled)).toBe(true);
    expect(await opts.$eval("[data-setting='readings.ruby']", (e) => (e as HTMLSelectElement).value)).toBe("all");
    expect(await opts.$eval("body", (e) => (e as HTMLElement).innerText)).toContain("set by your system configuration");
    expect(await opts.$eval("[data-setting='readings.colors']", (e) => (e as HTMLSelectElement).disabled)).toBe(false);
  });

  test("a policy written before other video sites (\"youtube\") locks the video setting", async () => {
    await ctx.bg({ type: "__managedStub", value: { youtube: { translation: "de" } } });
    const opts = await options();
    await opts.waitForSelector("[data-setting='video.translation']");
    await eventually(async () => opts.$eval("[data-setting='video.translation']", (e) => (e as HTMLSelectElement).disabled), 3000, "locked");
    expect(await opts.$eval("[data-setting='video.translation']", (e) => (e as HTMLSelectElement).value)).toBe("de");
  });

  test("explanations open from their (i) button", async () => {
    const opts = await options();
    const box = await opts.$("#popup [data-info-box]");
    expect(await box!.isVisible()).toBe(false);
    await opts.click("#popup [data-info]");
    await eventually(async () => box!.isVisible(), 2000, "explanation shown");
    expect(await box!.evaluate((e) => e.textContent)).toMatch(/Hold this key/);
    await opts.click("#popup [data-info]");
    await eventually(async () => !(await box!.isVisible()), 2000, "explanation hidden");
  });

  test("tone colours only show with a language that has tones installed", async () => {
    const opts = await options();
    await opts.waitForSelector("[data-tone-colours]");   // Chinese is installed
    await ctx.bg({ type: "removeDictionary", id: "zh-cedict" });
    try {
      await eventually(async () => !(await opts.$("[data-tone-colours]")), 5000, "tone colours hidden");
      expect(await opts.$("[data-readings-none]")).not.toBeNull();
    } finally {
      await ctx.bg({ type: "__preinstall", id: "zh-cedict", lang: "zh", url: server.url("packs/zh/dict.tsv.gz") });
    }
  });
});
