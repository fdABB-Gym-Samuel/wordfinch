import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, test, describe } from "vitest";
import type { Page } from "puppeteer-core";
import { BROWSERS, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, popupText, rangesIn, sleep, wordCenter } from "./page-helpers";

const FIXTURE = resolve(import.meta.dirname, "anki_fixture.py");
const py = (...args: string[]) => execFileSync(process.env.GLEAN_PYTHON ?? "python3", [FIXTURE, ...args], { encoding: "utf8" });
const notes = (data: string) => py("notes", data).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, string>);
const text = (p: Page, sel: string) => p.evaluate((s) => (document.querySelector(s) as HTMLElement | null)?.innerText ?? "", sel);

describe.each(BROWSERS)("%s", (name) => {
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); });
  afterAll(async () => { await server?.close(); });

  test("without the helper, the options page says how to install it", async () => {
    const ctx = await launch(name, server);
    try {
      await ctx.bg({ type: "__saveSettings", patch: { anki: { enabled: true } } });
      await ctx.bg({ type: "ankiSync" });
      const opts = await ctx.extensionPage("options.html");
      await opts.waitForSelector("[data-anki-state]");
      await eventually(async () => /isn't installed/.test(await text(opts, "[data-anki-state]")), 3000, "no helper message");
      expect(await text(opts, "[data-anki-state]")).toMatch(/README/);
    } finally { await ctx.close(); }
  });

  describe("with the helper", () => {
    let ctx: Launched;
    let data: string;
    beforeAll(async () => {
      data = mkdtempSync(join(tmpdir(), "glean-data-"));
      py("seed", data);
      ctx = await launch(name, server, { helperData: data });
      await ctx.bg({ type: "__saveSettings", patch: { anki: { enabled: true } } });
    });
    afterAll(async () => { await ctx?.close(); });

    test("statuses from Anki show on pages", async () => {
      const r = await ctx.bg<{ state: string }>({ type: "ankiSync" });
      expect(r.state).toBe("loggedOut");   // no AnkiWeb here, but the local collection counts
      const page = await ctx.open(server.url("zh-simple.html"));
      await eventually(async () => (await rangesIn(page, "glean-known")).includes("学习"), 5000, "学习 known");
      expect(await rangesIn(page, "glean-learning")).toContain("中文");
    });

    test("the toolbar shows Anki's state", async () => {
      const tb = await ctx.extensionPage("popup.html");
      await tb.waitForSelector("[data-anki-line]");
      expect(await text(tb, "[data-anki-line]")).toMatch(/not logged in/i);
    });

    test("the options page shows the state and a login form", async () => {
      const opts = await ctx.extensionPage("options.html");
      await opts.waitForSelector("[data-anki-state]");
      await eventually(async () => /not logged in/i.test(await text(opts, "[data-anki-state]")), 3000, "logged out shown");
      expect(await opts.$("[data-anki-user]")).not.toBeNull();
    });

    test("save a card from the popup", async () => {
      const page = await ctx.open(server.url("zh-simple.html"));
      await eventually(async () => (await rangesIn(page, "glean-unknown")).includes("天气"), 5000, "painted");
      const c = await wordCenter(page, "#s2", "天气");
      await page.mouse.click(c.x, c.y);
      await eventually(async () => (await popupText(page))?.includes("天气") ?? false, 3000, "popup");
      await page.keyboard.press("s");
      await eventually(async () => /saved/i.test((await popupText(page)) ?? ""), 5000, "saved message");
      await eventually(async () => (await rangesIn(page, "glean-learning")).includes("天气"), 3000, "天气 learning");
      await ctx.bg({ type: "__ankiClose" });
      await sleep(500);
      const n = notes(data).find((x) => x.Word === "天气");
      expect(n).toBeTruthy();
      expect(n!.Sentence).toContain("<b>天气</b>");
      expect(n!.Source).toBe(server.url("zh-simple.html"));
      expect(n!.Reading).toBe("tiānqì");
    });

    test("save a tracked word from the list", async () => {
      await ctx.bg({ type: "setStatus", lang: "zh", changes: { 公园: "tracked" } });
      const opts = await ctx.extensionPage("options.html");
      await opts.waitForSelector("[data-save-tracked='公园']");
      await opts.evaluate(() => document.querySelector<HTMLButtonElement>("[data-save-tracked='公园']")!.click());
      await eventually(async () => /saved/i.test(await text(opts, "[data-tracked]")), 5000, "saved");
      // it may have been queued (the helper restarting): a sync sends it
      await eventually(async () => (await ctx.bg<{ queued: number }>({ type: "ankiSync" })).queued === 0, 20000, "card sent");
      await ctx.bg({ type: "__ankiClose" });
      await sleep(500);
      expect(notes(data).some((x) => x.Word === "公园")).toBe(true);
    });
  });
});
