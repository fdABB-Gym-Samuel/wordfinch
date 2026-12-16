import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, relay, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, popupText, rangesIn, wordCenter } from "./page-helpers";

const EMPTY = { format: "wordfinch-statuses", version: 1, statuses: [] };

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => {
    await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" });
    await ctx.bg({ type: "__aiBase", value: server.url("").replace(/\/$/, "") });
    await ctx.bg({ type: "__saveSettings", patch: { ai: { enabled: false } } });
  });
  const opened: Page[] = [];
  afterEach(async () => { for (const p of opened.splice(0)) await p.close().catch(() => {}); });
  const last = async () => (await fetch(server.url("__ai/last"))).json() as Promise<{ key: string; model: string; count: number } | null>;

  const popupOn = async (word: string) => {
    const page = await ctx.open(server.url("zh-simple.html"));
    opened.push(page);
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes(word), 8000, "page read");
    const c = await wordCenter(page, "body", word);
    await page.mouse.click(c.x, c.y);
    await eventually(async () => !!(await popupText(page)), 3000, "popup");
    return page;
  };
  const inPopup = (page: Page, sel: string) => page.evaluate((sel) => {
    const host = Array.from(document.querySelectorAll("*")).find((e) => e.shadowRoot?.querySelector("[data-headword]"));
    return host?.shadowRoot?.querySelector(sel)?.textContent ?? null;
  }, sel);

  test("off by default: no Explain button", async () => {
    const page = await popupOn("天气");
    expect(await inPopup(page, "[data-explain]")).toBeNull();
  });

  test("with a key saved and explanations on: x asks Claude about the word in its sentence", async () => {
    const opts = await ctx.extensionPage("options.html");
    opened.push(opts);
    await opts.waitForSelector("[data-ai-key]");
    await opts.type("[data-ai-key]", "sk-ant-test-123");
    await opts.evaluate(() => (document.querySelector("[data-ai-key]") as HTMLInputElement).form!.requestSubmit());
    await eventually(async () => /…123/.test(await opts.$eval("[data-ai-key-status]", (e) => e.textContent ?? "")), 3000, "key saved");
    expect(await opts.$eval("[data-ai-key]", (e) => (e as HTMLInputElement).value)).toBe("");   // not shown again
    await opts.$eval("[data-setting='ai.enabled']", (e) => (e as HTMLInputElement).click());
    await eventually(async () => (await ctx.bg<{ ai: { enabled: boolean } }>({ type: "__getSettings" })).ai.enabled, 3000, "on");

    const page = await popupOn("天气");
    expect(await inPopup(page, "[data-explain]")).toMatch(/Explain/);
    await page.keyboard.press("x");
    await eventually(async () => /天气 is about the weather/.test((await inPopup(page, "[data-explanation]")) ?? ""), 8000, "explanation");
    const req = await last();
    expect(req!.key).toMatch(/sk-ant-test-123/);
    expect(req!.model).toBe("claude-opus-5-5");
  });

  test("a web page can't set or read the key", async () => {
    const page = await ctx.open(server.url("zh-simple.html"));
    opened.push(page);
    expect(await relay(page, { type: "aiKeyStatus" })).toEqual({ error: expect.stringMatching(/only available/) });
    expect(await relay(page, { type: "setAiKey", key: "evil" })).toEqual({ error: expect.stringMatching(/only available/) });
  });

  test("no key: the popup says what to do", async () => {
    await ctx.bg({ type: "setAiKey", key: "" });
    await ctx.bg({ type: "__saveSettings", patch: { ai: { enabled: true } } });
    const page = await popupOn("天气");
    await page.keyboard.press("x");
    await eventually(async () => /no API key/i.test((await inPopup(page, "[data-explanation]")) ?? ""), 5000, "message");
  });

  test("a page's script clicking the popup's buttons does nothing (no paid call, no status change)", async () => {
    await ctx.bg({ type: "setAiKey", key: "sk-ant-test-123" });
    await ctx.bg({ type: "__saveSettings", patch: { ai: { enabled: true } } });
    const before = (await last())?.count ?? 0;
    const page = await popupOn("天气");
    await page.evaluate(() => {
      const host = Array.from(document.querySelectorAll("*")).find((e) => e.shadowRoot?.querySelector("[data-headword]"))!;
      (host.shadowRoot!.querySelector("[data-explain]") as HTMLButtonElement).click();
      (host.shadowRoot!.querySelector("[data-status='known']") as HTMLButtonElement).click();
      (host.shadowRoot!.querySelector("[data-save]") as HTMLButtonElement).click();
    });
    await new Promise((r) => setTimeout(r, 1500));
    expect((await last())?.count ?? 0).toBe(before);
    expect(await inPopup(page, "[data-explanation]")).toBeNull();
    expect(await inPopup(page, "[data-saved]")).toBeNull();
    expect(await ctx.bg({ type: "listStatus", lang: "zh", status: "known" })).not.toContain("天气");
  });

  test("another provider through the OpenAI-compatible API: its models listed, x asks it with its own key", async () => {
    try {
      const opts = await ctx.extensionPage("options.html");
      opened.push(opts);
      if (name === "chromium") await opts.bringToFront();
      await opts.waitForSelector("[data-setting='ai.provider']");
      await opts.select("[data-setting='ai.provider']", "custom");
      await opts.waitForSelector("[data-setting='ai.customBase']");
      await opts.$eval("[data-setting='ai.customBase']", (e, v) => {
        const el = e as HTMLInputElement; el.value = v; el.dispatchEvent(new Event("change", { bubbles: true }));
      }, server.url("v1"));
      await opts.type("[data-ai-key]", "sk-other-456");
      await opts.evaluate(() => (document.querySelector("[data-ai-key]") as HTMLInputElement).form!.requestSubmit());
      await eventually(async () => /2 models/.test(await opts.$eval("[data-ai-models-note]", (e) => e.textContent ?? "").catch(() => "")), 5000, "models listed");
      await opts.$eval("[data-setting='ai.models.custom']", (e) => {
        const el = e as HTMLInputElement; el.value = "tiny-model"; el.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await ctx.bg({ type: "__saveSettings", patch: { ai: { enabled: true } } });
      await eventually(async () => (await ctx.bg<{ ai: { models: Record<string, string> } }>({ type: "__getSettings" })).ai.models.custom === "tiny-model", 3000, "model saved");

      const page = await popupOn("天气");
      await page.keyboard.press("x");
      await eventually(async () => /\(compatible\) 天气 here means the weather/.test((await inPopup(page, "[data-explanation]")) ?? ""), 8000, "explanation");
      const req = await last();
      expect(req!.key).toBe("Bearer sk-other-456");
      expect(req!.model).toBe("tiny-model");
    } finally {
      await ctx.bg({ type: "__saveSettings", patch: { ai: { provider: "claude", enabled: false } } });
    }
  });
});
