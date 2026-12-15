import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const content = resolve(import.meta.dirname, "../../.output/chrome-mv3/content-scripts/content.js");

test.skipIf(!existsSync(content))("release builds carry no test hooks and mark no pages", () => {
  const js = readFileSync(content, "utf8");
  expect(js).not.toContain("wordfinchTest");
  expect(js).not.toMatch(/wordfinch\s*=\s*["'`]ready["'`]/);
});

const output = resolve(import.meta.dirname, "../../.output");

test.skipIf(!existsSync(content))("both builds have the finch icon at every size the browsers ask for", () => {
  for (const target of ["chrome-mv3", "firefox-mv3"]) {
    const manifest = JSON.parse(readFileSync(resolve(output, target, "manifest.json"), "utf8"));
    for (const size of ["16", "32", "48", "96", "128"]) {
      expect(manifest.icons?.[size], `${target} icons.${size}`).toBeTruthy();
      expect(existsSync(resolve(output, target, manifest.icons[size])), `${target} ${manifest.icons[size]}`).toBe(true);
      expect(manifest.action?.default_icon?.[size], `${target} action ${size}`).toBeTruthy();
    }
  }
});
