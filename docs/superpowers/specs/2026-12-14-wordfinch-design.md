# wordfinch — design

A browser extension for Firefox and Chromium that turns the web into study
material: every word on a page or in a video's subtitles is clickable,
coloured by how well you know it, and can become an Anki card in one click.
It does what Migaku does, without an account, a server or a subscription.

"Wordfinch" is the name (like a finch, it picks up words from what you read and watch).
It was built as "glean" (a working name; Mozilla's telemetry library is also called Glean).

## Why

The user is learning Mandarin and studies with Anki (decks synced through
AnkiWeb, reviewed in the anki-bar Quickshell widget). They want the
immersion half as well: reading and watching real Chinese content, looking
up words in place, knowing at a glance how much of a page they understand,
and turning new words into cards with their sentence, audio and screenshot.

Migaku does this, but it is a paid service with its own account-bound card
system; its link to Anki is weak (statuses don't follow Anki reviews), its
Chinese word splitting has known errors, and it doesn't support Chinese
video sites.

## Goals

- Works in Firefox (the user's browser) and Chromium from one code base.
- **Language-agnostic core.** Nothing in the core knows about Chinese. A
  *language pack* supplies everything language-specific. Chinese (Mandarin,
  simplified + traditional) is the first and, for now, only pack. This is a
  firm preference of the user's, carried over from anki-bar.
- Word statuses (unknown, learning, known, tracked, ignored) shown as
  coloured underlines on any page.
- Dictionary popup for any word: reading, definitions, status buttons.
- Reading aids from the language pack (for Chinese: pinyin above words,
  tone colours), each with off / on hover / always modes.
- Comprehension score per page (and later per video).
- YouTube: our own clickable subtitles with study controls, and cards that
  capture the sentence, a screenshot and the line's audio.
- Anki: statuses derived from real review history; cards added to the
  user's AnkiWeb account. Through the extension's own helper and collection,
  **independent of anki-bar** (user's decision).
- Everything local. No accounts besides AnkiWeb, no telemetry.
- Configurable look; Catppuccin Mocha by default, matching qsbar/anki-bar.

## Non-goals (for now)

- Mobile browsers.
- Its own spaced-repetition reviews — reviewing is Anki's (and anki-bar's) job.
- Courses, grammar lessons, pronunciation checking.
- Languages other than Chinese (the core must allow them, but no other pack
  ships yet).
- OCR of burned-in subtitles.

## Anti-goals (failure even if it "works")

- Breaking pages: links that stop working, text inputs or editors that get
  modified, layouts that jump when the extension runs.
- Noticeably slowing pages down, or burning CPU on pages with no target
  language text.
- Chinese special cases leaking into the core.
- Word knowledge that silently drifts from what Anki knows (once phase 2
  exists).
- Sending page text or the user's data anywhere without them turning it on
  (the only network use by default is AnkiWeb, once logged in).

## Approaches considered

**How the extension reaches Anki** (the decision with the most weight):

1. *Ask the anki-bar helper* over a local port (AnkiConnect-compatible).
   No extra collection or syncing, instant. Rejected by the user: ties the
   extension to anki-bar.
2. *Desktop Anki + the AnkiConnect add-on.* Only works while desktop Anki
   is open; the user reviews in the bar instead.
3. **Chosen: the extension's own helper with its own collection.** A small
   Python program built on the Anki library, started by the browser via
   native messaging only while needed, keeping a separate collection that
   syncs with AnkiWeb like any other device. Costs one extra install step
   (the native messaging manifest; the user's NixOS config already does
   this for Pywalfox), a second AnkiWeb login, a one-off media download,
   and minutes of lag between a review in the bar and the colour in the
   browser. A browser-only version can't add cards (that needs Anki's own
   sync code), so a helper is unavoidable.

**Order of work**, as decided by the user: page reader → Anki → YouTube →
other sites and AI. (Anki was first planned after YouTube; the user moved
it forward so the reader knows their words from the start instead of
showing everything as unknown.)

**Building blocks** (my calls, described below): WXT for cross-browser
builds; words wrapped in their own elements for underlines (user's choice, see below); `Intl.Segmenter` as the
default word splitter; CC-CEDICT + jieba frequencies for the Chinese pack.

## Architecture

```
 page ──content script──┐                    ┌── options page / pages
   (scan, highlight,    │  runtime messages  │    (settings, saved cards)
    popup, ruby,        ├────────────────────┤
    subtitle overlay)   │                    │
                        ▼                    │
                 background script ◄─────────┘
                 (language packs, dictionary, statuses,
                  segmentation, saved cards — IndexedDB)
                        │ native messaging (phase 2)
                        ▼
                 wordfinch-helper (Python, anki library)
                 own collection ◄──── AnkiWeb sync ────► other devices
```

### Extension

- **TypeScript, built with WXT** (Vite-based; produces Firefox MV3 and
  Chromium MV3 builds, handles the `browser`/`chrome` differences and the
  background being an event page in Firefox vs a service worker in
  Chromium). Manifest V3 for both.
- **UI:** Svelte 5 for the options page, the popup and overlays. Anything
  drawn inside a web page lives in a Shadow DOM root so page CSS can't
  reach it and ours can't leak out.
- **Background:** owns all data in IndexedDB — dictionaries, statuses,
  settings, saved cards — and answers content scripts. Must cope with being
  stopped and restarted at any time (Chromium service worker): no state that
  isn't in IndexedDB or cheap to rebuild.
- **Content script** runs on all pages (`<all_urls>`) but does nothing until
  it finds target-language text (the pack provides a cheap detector; for
  Chinese: CJK ideographs). Per-site off switch in the toolbar popup.

### Language packs

A pack is a module implementing one interface; the core only talks to that
interface. Fields (names indicative):

- `id`, `name`, `detect(text) → bool` (cheap, used to wake up on a page).
- `segment(text) → tokens[]`, each token `{ text, start, end, isWord, key }`
  where `key` is the normalised form statuses are stored under.
  Default implementation in the core: `Intl.Segmenter(lang, {granularity:
  "word"})`. A pack may replace it.
- `lookup(key | surface) → entries[]` with `{ headword, reading, senses[],
  frequency? }`.
- Optional reading aids: `reading(token) → segments` (for Chinese: pinyin
  syllables with tones) and `colour(segment) → class` (tone 1–5).
- Optional script conversion (Chinese: simplified ↔ traditional via OpenCC
  data), so statuses are shared between both scripts.
- Dictionaries in **Yomitan format** are importable into the core, so a
  future pack can be "a segmenter setting + a Yomitan dictionary".

**Chinese pack:**

- Dictionary: CC-CEDICT (CC BY-SA 4.0), converted at build time from a
  pinned release into a compact file shipped with the extension and loaded
  into IndexedDB on install/update.
- Segmentation: dictionary-driven, jieba-style (DAG of dictionary words +
  max-probability path using jieba's `dict.txt` frequencies, MIT), so
  发展中国家 splits as 发展中 / 国家 rather than finding 中国. Characters
  outside the dictionary become single-character tokens.
- Readings: from the chosen CEDICT entry; with several readings, the most
  frequent / first general entry. Tone colours default to anki-bar's
  mapping: 1 red, 2 peach, 3 green, 4 blue, neutral subtext.
- Statuses keyed by simplified form, so a word known in simplified is also
  known in traditional.

### Words on pages

- **Scanning:** TreeWalker over text nodes, skipping `input`, `textarea`,
  `contenteditable`, `script`, `style`, `code`/`pre` (configurable), and
  our own UI. A MutationObserver picks up new text (infinite scroll, SPAs).
  Work is chunked (`requestIdleCallback`) and prioritises the visible part
  of the page (IntersectionObserver); text far off-screen is done lazily.
- **Underlines, like Migaku (user's decision, after phase 1 first used the
  CSS Custom Highlight API):** each word near the viewport is wrapped in a
  `<wordfinch-word data-wordfinch-key data-wordfinch-status>` element with its own
  underline (a 2px background line inset 1px at each end, so neighbouring
  words' lines don't join and nothing moves). The Highlight API couldn't
  separate adjacent words. The page's own text node stays in place, emptied,
  with wordfinch's copy inserted before it: when the page changes that node
  (frameworks update text in place) wordfinch rebuilds its copy, and when the
  page removes it wordfinch removes its copy too.
- **Ruby (pinyin above words):** one reading per character (user's decision),
  inside the word element, so a word's characters still belong to one word.
  Modes: off / unknown words only / all. "On hover" shows the reading in the
  popup instead.
- **Tone colours:** per-character elements inside the word, coloured by CSS
  when on: off / on hover (`:hover` on the word) / always.
- **Popup:** hovering a word while holding a modifier (default Shift,
  configurable; or "hover without modifier" mode) or clicking a word that
  isn't inside a link opens a popup next to it: headword, reading (with
  tone colours), senses, frequency hint, the sentence it's in, status
  buttons, and (from phase 2) "save card". Keys while open: 1 unknown,
  2 learning, 3 known, T tracked, I ignored, Esc close. Selecting text
  looks up the selection instead (multi-word expressions, mis-splits).
- **Statuses:** unknown (default for any word never seen), learning,
  known, tracked, ignored. Default styling: unknown red underline, learning
  yellow, tracked mauve, known and ignored no underline (known optionally
  green). All colours and which statuses are shown are settings.
- **Comprehension score:** share of word tokens on the page (or in the
  video's subtitles) that are known or ignored. Shown on the toolbar badge
  (e.g. `87`), and in the toolbar popup with counts (unique unknown words,
  etc.).

### Settings

Stored in extension storage; an options page edits them. Also read from
`storage.managed`, so the user's NixOS config can set them through browser
policies (Firefox `policies.3rdparty.Extensions`, Chromium managed
policies). Managed values win over local ones. Includes: theme colours and
font, status colours/visibility, popup trigger, reading aids modes, per-site
disables, pack settings (Chinese: convert to simplified/traditional/none),
and later Anki settings.

## Phase 2: Anki

- **wordfinch-helper:** Python, nixpkgs' `anki` library (as anki-bar does). A
  native messaging host (stdin/stdout, length-prefixed JSON), started by the
  browser when the extension connects and exiting when it disconnects.
  Own data directory `$XDG_DATA_HOME/wordfinch` (collection, AnkiWeb key, 0700).
- **Commands:** login (AnkiWeb user/password → stored key), status, sync
  (normal sync; full download automatic when the local collection is empty;
  other full-sync cases reported to the extension for the user to choose,
  as anki-bar does), wordStatuses, addNotes (with media files).
- **Sync timing:** when the browser starts, after cards are added, every N
  minutes while the browser runs (default 30), and on a button.
- **Statuses from Anki:** configured note types and their word field (as
  anki-bar's mappings; inferred for wordfinch's own note type). For each word:
  any card with interval ≥ 21 days (configurable) → known; any other card
  (new, learning, young) → learning; suspended-only → as set by the user.
  Anki-derived statuses win over manual ones for learning/known; tracked
  and ignored stay manual. The extension caches the result.
- **Adding cards:** a "wordfinch" note type created on first use (fields: Word,
  Reading, Meaning, Sentence, SentenceTranslation, Screenshot, Audio,
  Source), in a configured deck (default "wordfinch"). Cards saved while
  logged out, offline or with the helper missing are queued in IndexedDB and
  sent on the next successful sync.
- **Shared code with anki-bar:** the sync and full-sync handling is copied
  from anki-bar's helper (or factored into a shared Python library later);
  neither program needs the other at runtime.

## Phase 3: YouTube

- **Subtitles:** read the caption track list from the page's player data
  (via a script in the page's main world), fetch the chosen track in `json3`
  format. Prefer manual tracks in the target language; fall back to
  auto-generated ones. A second track for dual subtitles: another manual
  track, or YouTube's own auto-translation (`tlang`).
- **Overlay:** our own subtitle line drawn over the player (YouTube's own
  captions hidden), with the same clickable, coloured words, ruby and popup
  as pages. Secondary language line below, optionally blurred until
  hovered.
- **Study controls** (keys, configurable): previous / next line, replay
  line, auto-pause at the end of each line, hide subtitles until a line
  has unknown words ("show only when needed"), "primed listening" (show the
  line, then play it with subtitles hidden), playback speed.
- A **sidebar transcript** listing all lines, with the comprehension score
  for the video.
- **Saving a card** (from the popup, in a video): word, its reading and
  chosen definition, the subtitle line (+ translation line if shown), a
  screenshot (video frame drawn to a canvas, WebP/JPEG), the line's audio
  (replay the line while recording `video.captureStream()` /
  `mozCaptureStream()` with MediaRecorder, then restore position), video
  title, URL with timestamp. The word becomes **learning**.
- **Saved cards** go to Anki through the helper (queued while it can't be
  reached). An extension page lists recent and queued cards (play audio, see screenshot, edit fields,
  delete). Cards can also be saved from pages (no media; sentence + URL).

## Phase 4: more

As built (2026-12-15; plan `docs/superpowers/plans/2026-12-15-phase4-more.md`): the
YouTube controller became a site-agnostic video controller with an adapter per
site; Bilibili, Netflix and local files (an extension page; text-to-speech audio
for Netflix cards was not built: Netflix cards are text only) were added, and AI
explanations use the user's own key with Claude Opus 5.5 by default. The
original notes:

- Bilibili subtitles (CC subtitle JSON), Netflix (subtitle data intercepted
  from the player; DRM means no screenshot/audio — cards get text only or
  text-to-speech audio), local video files.
- AI explanations in the popup ("what does this word mean here?") using the
  user's own Claude API key, off by default.

## Packaging and install

- **Nix flake:** packages for the extension (`.xpi`/`.zip`, built offline
  with pinned pnpm dependencies and the pinned CC-CEDICT/jieba data), the
  helper, and the native messaging manifest (same shape as the user's
  Pywalfox host); a dev shell with node, pnpm, web-ext, Firefox, Chromium,
  Playwright. Snippets for the user's NixOS config go in the README — the
  user edits their config themselves.
- **Firefox install:** release Firefox only installs signed add-ons.
  Mozilla signs unlisted (self-distributed) add-ons for free via `web-ext
  sign` with the user's AMO API key; the signed `.xpi` is published as a
  GitHub release and force-installed through the `ExtensionSettings` policy
  the user already uses. During development: `web-ext run` / temporary
  add-on.
- **Chromium:** load unpacked, or force-install via policy.
- **Without Nix:** README instructions (build, load, run an install script
  for the native messaging manifest).

## Testing

- **Unit (Vitest):** segmentation (including known hard cases), dictionary
  lookups, reading/tone extraction, status rules, comprehension score,
  settings merging, subtitle parsing.
- **End-to-end (Playwright):** Chromium with the built extension loaded
  against local fixture pages (simplified, traditional, mixed, inputs and
  editors that must stay untouched, dynamic content); screenshots checked
  for underlines, ruby and popup. Firefox checked with `web-ext run` and
  Playwright where it supports extensions.
- **YouTube:** parser tests against saved `json3` fixtures; e2e on a fixture
  page with a non-DRM `<video>` and a fake caption source; live YouTube only
  as a manual check.
- **Helper:** pytest with a local `anki.syncserver`, as in anki-bar.

## Left to the builder

- Exact IndexedDB schema, message protocol between content and background,
  and how segmentation work is batched/cached.
- Popup and overlay visual details within the Catppuccin theme.
- Polyphone choice heuristics beyond "most common reading".
- How the CEDICT file is compressed and loaded.

## Settled after review

- **Tracked** means "I want to learn this": a bookmark. Tracked words get
  their own list page (with a quick "save card" per word) and count as not
  understood in the comprehension score. Anki never overrides it.
- **Manual statuses last:** phase 1 has export/import of all statuses
  (JSON) on the options page. From phase 2, tracked/ignored (and manual
  known/learning) are also stored in the Anki collection's config by the
  helper, so they sync through AnkiWeb and survive reinstalls and reach
  other browsers.
- **Bulk marking:** phase 1 has "mark all remaining unknown words on this
  page as known" (with undo) and "import a word list" (text, one word per
  line, or a column of a CSV/TSV). Generic, works for any pack.
- **Mapping Anki notes to words:** wordfinch keeps its own mappings (same idea
  and format as anki-bar's, copied, not read from anki-bar): per note type,
  the field holding the plain word. Defaults ship for HSKStory (`Hanzi`)
  and wordfinch's own note type; other note types are configured. Field values
  are stripped of HTML and normalised by the pack (Chinese: to simplified).
  Words from Anki that the segmenter doesn't know (set phrases) are added to
  a user dictionary the segmenter uses, so they line up with page tokens.
- **wordfinch note type:** one recognition card per note (front: sentence with
  the word highlighted, plus screenshot; back: word, reading, meaning,
  sentence translation, audio). Displays in anki-bar through its normal
  rendering of unmapped note types; a mapping for it can be added to
  anki-bar later as a separate small change.

## Calls I made (not discussed with the user)

- The working name "wordfinch".
- WXT + TypeScript + Svelte 5; pnpm.
- Popup trigger: Shift + hover, or click on non-link text.
- Statuses keyed by simplified form for Chinese.
- Comprehension counts known + ignored as understood.
- "Known" threshold 21 days, configurable.
- Settings controllable from Nix through managed storage.
