# Wordfinch

A browser extension for Firefox and Chromium that turns the pages you read into
study material. Every word in the language you're learning is underlined by
how well you know it, a popup shows its dictionary entry, and each page gets a
comprehension score. No account, no server: everything stays in your browser.

Chinese (simplified and traditional) is the first language. The core knows
nothing about Chinese; a language is a *pack* (see [Adding a language](#adding-a-language)).

Status: the page reader, Anki (your reviews decide which words you know; words
you save become Anki cards) and YouTube are done. Next: other video sites
(Bilibili, Netflix) and AI explanations.
See `docs/superpowers/specs/2026-12-14-wordfinch-design.md`.

## What it does

- **Underlines** each word by status: unknown (red), learning (yellow),
  tracked (mauve); known and ignored words aren't underlined. Colours and
  which statuses show are settings. Every word has its own underline, like
  Migaku: words near the screen are wrapped in `<wordfinch-word>` elements. Nothing
  moves, links still work, and inputs and editors are never touched. If a site
  changes or removes its text, Wordfinch follows. Pages without Chinese are left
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
  and a switch to turn Wordfinch off for the site. The badge on the button shows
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
3. Upload it as a release asset, e.g. `wordfinch-0.1.0.xpi` on a GitHub release.

Then force-install it with the same `ExtensionSettings` policy used for other
add-ons, pointing at the signed file in the Nix store:

```nix
programs.firefox.policies.ExtensionSettings."wordfinch@fdabb-gym-samuel" = {
  install_url = "file://${pkgs.fetchurl {
    url = "https://github.com/<you>/wordfinch/releases/download/v0.1.0/wordfinch-0.1.0.xpi";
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
programs.firefox.policies."3rdparty".Extensions."wordfinch@fdabb-gym-samuel" = {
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

## YouTube

On a video with Chinese subtitles (made by the uploader, or YouTube's
automatic ones), Wordfinch replaces YouTube's subtitles with its own:

- the line, with every word underlined and clickable like on any page (the
  video pauses while the popup is open), and a translation line below it
  (English by default: the video's own English subtitles, else YouTube's
  translation);
- a **transcript** at the top of the right column: every line with its time
  (click to go there), the current one marked, and how much of the video you
  understand (also on the toolbar badge);
- **keys** (not while typing): `a` previous line, `d` next line, `r` replay the
  line, `q` pause after each line, `e` translation shown → blurred → hidden;
- **Save card** (`s`) on a subtitle word saves the line, its translation, a link
  to that moment, a screenshot and the line's audio (Wordfinch plays the line again
  to record it, then puts the video back as it was);
- settings: translation language and mode, pause after each line, show only
  lines with unknown words.

YouTube only hands out subtitle files to its own player (they need a token the
player makes), so Wordfinch asks the player to load the track and reads what it
downloads. Videos without Chinese subtitles are left alone.

**Translations** come from the video's own subtitles in your language if it has
them, else from YouTube's auto-translate (asked of the player). YouTube sometimes
refuses that (HTTP 429); then Wordfinch translates the lines **in the browser** with
Mozilla's translation engine, the one built into Firefox. The first time, it
downloads the engine and the model for the language pair from Mozilla (about
75 MB for Chinese → English), checks them against Mozilla's published checksums
and keeps them; after that it works offline, and nothing you watch leaves your
computer. Turn it off in the settings (YouTube → "translate in the browser").
The engine's driver (`public/translator/bergamot-translator.js`) is Mozilla's,
under the MPL 2.0.

## Anki

With Anki on, your reviews decide what's underlined, and **Save card** (in the
popup, or `s`) adds a card. Wordfinch keeps **its own copy of your collection**,
synced with AnkiWeb like any other device (your phone, desktop Anki, anki-bar).
That copy is looked after by **wordfinch-helper**, a small program the browser
starts when needed (native messaging). It doesn't depend on desktop Anki or
anki-bar.

- **Known:** one of the word's cards has an interval of 21 days or more
  (changeable). **Learning:** you've studied one of its cards and it isn't
  suspended. Cards you haven't studied yet don't count, so a big deck doesn't
  turn hundreds of unseen words yellow.
- Words you **track** or **ignore** keep that status whatever Anki says.
  Otherwise Anki's status wins over one you set by hand.
- Wordfinch finds the word in note fields named `Word`, `Hanzi` or `Simplified`.
  Other note types: name the field in the settings.
- Cards go to the deck `wordfinch` (changeable), note type `wordfinch`: the sentence on
  the front, the word, pinyin and meaning on the back. A card saved while the
  helper isn't running waits and is sent at the next sync.
- Your own statuses (tracked, ignored, …) are also stored in the collection, so
  they sync between browsers and survive reinstalling.
- Sync runs when the browser starts, every 30 minutes, after saving a card, and
  with the ↻ button in the toolbar. If AnkiWeb and Wordfinch's copy can't be merged,
  nothing is overwritten until you pick one in the settings.
- Media sync is on: screenshots and audio in your cards reach AnkiWeb, and your
  decks' audio and images are downloaded into Wordfinch's copy (turn it off in the
  settings if you don't save cards from videos).
- Only one browser at a time can use the collection. Wordfinch lets the helper go
  after 30 idle seconds, so two browsers can take turns.

### Install the helper with Nix (Home Manager)

```nix
# flake inputs: wordfinch.url = "github:<you>/wordfinch";
programs.firefox.nativeMessagingHosts = [ inputs.wordfinch.packages.${pkgs.system}.native-host ];

# Chromium:
xdg.configFile."chromium/NativeMessagingHosts/wordfinch.json".source =
  "${inputs.wordfinch.packages.${pkgs.system}.native-host}/etc/chromium/native-messaging-hosts/wordfinch.json";
```

### Install the helper without Nix

```sh
python3 -m pip install --user anki   # Anki's Python library
helper/install.sh                    # installs ~/.local/bin/wordfinch-helper and the browser manifests
```

`helper/install.sh --uninstall` removes it (your collection in
`~/.local/share/wordfinch` stays).

Then restart the browser, turn Anki on in Wordfinch's settings, and log in to
AnkiWeb there. Only a sync key is stored (`~/.local/share/wordfinch/auth.json`,
readable by you only), never your password. The first sync downloads your
collection, including its audio and images, so it can take a while.

## Develop

```sh
nix develop          # node, pnpm, Firefox, Chromium, web-ext
pnpm install
pnpm test            # unit tests (Vitest)
pnpm e2e             # builds the test build and runs it in real Firefox and Chromium
pnpm check           # type check
nix build            # result/firefox, result/chromium and their zips
nix flake check      # unit tests, helper tests and the native host, in the Nix sandbox
```

`WORDFINCH_BROWSERS=firefox pnpm e2e` runs one browser only. The helper's tests:
`cd helper && python3 -m pytest tests` (they start a local Anki sync server).
The end-to-end tests install the helper as a native host in a temporary
browser profile. The end-to-end tests use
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
