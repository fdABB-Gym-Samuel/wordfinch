// The theme as CSS: custom properties for every surface (Wordfinch's pages, the popup, underlines and
// subtitles on pages), the theme's look (Finch's dot grid and pen marks), the bundled font, and the person's
// own CSS. docs/THEMING.md documents all of it for custom CSS.
import type { Settings } from "../core/settings";
import { STATUSES } from "../core/types";

const safe = (v: string) => v.replace(/[;{}<>\n\r\\]/g, "");

/** Each theme's look, as variables (so custom CSS can change them like any colour). */
const LOOKS: Record<Settings["theme"]["preset"], Record<string, string>> = {
  // a black notebook with a dot grid; the current item circled in gel pen; headings in Recursive's casual style
  finch: {
    "panel-image": "radial-gradient(circle, var(--wordfinch-surface1) 1.15px, transparent 1.45px)",
    "panel-image-size": "18px 18px",
    "pen-radius": "50% 44% 52% 46% / 60% 52% 58% 48%",
    "pen-tilt": "-1.5deg",
    "pen-width": "2px",
    "heading-line": "var(--wordfinch-accent)",
    "heading-casual": "1",
  },
  catppuccin: {
    "panel-image": "none",
    "panel-image-size": "auto",
    "pen-radius": "8px",
    "pen-tilt": "0deg",
    "pen-width": "1px",
    "heading-line": "transparent",
    "heading-casual": "0",
  },
};

/** CSS custom properties for Wordfinch's UI, from the settings. */
export function themeCss(settings: Settings): string {
  const t = settings.theme;
  const vars: string[] = [];
  for (const [k, v] of Object.entries(t.colors)) vars.push(`--wordfinch-${k}: ${safe(v)}`);
  vars.push(`--wordfinch-accent: var(--wordfinch-${safe(t.accent)})`, "--wordfinch-on-accent: var(--wordfinch-base)");
  vars.push(`--wordfinch-font: ${safe(t.font)}`);
  for (const [k, v] of Object.entries(LOOKS[t.preset] ?? LOOKS.finch)) vars.push(`--wordfinch-${k}: ${v}`);
  for (const s of STATUSES) vars.push(`--wordfinch-status-${s}: ${safe(settings.statusColors[s] ?? t.colors.subtext0)}`);
  settings.readings.classColors.forEach((c, i) => vars.push(`--wordfinch-class-${i + 1}: ${safe(c)}`));
  return `:host, :root { ${vars.join("; ")}; }`;
}

/** The person's own CSS, as written, except that it can't end the <style> it's put in. */
export function userCss(settings: Settings): string {
  return settings.theme.css.replace(/<\/?style/gi, "");
}

/** On a page: the person's own CSS stays after Wordfinch's other styles there (subtitles and lyrics add theirs
 *  later), so it wins over them. */
export function keepUserCssLast(): void {
  const own = document.querySelector("style[data-wordfinch-user-css]");
  if (own && own.nextElementSibling) own.parentNode?.append(own);
}

/** Recursive (OFL), shipped with Wordfinch; base is where the extension's files are (browser.runtime.getURL). */
export function fontFaces(base: (path: string) => string): string {
  const face = (file: string, range: string) => `@font-face { font-family: "Recursive"; font-style: oblique 0deg 15deg;
  font-weight: 300 1000; font-display: swap; src: url("${base(`/fonts/${file}`)}") format("woff2"); unicode-range: ${range}; }`;
  return [
    face("recursive-latin.woff2", "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"),
    face("recursive-latin-ext.woff2", "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF"),
  ].join("\n");
}
