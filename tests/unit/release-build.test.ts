import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const content = resolve(import.meta.dirname, "../../.output/chrome-mv3/content-scripts/content.js");

test.skipIf(!existsSync(content))("release builds carry no test hooks and mark no pages", () => {
  const js = readFileSync(content, "utf8");
  expect(js).not.toContain("wordfinchTest");
  expect(js).not.toMatch(/wordfinch\s*=\s*["'`]ready["'`]/);
});
