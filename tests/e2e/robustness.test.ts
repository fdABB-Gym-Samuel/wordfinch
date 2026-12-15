// Cases from the final review: live text, shadow-DOM editors, failed requests,
// hidden text, ruby stability, and pages faking input.
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { Page } from "puppeteer-core";
import { forEachBrowser, launch, relay, startFixtureServer, type FixtureServer, type Launched } from "./harness";
import { eventually, popupText, rangesIn, sleep, wordCenter } from "./page-helpers";

const EMPTY = { format: "wordfinch-statuses", version: 1, statuses: [] };

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });
  beforeEach(async () => {
    await ctx.bg({ type: "importStatuses", data: EMPTY, mode: "replace" });
    await ctx.bg({ type: "__saveSettings", patch: { readings: { ruby: "off", colors: "off" } } });
  });

  const ready = async (file: string, word = "学习") => {
    const page = await ctx.open(server.url(file));
    await eventually(async () => (await rangesIn(page, "wordfinch-unknown")).includes(word), 5000, "page painted");
    return page;
  };
  const statusOf = async (word: string) => {
    const ex = await ctx.bg<{ statuses: { key: string; status: string }[] }>({ type: "exportStatuses" });
    return ex.statuses.find((s) => s.key === word)?.status ?? "unknown";
  };

  test("a status change right after text shrank still updates the rest of the page", async () => {
    const page = await ready("live.html");
    const errors: string[] = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });   // Chromium shows content-script errors here
    // #a keeps changing like a live counter (long, short, long, …), so wordfinch's tokens for it are
    // often out of date; a status change must still reach #b.
    await page.evaluate(() => {
      const t = document.querySelector("#a")!.firstChild as Text;
      const long = t.data;
      (window as unknown as { __flip: unknown }).__flip = setInterval(() => { t.data = t.data.length > 1 ? "学" : long; }, 3);
    });
    await sleep(200);
    const bShows = (status: string) => page.evaluate((st) =>
      Array.from(document.querySelectorAll("#b wordfinch-word")).some((w) => w.textContent === "中文" && (w as HTMLElement).dataset.wordfinchStatus === st), status);
    for (const status of ["known", "learning", "known", "learning", "known", "learning"]) {
      await ctx.bg({ type: "setStatus", lang: "zh", changes: { 中文: status } });
      await eventually(() => bShows(status), 2000, `中文 in #b shown as ${status}`);
      await sleep(300);
    }
    expect(errors.filter((e) => /IndexSizeError/.test(e))).toEqual([]);
    await page.evaluate(() => clearInterval((window as unknown as { __flip: number }).__flip as never));
    await sleep(800);
    expect(["我想你们在家里学习中文。", "学"]).toContain(await page.evaluate(() => document.querySelector("#a")!.textContent));
  });

  test("typing in a shadow-DOM editor is never taken over", async () => {
    const page = await ready("shadow-input.html");
    const c = await wordCenter(page, "#s1", "学习");
    const input = await page.evaluateHandle(() => document.querySelector("comment-box")!.shadowRoot!.querySelector("input")!);
    await (input as unknown as { click(): Promise<void> }).click();
    await page.mouse.move(c.x, c.y);
    await page.keyboard.down("Shift");      // e.g. an IME switching mode
    await page.keyboard.up("Shift");
    await page.keyboard.type("t3i");
    expect(await page.evaluate(() => document.querySelector("comment-box")!.shadowRoot!.querySelector("input")!.value)).toBe("t3i");
    expect(await statusOf("学习")).toBe("unknown");
  });

  test("text is painted after analyze requests fail for a while", async () => {
    await ctx.bg({ type: "__failAnalyze", count: 2 });
    await ready("zh-simple.html");
  });

  test("hidden text is left out of the score and of mark-all-known", async () => {
    const page = await ready("hidden.html");
    await sleep(1500);
    const unknown = await relay<{ keys: string[] }>(page, { type: "__collectUnknown" });
    expect(unknown.keys).toContain("学习");
    expect(unknown.keys).not.toContain("天气");
    expect(unknown.keys).not.toContain("经济");
    const score = await relay<{ total: number }>(page, { type: "__score" });
    expect(score.total).toBeLessThan(10);
  });

  test("other words stay put when one word's status changes", async () => {
    await ctx.bg({ type: "__saveSettings", patch: { readings: { ruby: "unknown" } } });
    const page = await ctx.open(server.url("zh-simple.html"));
    await eventually(async () => page.evaluate(() => Array.from(document.querySelectorAll("rt"), (r) => r.textContent).includes("xué")), 3000, "ruby");
    await page.evaluate(() => {
      for (const w of document.querySelectorAll("wordfinch-word")) if (w.textContent?.startsWith("家")) (w as HTMLElement & { __mark?: number }).__mark = 1;
    });
    await ctx.bg({ type: "setStatus", lang: "zh", changes: { 学习: "known" } });
    await eventually(async () => page.evaluate(() => !Array.from(document.querySelectorAll("rt"), (r) => r.textContent).includes("xué")), 3000, "xué gone");
    expect(await page.evaluate(() => Array.from(document.querySelectorAll("wordfinch-word"))
      .some((w) => (w as HTMLElement & { __mark?: number }).__mark === 1 && w.querySelector("rt")?.textContent === "jiā"))).toBe(true);
    expect(await rangesIn(page, "wordfinch-known")).toContain("学习");
  });

  test("pages can't fake clicks or keys to change statuses", async () => {
    const page = await ready("zh-simple.html");
    const c = await wordCenter(page, "#s1", "学习");
    await page.evaluate(({ x, y }) => {
      document.elementFromPoint(x, y)!.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }));
    }, c);
    await sleep(500);
    expect(await popupText(page)).toBeNull();
    await page.mouse.click(c.x, c.y);       // a real click opens it
    await eventually(async () => (await popupText(page))?.includes("学习") ?? false, 3000, "popup");
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "3", bubbles: true })));
    await sleep(500);
    expect(await statusOf("学习")).toBe("unknown");
  });
});
