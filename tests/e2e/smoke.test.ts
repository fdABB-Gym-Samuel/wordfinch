import { afterAll, beforeAll, test } from "vitest";
import { forEachBrowser, launch, startFixtureServer, type Launched } from "./harness";

forEachBrowser((name) => {
  let ctx: Launched;
  let server: Awaited<ReturnType<typeof startFixtureServer>>;
  beforeAll(async () => { server = await startFixtureServer(); ctx = await launch(name); });
  afterAll(async () => { await ctx?.close(); await server?.close(); });

  test("content script runs", async () => {
    const page = await ctx.open(server.url("hello.html"));
    await page.waitForFunction(() => document.documentElement.dataset.glean === "ready", { timeout: 10_000 });
  });
});
