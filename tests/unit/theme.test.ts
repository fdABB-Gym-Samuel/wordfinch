import { expect, test } from "vitest";
import { DEFAULT_SETTINGS } from "../../src/core/settings";
import { themeCss } from "../../src/ui/theme";

test("theme variables come from settings", () => {
  const css = themeCss(DEFAULT_SETTINGS);
  expect(css).toContain("--glean-status-unknown: #f38ba8");
  expect(css).toContain("--glean-class-2: #fab387");
  expect(css).toContain("--glean-base: #1e1e2e");
  expect(css).toContain("--glean-font: sans-serif");
});

test("statuses without a colour get a neutral one in the popup", () => {
  expect(themeCss(DEFAULT_SETTINGS)).toContain("--glean-status-known: #a6adc8");
});

test("a font name can't break out of the declaration", () => {
  const css = themeCss({ ...DEFAULT_SETTINGS, theme: { ...DEFAULT_SETTINGS.theme, font: "x; } body { color: red" } });
  expect(css).not.toContain("}  body");
  expect(css).not.toMatch(/;\s*}\s*body/);
});
