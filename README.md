# glean

A browser extension for Firefox and Chromium that turns the pages you read into
study material. Every word in the language you're learning is underlined by
how well you know it, a popup shows its dictionary entry, and each page gets a
comprehension score. No account, no server: everything stays in your browser.

Chinese (simplified and traditional) is the first language. The core knows
nothing about Chinese; a language is a *pack* (see [Adding a language](#adding-a-language)).

Status: phase 1 (the page reader). Next are Anki (your review history decides
which words you know; new cards go to Anki), then YouTube subtitles. See
`docs/superpowers/specs/2026-12-14-glean-design.md`.

## What it does

- **Underlines** each word by status: unknown (red), learning (yellow),
  tracked (mauve); known and ignored words aren't underlined. Colours and
  which statuses show are settings. Every word has its own underline, like
  Migaku: words near the screen are wrapped in `<glean-word>` elements. Nothing
  moves, links still work, and inputs and editors are never touched. If a site
  changes or removes its text, glean follows. Pages without Chinese are left
  completely alone.
- **Dictionary popup:** hold Shift and point at a word, or click a word that
  isn't a link. It shows the word (and its traditional form), pinyin, how
  common it is, every meaning, and the sentence it's in. Select text to look
  up a phrase. In the popup: `1` unknown, `2` learning, `3` known,
  `t` track, `i` ignore, `Esc` close.
- **Reading aids:** pinyin above unknown or all words, and tone colours
  (always or for the word under the pointer). Both off by default.
- **Toolbar button:** the page's comprehension score (share of words you know),
  how many unknown words it has, "mark remaining unknown as known" (with undo),
  and a switch to turn glean off for the site. The badge on the button shows
  the score.
- **Settings page:** everything above, plus export/import of your word statuses
  (a JSON file) and importing a word list (one word per line, or a column of a
  CSV/TSV file such as an Anki export).

Words are stored by their simplified form, so a word you know in simplified is
also known in traditional.

## Install

### Firefox with Nix (NixOS / Home Manager)

Release Firefox only installs add-ons signed by Mozilla. Signing is free and
the add-on stays private ("unlisted"); do it once per version:

1. Create an API key at <https://addons.mozilla.org/developers/addon/api/key/>.
2. `AMO_JWT_ISSUER=… AMO_JWT_SECRET=… nix develop -c scripts/sign-firefox.sh`
   prints the signed `.xpi`.
3. Upload it as a release asset, e.g. `glean-0.1.0.xpi` on a GitHub release.

Then force-install it with the same `ExtensionSettings` policy used for other
add-ons, pointing at the signed file in the Nix store:

```nix
programs.firefox.policies.ExtensionSettings."glean@fdabb-gym-samuel" = {
  install_url = "file://${pkgs.fetchurl {
    url = "https://github.com/<you>/glean/releases/download/v0.1.0/glean-0.1.0.xpi";
    hash = "sha256-…";   # nix-prefetch-url <url>, or build once and copy the hash from the error
  }}";
  installation_mode = "force_installed";
};
```

For a new version, sign it, upload it and change `url` and `hash`.

Settings can come from your config too (they're shown locked on the settings
page). Any key from the settings page works, with the names in
`src/core/settings.ts`:

```nix
programs.firefox.policies."3rdparty".Extensions."glean@fdabb-gym-samuel" = {
  theme.font = "Noto Sans CJK SC";
  readings = { ruby = "unknown"; colors = "hover"; };
  popup.hoverModifier = "Alt";
};
```

Turning an underline off (`null`) can only be done on the settings page.

### Firefox without Nix

Build (`pnpm install && pnpm build`), sign with `scripts/sign-firefox.sh` (it
needs `web-ext` and Nix; or run `web-ext sign --channel unlisted --source-dir
.output/firefox-mv3 …` yourself), then open the `.xpi` in Firefox.

For development, `pnpm dev` (or `web-ext run -s .output/firefox-mv3`) starts a
Firefox with the add-on loaded temporarily.

### Chromium

`nix build` (or `pnpm build`), then on `chrome://extensions` turn on developer
mode and *Load unpacked* `result/chromium` (or `.output/chrome-mv3`).
Policies can force-install it and set its settings the same way as Firefox
(`3rdparty.extensions.<id>`).

## Develop

```sh
nix develop          # node, pnpm, Firefox, Chromium, web-ext
pnpm install
pnpm test            # unit tests (Vitest)
pnpm e2e             # builds the test build and runs it in real Firefox and Chromium
pnpm check           # type check
nix build            # result/firefox, result/chromium and their zips
nix flake check      # unit tests in the Nix sandbox
```

`GLEAN_BROWSERS=firefox pnpm e2e` runs one browser only. The end-to-end tests use
a test build (`--mode test`) that adds a few hooks (`testRelay` in
`src/entrypoints/content.ts`, `testRequest` in `background.ts`); release builds
don't contain them.

When `pnpm-lock.yaml` changes, update the `hash` in `flake.nix` (the build error
prints the new one).

## Adding a language

A language pack implements `LanguagePack` (`src/core/types.ts`):

- `segment(text)` splits text into tokens; `intlSegment` (`src/core/segment-intl.ts`)
  is a ready default for languages with spaces or ICU word breaking;
- `normalize(surface)` gives the key a word's status is stored under;
- `lookup(surface)` returns dictionary entries;
- `readingOf(key)` (optional) gives a reading for ruby and reading colours
  (`cls` 1–5 picks one of the five reading colours).

Register it in `src/packs/registry.ts`, add a cheap detector (does this text look
like the language?) to `src/packs/detect.ts`, and put any data it needs in
`public/packs/<id>/` (built by a script like `scripts/build-zh-data.ts`).
Nothing else needs to change.

## Data and licences

- Chinese dictionary: [CC-CEDICT](https://cc-cedict.org/), CC BY-SA 4.0.
- Word frequencies for splitting Chinese text: [jieba](https://github.com/fxsjy/jieba)'s
  `dict.txt`, MIT.

Both are vendored in `data/` (see `data/SOURCES.md`).
