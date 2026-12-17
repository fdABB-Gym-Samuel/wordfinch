import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { colorBelow, eventually, popupStyle, rangesIn, wordCenter } from "./page-helpers";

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

  test("your own CSS reaches Wordfinch's pages, the popup and the underlines on pages", async () => {
    try {
      const opts = await options();
      if (name === "chromium") await opts.bringToFront();
      const css = ":root { --wordfinch-text: rgb(1, 2, 3); } [data-popup] .headword { letter-spacing: 7px; } wordfinch-word { --wordfinch-underline-width: 5px; }";
      await setValue(opts, "[data-setting='theme.css']", css);
      await opts.click("[data-css-apply]");
      await eventually(async () => (await opts.evaluate(() => getComputedStyle(document.body).color)) === "rgb(1, 2, 3)", 3000, "own page restyled");
      const page = await ready();
      await eventually(async () => page.evaluate(() => {
        const w = document.querySelector("wordfinch-word[data-wordfinch-status='unknown']");
        return !!w && getComputedStyle(w).backgroundSize.endsWith("5px");
      }), 3000, "thicker underlines on the page");
      const c = await wordCenter(page, "#s1", "学习");
      await page.mouse.click(c.x, c.y);
      await eventually(async () => (await popupStyle(page, ".headword", "letter-spacing")) === "7px", 3000, "popup restyled");
    } finally {
      await ctx.bg({ type: "__saveSettings", patch: { theme: { css: "" } } });
    }
  });

  test("picking Catppuccin Mocha sets its colours and its underline colours; Finch puts its own back", async () => {
    const opts = await options();
    expect(await opts.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--wordfinch-base").trim())).toBe("#17181C");
    await opts.select("[data-setting='theme.preset']", "catppuccin");
    await eventually(async () => (await opts.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--wordfinch-base").trim())) === "#1e1e2e", 3000, "Catppuccin");
    expect((await ctx.bg<{ statusColors: { unknown: string } }>({ type: "__getSettings" })).statusColors.unknown).toBe("#f38ba8");
    await opts.select("[data-setting='theme.preset']", "finch");
    await eventually(async () => (await ctx.bg<{ statusColors: { unknown: string } }>({ type: "__getSettings" })).statusColors.unknown === "#E66B9D", 3000, "Finch again");
  });

  test("videos and lyrics: a site's row sets its own settings, and shows which ones are its own", async () => {
    const opts = await options();
    if (name === "chromium") await opts.bringToFront();
    const sel = "[data-site='netflix'] [data-site-setting='autoPause']";
    await opts.waitForSelector(sel);
    await opts.select(sel, "on");
    await eventually(async () => (await ctx.bg<{ video: { perSite: { netflix: { autoPause: string } } } }>({ type: "__getSettings" })).video.perSite.netflix.autoPause === "on", 3000, "saved");
    await eventually(async () => opts.$eval(sel, (e) => e.classList.contains("set")), 3000, "marked as its own");
    await opts.select(sel, "default");
    await eventually(async () => (await ctx.bg<{ video: { perSite: { netflix: { autoPause: string } } } }>({ type: "__getSettings" })).video.perSite.netflix.autoPause === "default", 3000, "back to the general one");
  });

  test("Anki: each installed language can have its own deck", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { anki: { enabled: true, via: "ankiconnect", deck: "wordfinch" } } });
    try {
      const opts = await options();
      if (name === "chromium") await opts.bringToFront();
      const sel = "[data-setting='anki.decks.zh']";
      await opts.waitForSelector(sel);
      expect(await opts.$eval(sel, (e) => (e as HTMLInputElement).placeholder)).toMatch(/wordfinch/);   // the general deck until set
      await setValue(opts, sel, "Chinese::Reading");
      await eventually(async () => (await ctx.bg<{ anki: { decks: Record<string, string> } }>({ type: "__getSettings" })).anki.decks.zh === "Chinese::Reading", 3000, "saved");
    } finally {
      await ctx.bg({ type: "__saveSettings", patch: { anki: { enabled: false, via: "helper", decks: { zh: "" } } } });
    }
  });

  test("keys: click one, press the new key; a clash with another action is pointed out; reset puts it back", async () => {
    const opts = await options();
    if (name === "chromium") await opts.bringToFront();
    try {
      await opts.waitForSelector("[data-key-set='replay']");
      await opts.click("[data-key-set='replay']");
      await opts.keyboard.press("F");
      await eventually(async () => (await ctx.bg<{ keys: Record<string, string> }>({ type: "__getSettings" })).keys.replay === "f", 3000, "saved");
      await opts.click("[data-key-set='replay']");
      await opts.keyboard.press("a");   // already "previous line"
      await eventually(async () => /same key as Previous line/.test(await opts.$eval("[data-key-action='replay']", (e) => e.textContent ?? "")), 3000, "clash shown");
      await opts.click("[data-key-reset='replay']");
      await eventually(async () => (await ctx.bg<{ keys: Record<string, string> }>({ type: "__getSettings" })).keys.replay === "r", 3000, "reset");
    } finally {
      await ctx.bg({ type: "__saveSettings", patch: { keys: { replay: "r" } } });
    }
  });
});
