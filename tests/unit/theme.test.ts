import { expect, test } from "vitest";
import { DEFAULT_SETTINGS, mergeSettings, THEMES } from "../../src/core/settings";
import { themeCss, userCss } from "../../src/ui/theme";

test("theme variables come from settings: the Finch theme by default, from the logo", () => {
  const css = themeCss(DEFAULT_SETTINGS);
  expect(DEFAULT_SETTINGS.theme.preset).toBe("finch");
  expect(css).toContain("--wordfinch-base: #17181C");          // the logo's tile
  expect(css).toContain("--wordfinch-yellow: #F5C400");        // the finch
  expect(css).toContain("--wordfinch-status-unknown: #E66B9D");
  expect(css).toContain("--wordfinch-accent: var(--wordfinch-yellow)");
  expect(css).toContain("--wordfinch-font: Recursive, system-ui, sans-serif");
  // the dot grid and the pen circle are variables, so custom CSS can change them
  expect(css).toMatch(/--wordfinch-panel-image: radial-gradient/);
  expect(css).toMatch(/--wordfinch-pen-radius: 50%/);
});

test("Catppuccin Mocha stays a theme: its colours, blue accent, flat panels", () => {
  const s = mergeSettings(DEFAULT_SETTINGS, { theme: { preset: "catppuccin", ...THEMES.catppuccin.theme } }).settings;
  const css = themeCss(s);
  expect(css).toContain("--wordfinch-base: #1e1e2e");
  expect(css).toContain("--wordfinch-accent: var(--wordfinch-blue)");
  expect(css).toContain("--wordfinch-panel-image: none");
  expect(THEMES.catppuccin.statusColors.unknown).toBe("#f38ba8");
});

test("statuses without a colour get a neutral one in the popup", () => {
  expect(themeCss(DEFAULT_SETTINGS)).toContain(`--wordfinch-status-known: ${DEFAULT_SETTINGS.theme.colors.subtext0}`);
});

test("a font name can't break out of the declaration", () => {
  const css = themeCss({ ...DEFAULT_SETTINGS, theme: { ...DEFAULT_SETTINGS.theme, font: "x; } body { color: red" } });
  expect(css).not.toMatch(/;\s*}\s*body/);
});

test("your own CSS: kept as written, but it can't close the style element it goes in", () => {
  const s = mergeSettings(DEFAULT_SETTINGS, { theme: { css: "wordfinch-word { font-weight: 600 } </style><script>x</script>" } }).settings;
  expect(userCss(s)).toContain("wordfinch-word { font-weight: 600 }");
  expect(userCss(s)).not.toMatch(/<\/style/i);
  expect(mergeSettings(DEFAULT_SETTINGS, { theme: { css: "a".repeat(200_001) } }).errors).toHaveLength(1);   // too long
  expect(mergeSettings(DEFAULT_SETTINGS, { theme: { preset: "neon" } }).errors).toHaveLength(1);
  expect(mergeSettings(DEFAULT_SETTINGS, { theme: { accent: "chartreuse" } }).errors).toHaveLength(1);
});
