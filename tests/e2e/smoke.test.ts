import { afterAll, beforeAll, expect, test } from "vitest";
import { forEachBrowser, launch, startFixtureServer, type FixtureServer, type Launched } from "./harness";

forEachBrowser((name) => {
  let ctx: Launched;
  let server: FixtureServer;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name, server); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });

  test("content script runs", async () => {
    await ctx.open(server.url("hello.html"));   // waits for the ready marker
  });

  test("background loads the dictionary and answers", async () => {
    const entries = await ctx.bg<{ headword: string; reading: string }[]>({ type: "lookup", lang: "zh", text: "學習" });
    expect(entries[0]).toMatchObject({ headword: "学习", reading: "xuéxí" });
  });
});
