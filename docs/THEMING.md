# Theming Wordfinch

Wordfinch has two built-in themes, and you can add your own CSS on top of either.

- **Finch** (the default): Wordfinch's own look, from its logo. A black notebook with a dot grid, bright
  gel-pen colours, the current item circled in pen, and the Recursive typeface.
- **Catppuccin Mocha**: the Catppuccin palette with flat panels and a blue accent.

Pick one under **Settings → Appearance → Theme**. A theme sets the colours, the accent, the font, the underline
colours and the tone colours. You can change any of these afterwards.

## Adding your own CSS

Go to **Settings → Appearance → Your own CSS**. Paste CSS and press **Apply**, or load a `.css` file. The same
CSS is used everywhere Wordfinch draws something:

| Where | What it is | How your CSS gets there |
|---|---|---|
| Wordfinch's pages | settings, setup guide, toolbar popup, the video file player | added after Wordfinch's own styles |
| The word popup | the dictionary popup on any page | added inside the popup (it lives in a shadow root, so page CSS can't reach it) |
| Pages you read | the underlines, readings and tone colours on words | added to the page, after Wordfinch's other styles there |
| Videos and lyrics | Wordfinch's subtitles, the transcript, Spotify lyric translations | the same page-level CSS |

On pages, your CSS sits next to the site's own CSS. Write selectors that only match Wordfinch's elements (see
[What you can style](#what-you-can-style)). A bare `p { … }` would restyle the site too.

Your CSS can be up to 200,000 characters. Administrators can set or lock it with the `theme.css` policy, like
any other setting (see `public/managed-schema.json`).

## Variables

Everything Wordfinch draws reads these custom properties. They are set on `:root` (Wordfinch's pages, pages
you read) and on `:host` (the popup). To override one everywhere, set it on both:

```css
:root, :host { --wordfinch-accent: #5B8DEF; }
```

### Colours

There are 26 colour slots, named after Catppuccin's so the two themes line up. You can also edit them one by
one under **Appearance → Theme colours**.

| Variable | Used for | Finch |
|---|---|---|
| `--wordfinch-base` | page and popup background | `#17181C` |
| `--wordfinch-mantle` | panels (settings sections) | `#1D1E23` |
| `--wordfinch-crust` | inputs; subtitle background | `#121317` |
| `--wordfinch-surface0` / `1` / `2` | buttons, borders, dividers (light to strong) | `#262830` / `#34363E` / `#45464E` |
| `--wordfinch-overlay0` / `1` / `2` | faint text: hints, keys | `#63615B` / `#7E7A72` / `#8E8A81` |
| `--wordfinch-text` | main text | `#ECE7DD` |
| `--wordfinch-subtext0` / `1` | secondary text | `#A8A397` / `#CDC7BA` |
| `--wordfinch-yellow` | the finch; Finch's accent | `#F5C400` |
| `--wordfinch-peach` | the beak (orange) | `#F08A24` |
| `--wordfinch-pink`, `--wordfinch-blue`, `--wordfinch-green`, `--wordfinch-mauve` | the logo's letters | `#E66B9D`, `#5B8DEF`, `#4FC3A1`, `#A78BFA` |
| `--wordfinch-red`, `--wordfinch-maroon`, `--wordfinch-teal`, `--wordfinch-sky`, `--wordfinch-sapphire`, `--wordfinch-lavender`, `--wordfinch-rosewater`, `--wordfinch-flamingo` | other colours | |

| Variable | Meaning |
|---|---|
| `--wordfinch-accent` | buttons, focus rings, the current item (Finch: yellow; Catppuccin: blue) |
| `--wordfinch-on-accent` | text on the accent |
| `--wordfinch-status-unknown`, `-learning`, `-known`, `-tracked`, `-ignored` | each status's colour: underlines and the popup's status buttons |
| `--wordfinch-class-1` … `--wordfinch-class-5` | tone colours (tones 1–4 and the neutral tone) |
| `--wordfinch-font` | the typeface of the popup, subtitles and Wordfinch's pages |

### The theme's look

These variables carry a theme's character, so you can tone a theme down or move its features to another one.

| Variable | What it does | Finch | Catppuccin |
|---|---|---|---|
| `--wordfinch-panel-image` | the panels' background pattern (the dot grid) | a `radial-gradient` | `none` |
| `--wordfinch-panel-image-size` | the pattern's spacing | `18px 18px` | `auto` |
| `--wordfinch-pen-radius` | the shape around the current item | a hand-drawn oval | `8px` |
| `--wordfinch-pen-tilt` | how far that shape is turned | `-1.5deg` | `0deg` |
| `--wordfinch-pen-width` | its line width | `2px` | `1px` |
| `--wordfinch-heading-line` | the line under section headings | the accent | `transparent` |
| `--wordfinch-heading-casual` | Recursive's handwritten style for headings and the popup's word, 0–1 | `1` | `0` |

### Underlines

Each word is a `wordfinch-word` element, and its underline is drawn from two variables:

| Variable | Default |
|---|---|
| `--wordfinch-underline` | the status's colour (set per status) |
| `--wordfinch-underline-width` | `2px` |

## What you can style

The `data-*` attributes and variables below are stable between versions. Class names inside the popup are
stable too. Class names on Wordfinch's own pages may change between versions.

### Words on pages

| Selector | What |
|---|---|
| `wordfinch-word` | a word Wordfinch read |
| `wordfinch-word[data-wordfinch-status="unknown"]` | by status: `unknown`, `learning`, `known`, `tracked`, `ignored` |
| `wordfinch-word ruby`, `wordfinch-word rt` | the reading above a word (pinyin, furigana) |
| `wordfinch-c[data-c="1"]` … `[data-c="5"]` | a character coloured by its tone |

### The word popup

| Selector | What |
|---|---|
| `[data-popup]` | the popup's box |
| `.headword`, `.reading`, `.variants` | the word, its reading, its other written forms |
| `.entries ol li` | meanings |
| `.sentence`, `.sentence mark` | the sentence it's from, and the word in it |
| `.statuses button[data-status="…"]`, `button.current` | the status buttons, and the word's current one |
| `[data-save]`, `[data-explain]`, `.explanation` | Save card, Explain, Claude's explanation |

### Subtitles, transcript and lyrics

| Selector | What |
|---|---|
| `[data-wordfinch-subs]` | the subtitle area over a video (`[data-mode="blurred"]` etc. for the translation setting) |
| `[data-wordfinch-line]` | the subtitle line |
| `[data-wordfinch-translation]` | the translation line under it |
| `[data-wordfinch-transcript]`, `[data-wordfinch-transcript] li[data-current]` | the transcript beside the video, and the line playing |
| `[data-wordfinch-toast]` | short messages over the video ("Shadowing: on") |
| `[data-wordfinch-lyric-tr]` | the translation under a Spotify lyric line |

### Wordfinch's pages

`:root[data-wordfinch-theme="finch"]` (or `"catppuccin"`) tells you which theme is in use, so you can style
the two differently. Settings sections are `section` elements with an `id` (`#dictionaries`, `#popup`,
`#appearance`, …).

## Examples

Thicker underlines, and a dotted one for words you're learning:

```css
wordfinch-word { --wordfinch-underline-width: 3px; }
wordfinch-word[data-wordfinch-status="learning"] {
  background: none;
  text-decoration: underline dotted var(--wordfinch-status-learning) 2px;
  text-underline-offset: 4px;
}
```

Highlighter marks instead of underlines:

```css
wordfinch-word[data-wordfinch-status] {
  background: linear-gradient(transparent 45%, color-mix(in srgb, var(--wordfinch-underline) 45%, transparent) 45% 92%, transparent 92%);
}
```

Bigger subtitles on a solid background:

```css
[data-wordfinch-line] { font-size: 34px; background: #000; }
[data-wordfinch-translation] { font-size: 20px; }
```

Finch's colours without the notebook (no dot grid, no pen circle):

```css
:root, :host {
  --wordfinch-panel-image: none;
  --wordfinch-pen-radius: 8px;
  --wordfinch-pen-tilt: 0deg;
  --wordfinch-heading-line: transparent;
  --wordfinch-heading-casual: 0;
}
```

A light popup and light pages:

```css
:root, :host {
  --wordfinch-base: #FBFAF7; --wordfinch-mantle: #F3F1EC; --wordfinch-crust: #ECE9E2;
  --wordfinch-surface0: #E2DED5; --wordfinch-surface1: #D3CEC3; --wordfinch-surface2: #BDB7AA;
  --wordfinch-text: #1F1E1B; --wordfinch-subtext0: #615D55; --wordfinch-subtext1: #46433D;
  --wordfinch-overlay1: #8A857B;
  --wordfinch-accent: #B98F00; --wordfinch-on-accent: #FFFFFF;
}
```

A different typeface (it has to be installed on your computer):

```css
:root, :host { --wordfinch-font: "Atkinson Hyperlegible", sans-serif; }
```

Or set it under **Appearance → Font**.

## The typeface

Finch uses [Recursive](https://www.recursive.design/) by Arrow Type. It's shipped with Wordfinch under the
SIL Open Font License 1.1 (`public/fonts/OFL.txt`), so nothing is downloaded. It covers Latin scripts.
Other scripts (Chinese, Japanese, Cyrillic, …) use your system's fonts.
