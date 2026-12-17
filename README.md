# Wordfinch

A browser extension for Firefox and Chromium that turns the pages you read into
study material. Every word in the language you're learning is underlined by
how well you know it, a popup shows its dictionary entry, and each page gets a
comprehension score. No account, no server: everything stays in your browser
(see the [privacy policy](docs/PRIVACY.md) for the optional features that send data).

Languages: Bulgarian, Catalan, Chinese, Czech, Danish, Dutch, Estonian,
Finnish, French, German, Greek, Italian, Japanese, Norwegian, Polish,
Portuguese, Russian, Spanish, Swedish and Turkish, each read once you install
its dictionary. Nothing is installed by default. The core knows nothing about any
language; a language is a *pack* (see [Adding a language](#adding-a-language)).

Status: the page reader, Anki (your reviews decide which words you know; words
you save become Anki cards, through wordfinch-helper or desktop Anki's
AnkiConnect), videos (YouTube, Bilibili, Netflix, Crunchyroll, iQIYI, WeTV, Youku,
Viki and video files on your computer), Spotify's lyrics and AI explanations are done.
Crunchyroll, iQIYI, WeTV, Youku, Viki and Spotify are built against stand-in pages,
not yet checked on the live sites.
See `docs/superpowers/specs/2026-12-14-wordfinch-design.md`.

## What it does

- **Setup guide:** opens when Wordfinch is installed (and from the toolbar):
  add a dictionary, mark the words you already know, connect Anki, and the rest.
- **Dictionaries and word lists:** Wordfinch ships without language data.
  A catalogue (settings, and the setup guide) downloads a language's dictionary
  from its sources and builds it in the browser, once: Chinese from CC-CEDICT
  with jieba's word counts (about 7 MB); Japanese from JMdict (about 11 MB);
  the other languages from WikDict (Wiktionary, to English, inflected forms
  included; 2 MB for Danish up to 120 MB for German). One dictionary per
  language: the arrow next to it offers your own copy instead (a file on your
  computer or a link, in the same format: CC-CEDICT's text file, JMdict's XML,
  a TEI dictionary like WikDict's; gzipped or not), e.g. a newer or offline
  copy. A file that isn't one is refused, and the installed dictionary stays. Word lists mark their
  words known or to learn: HSK 2.0 levels 1–6 and HSK 3.0 levels 1–9 for
  Chinese; for Japanese the most common words by JMdict's own ranking (from
  newspaper text); for every other language its most common words in films and
  TV (each in ranges: top 1000, 1001–2000, 2001–5000, 5001–10 000).
- **Japanese:** sentences are cut into words with the dictionary: the browser's
  word breaks, then the best way to cut each run (longer and more common words
  first, conjugated forms joined: 食べました is one word, counted as 食べる). The
  conjugation rules are Wordfinch's own (polite, past, negative, te-form and
  what builds on it, potential, passive, causative, volitional, conditional,
  たい, adjective forms, する and 来る, nouns with する).
- **Which language a page is in:** only installed languages count. The page's
  own `lang` attribute first; else the script (kana for Japanese, Han
  characters for Chinese) or how many of a language's most common words it has.
- **Inflected forms:** for Bulgarian, Catalan, Czech, German, Spanish, Estonian,
  French, Italian, Portuguese, Russian and Swedish, a table of forms
  ([lemmatization-lists](https://github.com/michmech/lemmatization-lists), ODbL)
  comes with the dictionary: "comiendo" is looked up, and counts, as "comer".
  A word the dictionary has as a headword stays itself. The tables have no
  context, so an ambiguous form can land on the wrong word (Spanish "como" →
  "comer" when WikDict lacks "como"). The other languages look up exact forms. Firefox may ask to let
  Wordfinch reach www.mdbg.net, which doesn't allow downloads from other sites.

- **Underlines** each word by status: unknown (pink), learning (yellow),
  tracked (violet); known and ignored words aren't underlined. Colours and
  which statuses show are settings. Every word has its own underline, like
  Migaku: words near the screen are wrapped in `<wordfinch-word>` elements. Nothing
  moves, links still work, and inputs and editors are never touched. If a site
  changes or removes its text, Wordfinch follows. Pages in none of your installed
  languages are left completely alone.
- **Dictionary popup:** hold Shift and point at a word, or click a word that
  isn't a link. It shows the word, every meaning, and the sentence it's in,
  plus whatever else the language's dictionary has (for Chinese: the
  traditional form, pinyin and how common the word is; for Japanese: the
  reading, and how a conjugated word was formed, e.g. "polite past of 食べる").
  Select text to look
  up a phrase. In the popup: `1` unknown, `2` learning, `3` known,
  `t` track, `i` ignore, `Esc` close.
- **Reading aids:** for languages whose pack has readings, the reading above
  unknown or all words, and colours per syllable (always or for the word under
  the pointer). Both off by default. Chinese has pinyin and tone colours,
  Japanese furigana (over the kanji of the word as written, 食[た]べました).
- **Toolbar button:** the page's comprehension score (share of words you know),
  how many unknown words it has, "Mark the rest as known" (with undo),
  a switch for the site, and one for Wordfinch everywhere (both act at once on
  open pages, no reload; the page is left as it was). The badge on the button shows
  the score.
- **Settings page:** everything above, plus export/import of your word statuses
  (a JSON file) and importing a word list (one word per line, or a column of a
  CSV/TSV file such as an Anki export).
- **Themes:** Finch, Wordfinch's own look from its logo (a black notebook with
  a dot grid and gel-pen colours, in the Recursive typeface, shipped with
  Wordfinch), or Catppuccin Mocha. Your own CSS can restyle the settings, the
  popup, the underlines and the subtitles: see [docs/THEMING.md](docs/THEMING.md)
  for the variables and what each part is called.

Each language pack decides which form a word is stored under, so variants of
a word share one status: the dictionary form for languages with inflected forms
(knowing "comer" covers "comiendo"), the simplified form for Chinese (a word
known in simplified is known in traditional).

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
  theme.font = "Noto Sans";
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

## Videos

On YouTube, Bilibili, Netflix, Crunchyroll, iQIYI, WeTV, Youku and Viki, and for video files on your computer, a video
with subtitles in a language you learn gets Wordfinch's own subtitles in place
of the site's. Each site can be switched off in the settings (Videos).

On a video with subtitles in one of your installed languages (made by the
uploader, or the site's automatic ones), Wordfinch replaces the site's
subtitles with its own:

- the line, with every word underlined and clickable like on any page (the
  video pauses while the popup is open), and a translation line below it
  (English by default: the video's own English subtitles, else the site's
  translation, else one made in the browser);
- a **transcript** at the top of the right column (on Netflix, folded in the
  player's corner): every line with its time
  (click to go there), the current one marked, and how much of the video you
  understand (also on the toolbar badge);
- **keys** (not while typing; each can be changed under Settings → Keys): `a` previous line, `d` next line, `r` replay the
  line, `q` shadowing (pause after each line), `e` translation shown → blurred → hidden;
  `a`, `d` and `r` start a line 0.3 s early, as subtitles are often timed a little
  late and would cut its first word;
- **Save card** (`s`) on a subtitle word saves the line, its translation, a link
  to that moment, a screenshot and the line's audio (Wordfinch plays the line again
  to record it, then puts the video back as it was);
- settings (Settings → Videos and lyrics): translation language and how it shows,
  which subtitles show (every line, or only lines with unknown words), shadowing
  (pause after each line). Each site (and video files, and Spotify's lyrics) follows
  these or has its own, in the per-site table; `q` and `e` on a site change that
  site's own setting when it has one.

### YouTube

YouTube only hands out subtitle files to its own player (they need a token the
player makes), so Wordfinch asks the player to load the track and reads what it
downloads. Videos without subtitles in an installed language are left alone.

**Translations** come from the video's own subtitles in your language if it has
them, else from YouTube's auto-translate (asked of the player). YouTube sometimes
refuses that (HTTP 429); then Wordfinch translates the lines **in the browser** with
Mozilla's translation engine, the one built into Firefox, which ships inside
Wordfinch. The first time a language pair is needed, it downloads that pair's
model from Mozilla (a few tens of MB), checks it against Mozilla's published
checksums and keeps it; after that it works offline, and nothing you watch leaves
your computer. Turn it off in the settings (Videos → "translate in the browser").
The engine (`public/translator/bergamot-translator.wasm` and `.js`) is Mozilla's,
unchanged, under the MPL 2.0; see `public/translator/README.md`. (This works on every site, also for video files.)

### Bilibili

Wordfinch uses the subtitle tracks Bilibili's player gets for the video: tracks
made by people before Bilibili's AI ones (`ai-zh`), and a track in your
translation language as the second line. Bilibili often shows AI subtitles only
to logged-in users. Parts (`?p=2`) and the next video are followed without a
page load.

### Netflix

Wordfinch looks for the text tracks in the data Netflix's player loads when a show
starts, as it reads it or in the player's own state afterwards, and then works as
on YouTube, with Netflix's own subtitles in your translation language as the second
line. When it can't find them, it reads each line as Netflix shows it instead. Turn on Netflix's subtitles in the language
you learn. Wordfinch then hides Netflix's own lines and shows its own: clickable
words, a translation made in the browser, pausing after each line. The transcript
fills in as lines are seen, and `d` (next line) only works for lines already seen.
Seeking goes through Netflix's own player. Netflix's video is copy-protected, so
**cards from Netflix have no screenshot or audio**, only the line, its translation
and a link. If something goes wrong, the browser console says why (filter on
`wordfinch`).

### iQIYI, WeTV, Youku and Viki

One adapter for these four, needing as little of each site as possible, since
their players change without notice. Wordfinch takes, in this order: the video's
own subtitle tracks (every line up front, another track in your translation
language as the second line); else the site's subtitle element at its known
place; else it finds it: a line in a language you have installed, over the lower
part of the video. Turn the site's subtitles on in the language you learn. Built
against a stand-in page and how these players are known to work, not checked on
the live sites; the browser console says which way it found the subtitles
(filter on `wordfinch`).

### Crunchyroll

Wordfinch reads the subtitle tracks from the play data Crunchyroll's player loads
for an episode, and shows its subtitles inside the player (Crunchyroll's own,
drawn on a canvas, are hidden). Signs and songs placed on screen are left out.
Like Netflix, Crunchyroll's video is copy-protected: cards are text only.
Its subtitles are mostly in English and the big European languages (Spanish,
Portuguese, French, German, Italian, Russian), so it suits learners of those;
Japanese is the audio, not the subtitles. Built and tested on a stand-in page, not on
the live site.

### Spotify lyrics

Open a song's lyrics in Spotify's web player (open.spotify.com, the microphone
button). Wordfinch reads the lines in the song's language, whatever language the
player itself is in, and puts a translation under each line (made in the
browser, into your translation-line language, shown or blurred like on videos).
Clicking a word opens the dictionary; clicking beside the words still jumps to
that line. Shadowing and the keys work as on videos: `q` shadowing (the song
pauses when a line ends), `r` plays the line again, `a`/`d` previous and next
line, `e` translation shown → blurred → hidden. Wordfinch reads where the song is
and each line's start time from Spotify's own lyrics data, so it pauses just
before the next line and starts a line 0.4 s early (if Spotify's player gets the
lyrics in another format, Wordfinch asks Spotify again for them as JSON); when it
can't see those, it tells the line playing by how Spotify styles it, and learns
where each line starts as the song plays. Either way this needs synced
lyrics. Traditional characters are translated as simplified ones (the
translation model reads only those). Cards have the line, its
translation and the song's title. Spotify
changes its page often, so Wordfinch tries several known shapes of the lyrics;
the browser console says which one it found, or that it found none (filter on
`wordfinch`). Settings → Song lyrics turns it off.

### Video files on your computer

The toolbar's **Watch a video file** opens Wordfinch's player: pick (or drop) a
video and its subtitle file (SRT, WebVTT or ASS/SSA), and optionally a second
subtitle file as the translation. The subtitles' language is detected from
their text. Everything stays in the browser; cards get a screenshot and the
line's audio like on YouTube, and no link.

## AI explanations

Off by default. With it on (Settings → AI explanations), the word popup gets
**Explain** (`x`): an AI says what the word means in that sentence, and how it's
used when that helps. Choose who answers:

- **Claude** (Anthropic's own API; Opus 5.5 by default, or Sonnet 5.5 or Haiku 5.5);
- **a cloud provider** through the OpenAI-compatible API most of them offer: OpenAI,
  Google Gemini, Mistral, DeepSeek, OpenRouter (many models with one key), Groq or
  xAI; the settings list the provider's models;
- **a model on your computer**: Ollama or LM Studio. Nothing leaves the computer and
  it's free; small models explain less well. Ollama only answers browser extensions
  when started with `OLLAMA_ORIGINS="chrome-extension://*,moz-extension://*"`;
- **any other OpenAI-compatible address** (a server of your own, vLLM, llama.cpp).

The request goes from Wordfinch's background straight to that provider, with the
word, its sentence and the dictionary's entry, nothing else from the page. Cloud
providers bill your own API key. Keys are kept per provider in this browser's
extension storage, apart from the settings; web pages can't read or set them.

## Anki

With Anki on, your reviews decide what's underlined, and **Save card** (in the
popup, or `s`) adds a card. There are two ways to connect, chosen in the setup
guide or the settings:

| | Desktop Anki (AnkiConnect) | wordfinch-helper |
|---|---|---|
| Install | the [AnkiConnect](https://ankiweb.net/shared/info/2055492159) add-on in Anki (code `2055492159`) | a small program, once ([below](#install-wordfinch-helper)) |
| Needs Anki running | yes; cards wait until it's open | no: Wordfinch keeps its own copy of your collection, synced with AnkiWeb like your phone |
| AnkiWeb | desktop Anki syncs, as always | the helper syncs; log in in Wordfinch's settings |
| Your tracked/ignored words | stay in the browser | also stored in the collection, so they sync between browsers |

Either way:

- **Known:** one of the word's cards has an interval of 21 days or more
  (changeable). **Learning:** you've studied one of its cards and it isn't
  suspended. Cards you haven't studied yet don't count, so a big deck doesn't
  turn hundreds of unseen words yellow.
- Words you **track** or **ignore** keep that status whatever Anki says.
  Otherwise Anki's status wins over one you set by hand.
- Wordfinch finds the word in a note field named `Word` (also `Hanzi` or
  `Simplified`), and counts it for each of your installed languages whose
  dictionary has it. Other note types: name the field (and, if you like, the
  language) in the settings.
- Cards go to the deck `wordfinch` (changeable, and per language: e.g. Chinese cards to
  one deck and Japanese to another), note type `wordfinch`: the word on
  the front; on the back its reading (if the language has one) with the word
  spoken by Anki's own text-to-speech (your system's voice for the language),
  its meaning, the line's audio and a short clip of the line (videos without copy
  protection; the screenshot shows where a clip can't play; Settings → Anki → Video clips),
  the sentence with its translation, and a link back. A `wordfinch` note type
  from an earlier version gets this layout unless you changed its templates. A card saved while Anki can't be reached waits and is sent later.
- Wordfinch checks Anki when the browser starts, every 30 minutes, after saving a
  card, and with the ↻ button in the toolbar.

With **AnkiConnect**, the first time Wordfinch connects, Anki asks whether to
allow it. AnkiConnect set to require an API key isn't supported.

With **wordfinch-helper**:

- If AnkiWeb and Wordfinch's copy can't be merged, nothing is overwritten until
  you pick one in the settings.
- Media sync is on: screenshots and audio in your cards reach AnkiWeb, and your
  decks' audio and images are downloaded into Wordfinch's copy (turn it off in the
  settings if you don't save cards from videos).
- Only one browser at a time can use the collection. Wordfinch lets the helper go
  after 30 idle seconds, so two browsers can take turns.
- Only a sync key is stored, never your password. The first sync downloads your
  collection, including its audio and images, so it can take a while.

### Install wordfinch-helper

On **Linux and macOS**, the settings and the setup guide give you one command to
paste in a terminal: it downloads the right program from the latest release and
sets it up (no download folder involved; on macOS, a file downloaded this way
isn't blocked by Gatekeeper). Linux x86-64, for example:

```sh
mkdir -p ~/.local/bin && curl -fL -o ~/.local/bin/wordfinch-helper https://github.com/fdABB-Gym-Samuel/wordfinch/releases/latest/download/wordfinch-helper-linux-x64 && chmod +x ~/.local/bin/wordfinch-helper && ~/.local/bin/wordfinch-helper install
```

Wordfinch notices the helper by itself once it's set up. Or download it yourself, from
the [latest release](https://github.com/fdABB-Gym-Samuel/wordfinch/releases/latest)
(checksums in `SHA256SUMS`):

| System | File |
|---|---|
| Windows (also on ARM) | `wordfinch-helper-windows-x64.exe` (a setup program) |
| macOS, Apple Silicon / Intel | `wordfinch-helper-macos-arm64.zip` / `-macos-x64.zip` (the program alone: without `.zip`) |
| Linux x86-64 / ARM64 | `wordfinch-helper-linux-x64` / `-linux-arm64` |

Each is self-contained (Python and Anki's library inside, about 30 MB). On macOS
and Linux it's one program: opened once, it copies itself to a fixed place. On
Windows it's a setup program. Either way it registers itself with Firefox,
LibreWolf, Chrome, Chromium, Edge, Brave and Vivaldi, for your user only (no
administrator rights). Wordfinch isn't paid-signed, so:

- **Windows:** SmartScreen says "Windows protected your PC": *More info* → *Run anyway*,
  then *Install*. Uninstall it under *Settings → Apps*.
- **macOS:** unzip, double-click `wordfinch-helper.command`; macOS refuses to check
  the developer. *System Settings → Privacy & Security → Open Anyway*.
- **Linux:** in the folder you saved it in, `chmod +x wordfinch-helper-linux-x64 && ./wordfinch-helper-linux-x64 install`.
  Browsers from Flatpak or Snap may not be able to start it.

Where it goes, and where your collection is kept:

| | Program | Collection and sync key |
|---|---|---|
| Windows | `%LOCALAPPDATA%\wordfinch\helper\wordfinch-helper.exe` | `%LOCALAPPDATA%\wordfinch` |
| macOS | `~/Library/Application Support/wordfinch/bin/wordfinch-helper` | `~/Library/Application Support/wordfinch` |
| Linux | `~/.local/bin/wordfinch-helper` | `~/.local/share/wordfinch` |

`wordfinch-helper uninstall` (on Windows: *Settings → Apps*) removes the program
and its registrations; the collection stays. A newer Wordfinch that needs a newer helper says so in its
settings; open the new download the same way.

**With Nix (Home Manager):**

```nix
# flake inputs: wordfinch.url = "github:fdABB-Gym-Samuel/wordfinch";
programs.firefox.nativeMessagingHosts = [ inputs.wordfinch.packages.${pkgs.system}.native-host ];

# Chromium:
xdg.configFile."chromium/NativeMessagingHosts/wordfinch.json".source =
  "${inputs.wordfinch.packages.${pkgs.system}.native-host}/etc/chromium/native-messaging-hosts/wordfinch.json";
```

**From source** (Python 3.10+ with Anki's library):

```sh
python3 -m pip install --user anki
helper/install.sh                    # or: cd helper && python3 -m wordfinch_helper install
```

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

Releases (the helper for every system, the store zips) are built by GitHub
Actions from a version tag; see [docs/RELEASING.md](docs/RELEASING.md).

## Adding a language

A language pack implements `LanguagePack` (`src/core/types.ts`):

- `segment(text)` splits text into tokens; `intlSegment` (`src/core/segment-intl.ts`)
  is a ready default for languages with spaces or ICU word breaking;
- `normalize(surface)` gives the key a word's status is stored under;
- `lookup(surface)` returns dictionary entries;
- `readingOf(key)` (optional) gives a reading for ruby and reading colours
  (`cls` 1–5 picks one of the five reading colours).

Register it in `src/packs/registry.ts` (its data comes from the installed
dictionary, `DictionaryStore`), add a cheap detector (does this text look like
the language?) to `src/packs/detect.ts`, and add its dictionary to the catalogue
(`src/catalogue/catalogue.ts`: where its sources are) with a builder in
`src/catalogue/install.ts` (sources' texts → the pack's file). Word lists for it
go in the catalogue too. Nothing else needs to change.

## Data and licences

Wordfinch's code is public domain ([The Unlicense](LICENSE)), except Mozilla's
translation engine in `public/translator/`, which stays under the MPL 2.0. The language data has its own licences, below.

Wordfinch ships no language data; it downloads each source when you install a
dictionary or add a word list. Snapshots of the Chinese sources are vendored
in `data/` for the tests only (see `data/SOURCES.md`).

- Dictionaries: [WikDict](https://www.wikdict.com/) (from Wiktionary via
  DBnary), CC BY-SA 4.0; for Chinese, [CC-CEDICT](https://cc-cedict.org/),
  CC BY-SA 4.0, with [jieba](https://github.com/fxsjy/jieba)'s `dict.txt` (MIT)
  for splitting sentences into words.
- Inflected forms: [lemmatization-lists](https://github.com/michmech/lemmatization-lists), ODbL.
- Most common words (word lists, and recognising a page's language):
  [FrequencyWords](https://github.com/hermitdave/FrequencyWords), CC BY-SA 4.0.
- Japanese: [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) by the
  Electronic Dictionary Research and Development Group, CC BY-SA 4.0 (its word ranking too). A
  small extract is in `tests/fixtures` for the tests.
- HSK word lists: [complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary), MIT.
