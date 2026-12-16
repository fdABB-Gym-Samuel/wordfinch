---
version: 1
slug: "src-ui-options-svelte"
primary_target: "src/ui/Options.svelte"
related_targets: ["src/ui/Setup.svelte","src/ui/Toolbar.svelte","src/ui/WordPopup.svelte"]
---

# Wordfinch's own surfaces: settings, setup guide, toolbar popup, word popup, subtitles

Mode: operate. Audience: language learners configuring Wordfinch and reading/watching with it (PRODUCT.md).
Job: find a setting, install a dictionary, connect Anki; look a word up without losing the page.
Constraints: injected UI lives in shadow DOM or namespaced data attributes; status colours carry meaning;
everything themeable through CSS variables (docs/THEMING.md is the public contract); Catppuccin stays a choice.

## Direction contract

THESIS: Wordfinch's pages and popup are a learner's black-paper notebook written in gel pens, refusing the
grey-panel-plus-blue-accent extension default.

OWN-WORLD: The logo's night tile (#17181C) as ground, panels on a dot grid, gel-pen colours from the logo
(finch yellow accent, pink unknown, yellow learning, violet tracked, orange, blue, teal), Recursive with its
casual axis for headings and the popup's word, workhorse Recursive text elsewhere.

STORY: The learner sees where they are (the current section circled in pen), finds each setting in a plain
row, installs or adjusts, and on any page clicks a word to see its meaning and status circled in its colour.

FIRST VIEWPORT: Settings: left section list with the current section circled in yellow pen; sections as
dot-grid panels with pen-underlined headings; primary actions as yellow buttons, right-aligned figures.

FORM: Dot grid (variation of "Gel pens on black", the rolled direction, list position 4 of the grounded list),
seed:bf5ddc547bba83a2.

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
