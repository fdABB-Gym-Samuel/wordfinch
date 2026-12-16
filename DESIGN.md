---
name: Wordfinch
description: A learner's black-paper notebook written in gel pens, laid over other people's pages and videos.
colors:
  base: "#17181C"
  mantle: "#1D1E23"
  crust: "#121317"
  surface0: "#262830"
  surface1: "#34363E"
  surface2: "#45464E"
  overlay0: "#63615B"
  overlay1: "#7E7A72"
  overlay2: "#8E8A81"
  text: "#ECE7DD"
  subtext1: "#CDC7BA"
  subtext0: "#A8A397"
  yellow: "#F5C400"
  peach: "#F08A24"
  pink: "#E66B9D"
  mauve: "#A78BFA"
  blue: "#5B8DEF"
  green: "#4FC3A1"
  teal: "#5FD0C0"
  red: "#E8596A"
typography:
  display:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "36px"
    fontWeight: 650
    lineHeight: 1.1
    letterSpacing: "-0.02em"
    fontFeature: "tnum"
  headword:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 650
    lineHeight: 1.15
    fontVariation: "'CASL' 1"
  headline:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 650
    letterSpacing: "-0.01em"
    fontVariation: "'CASL' 1"
  title:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 650
    fontVariation: "'CASL' 1"
  body:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  caption:
    fontFamily: "Recursive, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.45
  mono:
    fontFamily: "ui-monospace, monospace"
    fontSize: "12px"
    lineHeight: 1
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  list: "10px"
  lg: "12px"
  pill: "99px"
  pen: "50% 44% 52% 46% / 60% 52% 58% 48%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "18px"
  xl: "28px"
  2xl: "40px"
components:
  button:
    backgroundColor: "{colors.surface0}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "5px 10px"
  button-hover:
    backgroundColor: "{colors.surface1}"
  button-primary:
    backgroundColor: "{colors.yellow}"
    textColor: "{colors.base}"
    rounded: "{rounded.md}"
    padding: "5px 10px"
  button-primary-disabled:
    backgroundColor: "{colors.surface0}"
    textColor: "{colors.subtext0}"
  button-danger:
    backgroundColor: "{colors.surface0}"
    textColor: "{colors.red}"
    rounded: "{rounded.md}"
    padding: "5px 10px"
  input:
    backgroundColor: "{colors.crust}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "5px 10px"
  panel:
    backgroundColor: "{colors.mantle}"
    textColor: "{colors.text}"
    rounded: "{rounded.lg}"
    padding: "18px 20px"
  toc-link:
    textColor: "{colors.subtext0}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "5px 10px"
  toc-link-current:
    textColor: "{colors.text}"
    rounded: "{rounded.pen}"
  word-popup:
    backgroundColor: "{colors.base}"
    textColor: "{colors.text}"
    rounded: "{rounded.lg}"
    padding: "12px 14px"
  popup-button:
    backgroundColor: "{colors.surface0}"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    padding: "3px 8px"
  status-current:
    rounded: "{rounded.pen}"
    padding: "3px 10px"
  badge:
    textColor: "{colors.green}"
    rounded: "{rounded.pill}"
    padding: "1px 8px"
  subtitle-line:
    backgroundColor: "{colors.crust}"
    rounded: "{rounded.sm}"
    padding: "2px 12px"
---

# Design System: Wordfinch

## Overview

**Creative North Star: "The Gel-Pen Notebook"**

Wordfinch's own pages and its word popup are a learner's black-paper notebook written in gel pens. The ground is the logo's night tile; settings sections are panels of dotted paper; the pens are the logo's colours, finch yellow first, then the pink, violet, blue and teal of its letters and the orange of the beak. The one thing the learner is looking at right now (the section in the side list, a word's status) is circled by hand in pen, and every section heading is underlined once in the same pen. Headings and the popup's word are written in Recursive's casual axis; everything else is Recursive's plain text cut.

The notebook serves the content, never competes with it. On other people's pages Wordfinch draws only thin underlines and a compact popup; over video it draws subtitles on a translucent well of the theme's darkest ink. The look is carried entirely by CSS custom properties, so a person can keep Finch's colours and drop the notebook, or switch to the **Catppuccin Mocha** preset (Catppuccin's palette, flat panels, blue accent, boxed rather than circled current item). `docs/THEMING.md` is the public contract for every variable named here; this file records how Finch uses them and never overrides that contract.

The world rejects the grey-panel-plus-blue-accent browser-extension default: Finch's accent is yellow, blue is reserved for links.

**Key Characteristics:**
- Near-black warm ground (the night tile), warm off-white ink, no light mode in the shipped presets.
- Gel-pen accents straight from the logo; yellow is the single action colour.
- Dot-grid panels (18px pitch) on Wordfinch's own pages only.
- A hand-drawn, slightly tilted pen oval marks the one current item.
- Recursive throughout; casual axis on headings and the popup headword.
- Flat surfaces; one ambient shadow, on the floating popup.

## Colors

A warm night palette: near-black ground in three tonal steps, warm paper-white ink, and saturated gel-pen colours that each carry one meaning. Token keys are the Catppuccin slot names the theme system and custom CSS use (`--wordfinch-<slot>`); the Catppuccin Mocha preset fills the same slots with its own values.

### Primary
- **Finch Yellow** (`yellow`, #F5C400): the accent (`--wordfinch-accent`). Primary buttons, focus rings, the pen circle and heading underline, the popup's reading, the learning status. Text on it is the night tile (`--wordfinch-on-accent` = base).
- **Beak Orange** (`peach`, #F08A24): warnings and locked-by-policy notes, Anki offline states, tone 2.

### Secondary (the logo's letters)
- **Letter Pink** (#E66B9D): the unknown status, tone 1.
- **Letter Violet** (`mauve`, #A78BFA): the tracked status.
- **Letter Blue** (#5B8DEF): links, Anki syncing, tone 4.
- **Letter Teal** (`green`, #4FC3A1): success: installed badge, "done" chips, Save card, the known-share meter, Anki connected, tone 3.
- **Error Red** (#E8596A): danger buttons and error states.

### Neutral
- **Night Tile** (`base`, #17181C): page and popup background.
- **Panel Ink** (`mantle`, #1D1E23): settings and setup panels.
- **Well** (`crust`, #121317): text inputs and the subtitle backing.
- **Surfaces** (`surface0` / `1` / `2`, #262830 / #34363E / #45464E): button fills, borders and dividers, from light to strong; `surface1` is also the dot colour.
- **Faint Ink** (`overlay0` / `1` / `2`): input hover borders and the popup's close cross. Readable small text (placeholders, keys, the frequency band) uses `subtext0` instead.
- **Paper White** (`text`, #ECE7DD) and **Soft Ink** (`subtext1` #CDC7BA, `subtext0` #A8A397): main and secondary text.

### Named Rules
**The One Pen Rule.** Finch Yellow is the only action colour. Every primary button, focus ring, heading underline and current-section mark uses `--wordfinch-accent`; no second accent appears on Wordfinch's own pages.

**The Colour Means Something Rule.** A gel-pen colour other than the accent always carries a meaning (a word status, a tone, success, warning, error, link). Status colours come from `--wordfinch-status-*` and tone colours from `--wordfinch-class-*`, both user-configurable; the defaults are unknown pink, learning yellow, tracked violet, known and ignored with no underline, and tones pink, orange, teal, blue, then `subtext0` for the neutral tone.

## Typography

**Display and Body Font:** Recursive (bundled under the OFL, Latin and Latin Extended subsets, weight 300 to 1000, oblique 0 to 15deg), falling back to `system-ui, sans-serif`; other scripts use the system's fonts. **Mono:** `ui-monospace` for keys, code and the custom-CSS editor. The face is set through `--wordfinch-font`, so the person's choice applies to pages, popup and subtitles alike.

Recursive's casual axis (`CASL`, driven by `--wordfinch-heading-casual`, 1 in Finch, 0 in Catppuccin) gives headings and the popup headword a handwritten pen feel while body text stays the plain linear cut.

### Hierarchy
- **Display** (650, 36px, 1.1, -0.02em, tabular figures): the toolbar popup's known-share figure only.
- **Headword** (650, 28px, 1.15, casual): the word in the dictionary popup.
- **Headline** (650, 22px, -0.01em, casual): page titles (`h1`).
- **Title** (650, 17px, casual): section headings, underlined once in pen. Setup steps use 18px.
- **Body** (400, 14px, 1.5): everything on Wordfinch's pages; the popup uses 1.45 line-height.
- **Label** (13px): side list, toolbar notes, sub-headings inside sections (600, `subtext1`).
- **Caption** (12 to 12.5px): descriptions, sizes, badges, popup buttons, locked notes.
- **Subtitles** (`--wordfinch-sub-size`, default 26px, 1.7; translation at 0.62 of it): over video, in white.

## Layout

Settings: a centred grid (max 1080px; padding 28px 24px 64px) that at 1000px and wider becomes a 190px sticky side list beside a content column of at most 760px, with a 40px gap; below 1000px the side list is hidden. Setup guide: a single 760px column. Toolbar popup: a fixed 320px column, 12px between blocks. Rows are flex rows with 8px gaps that wrap; settings grids are `max-content 1fr` label/control pairs with 6px by 18px gaps. Figures (sizes, counts) are right-aligned with tabular numerals. Panels stack with 18px between them.

## Elevation & Depth

Flat with tonal layering: night tile, then panel ink, then the darker well for inputs, separated by 1px `surface0` and `surface1` borders. The dot grid is texture, not depth.

**Shadow Vocabulary:**
- `popup-ambient` (`0 14px 34px -10px rgb(0 0 0 / 0.55)`): the word popup only, which floats over an unknown page.

**The Paper Lies Flat Rule.** Nothing on Wordfinch's own pages casts a shadow; only the word popup, which sits over someone else's page, is lifted.

## Shapes

Soft rectangles: controls at 8px (`--wf-radius`), panels and the popup at 12px (`--wf-radius-lg`), lists at 10px, small popup buttons, side-list links and subtitle lines at 6px, keys and inline code at 4px, chips and meters fully round. The one organic shape is the pen oval (`--wordfinch-pen-radius`, `50% 44% 52% 46% / 60% 52% 58% 48%`, turned `-1.5deg`, drawn 2px). It is drawn as a `::before` overlay (inset a few pixels outside the label) and only the overlay is tilted: the label stays upright and sharp, and the item keeps its size. The other organic shape is the heading underline (2.5px, slightly uneven `0 0 40% 60% / 0 0 6px 8px` corners). Panels carry the dot grid: `radial-gradient(circle, surface1 1.15px, transparent 1.45px)` at 18px by 18px, offset 9px.

**The Circled Once Rule.** Only the current item gets the pen oval (the section being read, the word's status); one per group, never decorative.

## Components

**Buttons.** Plain and quiet. `surface0` fill, 1px `surface1` border, 8px radius, 5px 10px; hover fills `surface1`; active nudges down 1px; focus shows a 2px accent outline offset 2px; disabled at 0.5 opacity. **Primary** is Finch Yellow with night-tile text at 700, hovering to the accent mixed 85% with paper white; disabled, it is never a faded yellow but a plain `surface0` button with a `subtext0` label and a border of the accent mixed 35% into `surface1`, at full opacity. **File inputs** show their selector as a plain button (13px, `surface0`, `surface1` border, 8px radius, 4px 10px) with the file name in `subtext0`. **Danger** keeps the plain fill with red text and a 60% red border. A chevron toggle (28px square, inline SVG chevron that turns 180deg when open) reveals a row's details.

**Inputs.** Text fields and selects sit in the well (`crust`) with a `surface1` border; hover raises the border to `overlay0`; focus turns the border yellow with no offset. Checkboxes and radios are 15px with the accent colour.

**Panels (settings sections).** Panel ink on the dot grid, 1px `surface0` border, 12px radius, 18px 20px padding; the `h2` is underlined in pen.

**Side list.** Subtext links at 13.5px; hover fills `mantle`; the current section, in `text`, is circled in the pen oval in yellow (a tilted `::before` around the upright label).

**Dictionary list.** A bordered list on the night tile (10px radius), rows split by `surface0` hairlines, name and description left, size and actions right; installed rows tinted 6% teal and marked by a teal outline pill.

**Word popup (signature).** Night tile, 1px `surface1` border, 12px radius, ambient shadow, 12px 14px. Casual headword, then variants in `subtext0` and the reading in the accent, with the frequency band in `subtext0` and an inline SVG close cross (12px, `overlay1`, `text` on hover) at the right; meanings as a numbered list; the source sentence below a hairline with the word in bold, underlined in `subtext0`. Status buttons fill the width, their key hints in `subtext0`; the current status is labelled in its own colour (`--c`) over a 12% tint, its border cleared, and circled by a tilted pen oval in that colour drawn as `::before`, so the label stays upright and the button keeps its size. Save card is outlined in teal, Explain in the accent.

**Word underlines.** A 2px line in the status colour (`--wordfinch-underline-width`), inset 1px each side so neighbouring words keep separate lines, drawn as a background so the page never reflows.

**Subtitles.** Lines in white on an 80% `crust` well, 6px radius, centred 11% above the player's bottom; the translation smaller beneath, optionally blurred until hovered.

**Toolbar popup.** Site chip, the display figure with a 6px teal-on-red meter, a full-width primary action, and an Anki status dot (teal connected, blue syncing, orange offline, red error).

## Do's and Don'ts

### Do:
- **Do** read every colour, radius and the font through the `--wordfinch-*` variables documented in `docs/THEMING.md`, so both presets and custom CSS keep working.
- **Do** use Finch Yellow (#F5C400) for the single primary action in a view, with night-tile text.
- **Do** mark the one current item with `.pen-current` (a `::before` oval from the pen variables, coloured by `--pen-colour`, accent by default), never a bespoke shape, and never by rotating the label itself.
- **Do** draw icons as inline SVG with `currentColor` strokes (the chevron, the close cross).
- **Do** put the dot grid on panels through `--wordfinch-panel-image`, so flat themes can turn it off.
- **Do** keep injected UI (popup, subtitles, underlines) scoped to shadow DOM or `data-wordfinch-*` selectors.
- **Do** right-align figures and set them in tabular numerals.

### Don't:
- **Don't** add a second accent or make blue the accent in Finch; blue (#5B8DEF) is for links.
- **Don't** use a gel-pen colour decoratively; each one already means a status, tone or state.
- **Don't** add shadows to Wordfinch's own pages; only the word popup is lifted (`0 14px 34px -10px rgb(0 0 0 / 0.55)`).
- **Don't** circle more than one item per group, or circle anything that is not current.
- **Don't** let underlines change a word's box (no borders or padding on `wordfinch-word`); keep them as a background line.
- **Don't** hard-code Finch hex values in components; the Catppuccin Mocha preset must restyle everything by swapping slot values.
