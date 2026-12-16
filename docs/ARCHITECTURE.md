# Wordfinch architecture

How the parts fit together, for whoever works on it next. The design and its
reasons are in `docs/superpowers/specs/2026-12-14-wordfinch-design.md`; this is the
code as built (phase 1, the page reader).

## Parts

```
page ── content script (src/entrypoints/content.ts)
          detect language → PageController (src/page/controller.ts)
            Scanner      src/page/scan.ts        which text nodes, visible first, mutations
            WordLayer    src/page/words.ts       <wordfinch-word> elements: underlines, ruby, tone colours
          PopupController (src/page/popup.ts)  dictionary popup in a shadow root
                 │  runtime messages (src/core/messages.ts)
                 ▼
background (src/entrypoints/background.ts) → createHandler (src/core/handler.ts)
            language packs   src/packs/registry.ts → src/packs/zh/*
            StatusStore      src/core/statuses.ts (IndexedDB "wordfinch")
            badge            comprehension score per tab
                 ▲
toolbar popup (src/ui/Toolbar.svelte), options page (src/ui/Options.svelte)
settings: src/core/settings.ts (storage.local "settings" + storage.managed)
```

Rule: `src/core`, `src/page` and `src/ui` never know a language. Everything
language-specific is in `src/packs/<id>/` behind `LanguagePack`
(`src/core/types.ts`). Content scripts only import detectors
(`src/packs/detect.ts`), never dictionaries.

## Data flow on a page

1. The content script samples the page text and runs the detectors. No match:
   it watches added text for up to 60 s / 50 000 characters, then stops. Pages
   without the language are never touched and cause no background work.
2. `Scanner` collects eligible text nodes (not in inputs, editors, code, our own
   UI or `<rt>`), visible ones first, the rest in idle time, and new or changed
   ones from a MutationObserver.
3. `PageController` sends batches (≤ 100 nodes / 20 000 characters) as
   `analyze` requests. The background segments them with the pack and attaches
   each word's status and reading. Tokens are kept per text node.
4. Marking: only text near the viewport (±1 screen, an IntersectionObserver
   on parent elements) is turned into word elements; the rest stays analysed
   but untouched, so a whole novel chapter doesn't become 100 000 elements.
   `WordLayer.wrap` inserts Wordfinch's copy (`<wordfinch-word data-wordfinch-key
   data-wordfinch-status>` per word, plain text between) before the page's text
   node and empties that node, which stays in place. If the page writes new
   text into it, the scanner reports it and the copy is rebuilt; if the page
   removes it, the copy is removed (`onRemoved`). The scanner ignores word
   elements and Wordfinch's own text pieces.
5. Underlines are CSS on `wordfinch-word[data-wordfinch-status]`: a background line
   inset 1px at each end, so neighbouring words have separate underlines and
   layout doesn't change. A status change just sets the attribute. Ruby (one
   `<rt>` per character) and tone colours (`<wordfinch-c data-c>` per character,
   coloured by CSS, `:hover` for hover mode) are rebuilt inside the word.
6. `score` requests (debounced) set the toolbar badge.

Status changes (`setStatus`, imports) are broadcast to every tab as
`statusesChanged`; pages repaint the affected words.

## Messages

`Request` (to the background) and `TabMessage` (to a page) are typed unions in
`src/core/messages.ts`; `send()` / `sendToTab()` turn `{ error }` replies into
exceptions. The background never throws at a caller: `createHandler` turns
every failure into `{ error }`.

## Anki (phase 2)

```
background ── createAnkiSync (src/core/anki-sync.ts) ── anki.via?
   "helper":      AnkiLink (src/core/anki-link.ts) ── runtime.connectNative("wordfinch")
                     │ native messaging (length + JSON)
                     ▼
                  wordfinch-helper (helper/wordfinch_helper, Python + Anki's library)
                  data dir (per OS, see paths.py): collection.anki2, auth.json
                     ▲ AnkiWeb sync
   "ankiconnect": createAnkiConnect (src/core/anki-connect.ts) ── HTTP POST anki.ankiConnectUrl
                  desktop Anki's AnkiConnect add-on (Anki syncs with AnkiWeb itself)
```

- Both answer the same commands, so `anki-sync.ts` doesn't know which it talks to.
  AnkiConnect's stand-ins: `version` = `requestPermission` (Anki shows a dialog the
  first time); `sync` only checks Anki is open; `getManual`/`putManual` keep nothing
  (manual statuses stay in the browser); `wordStatuses` = `findCards` + `cardsInfo`;
  `addNote` creates the note type (`src/core/anki-note.ts`, kept equal to the
  helper's `notes.py` by a test) and deck, stores media, and remembers card uid →
  note id in `storage.local.ankiConnectAdded`. Anki closed → state `offline`.
- Every sync starts with `version`: a helper without it, or with an older
  `protocol` than `HELPER_PROTOCOL`, is state `oldHelper` (the settings offer the
  new download, `src/ui/HelperDownload.svelte`, picked by `src/core/release.ts`).
- Note types with no language (a guessed `Word`/`Hanzi`/`Simplified` field, or a
  mapping without `lang`) report words under `""`; `applyStatuses` gives each to the
  installed languages whose dictionary has it.
- The helper as a program: `__main__.py` serves when a browser starts it (with the
  browser's arguments, or piped), and installs itself when started by hand
  (`install.py`: copies itself to a fixed place, writes the manifests, Windows
  registry keys under HKCU). Built per platform by PyInstaller
  (`helper/wordfinch-helper.spec`) in `.github/workflows/release.yml`.
- Helper commands (`server.py`): `version`, `status`, `login`, `logout`, `configure`
  (note type fields, known interval), `sync`, `resolveFullSync`,
  `wordStatuses`, `getManual`/`putManual` (manual statuses in the collection
  config `wordfinch.statuses`, newest per word wins), `addNote`.
- A sync (`anki-sync.ts`): configure → send queued cards → `putManual` → `sync` →
  `getManual` (newer records applied locally) → `wordStatuses` → the pack learns
  the words (`addWords`) → `StatusStore.setAnki` → `statusesChanged` broadcast.
  The link closes 30 s after the last request so the collection is free for
  another browser.
- Statuses have two layers: `statuses` (the user's; removals are kept as dated
  `unknown` records) and `anki`. Shown: manual tracked/ignored, else Anki, else
  manual known/learning.
- Triggers: `runtime.onStartup`, an alarm every `anki.syncMinutes`, switching
  Anki on, after `saveCard`, and the sync buttons.
- The Chromium build has a fixed id (manifest `key`) because the native host
  manifest allows the extension by id (`helper/wordfinch_helper/ids.json`); store
  zips leave the key out (docs/RELEASING.md).

## YouTube (phase 3)

```
YouTube page world: src/entrypoints/youtube-main.content.ts   (world: MAIN, document_start)
   hooks XHR/fetch for /api/timedtext, reads movie_player.getPlayerResponse(),
   setOption("captions","track",…), fetches token-carrying variants, records audio
        ▲▼ window.postMessage ("wordfinch-yt" / "wordfinch-yt-main"), treated as untrusted
content script: src/youtube/bridge.ts → src/youtube/controller.ts
   json3 → lines (src/youtube/json3.ts), overlay [data-wordfinch-subs] inside #movie_player,
   transcript [data-wordfinch-transcript] in #secondary, keys, auto-pause, cards (capture.ts)
```

- Since 2025 YouTube's subtitle URLs only work with a proof-of-origin token
  (`pot`) its player generates. The controller asks the player for the target
  track (`setOption`), takes the URL the player downloads, and builds variants
  from it (`subtitleUrl`: `fmt=json3`, `tlang=` for YouTube's translation, or
  another track's `baseUrl` with the token parameters copied).
- The subtitle line is ordinary page text inside the player, so the page
  reader (word elements, popup, ruby) handles it; the translation line is
  marked `data-wordfinch-ui` so it isn't read.
- Auto-pause fires when playback crosses a line's end between two renders.
- Cards: screenshot = canvas `toDataURL("image/webp")` in the content script;
  audio = `captureStream()`/`mozCaptureStream()` + MediaRecorder in the page
  world (Firefox doesn't let an extension's recorder record the page's video),
  replaying the line and restoring position and play state.
- Translations: the video's own track in the target language, else YouTube's
  translation asked of the player (`setOption` with `translationLanguage`; direct
  `tlang` requests get Google's "Sorry" page), else in the browser:
  `src/entrypoints/translator-worker.ts` runs Mozilla's Bergamot engine (the wasm
  ships in the add-on, `public/translator/`, since add-ons may not run downloaded
  code; the model is chosen from Firefox's public Remote Settings records by
  `src/mt/models.ts`, downloaded once, SHA-256 checked, kept in IndexedDB `wordfinch-mt`). Firefox's
  background page hosts the worker; in Chromium an offscreen document does
  (`src/entrypoints/offscreen`). Lines are translated in batches of 12.
- Subtitle lines are analysed once up front (for the transcript and score); each
  line is then drawn with its words and readings immediately (`PageController.preset`)
  instead of after an analyse round trip.
- `src/sites/stream/site.ts`: iQIYI, WeTV, Youku and Viki in one adapter (per site: hosts, known
  subtitle and player selectors). Subtitles from the video's text tracks (cues up front; reloads
  when a streamed track grows), else the subtitle element (known selector, else found: text in an
  installed language over the lower half of the video that changed, appeared, or sits centred like
  a subtitle), read live; its CSS hides the element it found.
- `src/sites/spotify/lyrics.ts`: Spotify's lyrics view. Not a video site: its lines are page text,
  read by the page reader. It finds the lines (a list of known selectors, the first that matches),
  detects their language and has `runWordfinch` read the page in it (`use`: the page controller
  restarts in the new language), appends a translation element (`data-wordfinch-ui`, so it isn't
  read) to each line, and tells the popup to swallow a click that opened it on a line's word.
  `src/entrypoints/spotify-main.content.ts` (page world) keeps the media elements Spotify makes
  (`createElement`, `play`; the audio isn't in the page) and the lyrics data it reads (`JSON.parse`,
  `Response.json`: `lyrics.lines[].startTimeMs`), and can move the song (`nudge`). The content side
  polls it (100 ms), matches the data's lines to the page's by text, and shadows by time; without the
  data, the line playing is the line whose look became unique when the lines' classes changed.
  The player may get the lyrics as protobuf: the script then asks the same URL again with
  `format=json` and the player's own headers (its token). Spotify takes some keys (`q`) before
  other listeners: `spotify-keys.content.ts` listens at `document_start`, before Spotify's scripts,
  and calls the adapter through a global in the content scripts' shared world.
- Themes: `src/ui/theme.ts` turns the settings into CSS variables (colour slots, accent, status and tone
  colours, and the theme's look: `panel-image`, `pen-*`, `heading-*`), the bundled font's @font-face
  (`public/fonts`, web-accessible for pages) and the person's own CSS (`theme.css`). Own pages get them from
  `mount-page.ts`; the popup in its shadow root (`popup.ts`); pages, subtitles and lyrics from the word
  layer's document styles (`words.ts`), with the own CSS kept last (`keepUserCssLast`). docs/THEMING.md is
  the public contract.
- Packs can prepare text for the translation engine (`forTranslation`, `translateAs`): Chinese turns
  traditional characters into simplified ones, as Mozilla's model only reads those.
- Lines a site only shows as they come (Netflix, when its manifest can't be seen): the site's
  `load` returns `live` (`LiveSource` in `src/video/site.ts`) and no lines; `startLive` in the
  controller adds a line when the shown text changes (start: when it appeared; end: when it went),
  reuses a line seen before around the same time (seeking back), analyses and translates each one,
  and pauses at a line's end when it was played through.
- Test builds also run the page-world script on `127.0.0.1`, where
  `tests/fixtures/pages/youtube.html` stands in for YouTube (a fake
  `#movie_player` that downloads `/api/timedtext` only with a token, like the
  real one; the fixture server serves byte ranges so Chromium can seek).

## Storage

- Statuses: IndexedDB `wordfinch`, store `statuses`, key `[lang, key]`, value
  `{ lang, key, status, updated }`. Unknown = no record.
- Settings: `storage.local.settings` (only what the user changed), merged over
  `DEFAULT_SETTINGS`, then `storage.managed` (policies) on top. `mergeSettings`
  validates every value and ignores bad ones.
- Last bulk "mark as known", for undo: `storage.session.lastBulk`.
- Anki: `anki` store (statuses from Anki), `cards` store (cards waiting for the
  helper), `storage.local.ankiStatus` (last sync state, shown in the UI).

## The Chinese pack

- `scripts/build-zh-data.ts` turns the vendored CC-CEDICT and jieba snapshots
  into the pack's file (one row per CEDICT entry with jieba's frequency of its
  simplified form; first line `#total\t<n>`). The catalogue builds the same
  file in the browser from the sources (`buildZhTsv`); the script only makes
  the tests' copy.
- Segmentation (`segment.ts`) is jieba's method: within each run of Han
  characters, the split into dictionary words with the highest product of
  word probabilities. Keys are simplified forms.
- `lookup` falls back to the longest dictionary prefix, which is what makes
  looking up a selection like 家里学 show 家里.

## Tests

- Unit (`tests/unit`, Vitest, fake IndexedDB): pinyin, CEDICT parsing,
  segmentation (fixture dictionary and the real one), pack, settings, store,
  word lists, score, handler, theme.
- End-to-end (`tests/e2e`): the test build in real Firefox and Chromium via
  puppeteer-core, against fixture pages in `tests/fixtures/pages`. The test
  build adds a page↔background relay to the content script and a few test
  requests (`__openPage`, `__saveSettings`, `__managedStub`, `__tabId`,
  `__score`). Firefox runs with `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` so tests can
  script extension pages.

## Videos (phase 4)

- `src/video/` is site-agnostic: `controller.ts` (overlay, transcript, keys,
  cards, translation), `site.ts` (the `VideoSite` interface), `lines.ts`,
  `subfile.ts` (SRT/WebVTT/ASS), `ttml.ts`, `capture.ts`, `page-channel.ts`
  (content script ↔ page-world script).
- `src/sites/<site>/` holds what one site needs: where its player is, how its
  subtitle tracks are found and picked, when the video changes, where the
  transcript goes. YouTube, Bilibili and Netflix each have a page-world script
  (`src/entrypoints/<site>-main.content.ts`) because their track lists only exist
  in the page: YouTube's player response, Bilibili's player API response
  (signed by the page), Netflix's playback manifest (caught at `JSON.parse`;
  WebVTT is added to the request's profiles at `JSON.stringify`).
- Sites without a column get the transcript floating in the player, folded.
  Netflix seeks through its player API (setting `currentTime` crashes it) and
  has no card media (DRM).
- Local files: `src/entrypoints/player/` is an extension page; it starts the
  same reader as the content script (`src/page/app.ts`) with `LocalSite`.
  Extension pages don't get tab messages, so the background also broadcasts as
  extension messages (with the tab id where it matters).
- Settings: `video` (was `youtube`; old stored and policy values are renamed
  when read) with `video.sites` per site. Saves are queued; a change made with a
  key stays until storage has it.

## AI explanations

- `src/core/ai.ts` calls the Messages API with the official SDK, from the
  background only. Key: `storage.local.aiKey`, set through `setAiKey` (admin
  route: extension pages only); `aiKeyStatus` tells only whether one is set and
  its last three characters. Server-side fallback on refusals for Opus/Sonnet.

## Dictionaries and word lists (catalogue)

- Nothing language-specific ships. `src/catalogue/catalogue.ts` lists
  dictionaries (with their sources) and word lists; `install.ts` downloads the
  sources in the background (gzip detected by magic bytes) and builds the pack's
  file with the pack's builder (`src/packs/zh/build.ts`, also used by
  `scripts/build-zh-data.ts` for the tests' dictionary); `store.ts` keeps it
  gzipped in IndexedDB `wordfinch-data`. The registry loads packs from there and
  `forgetPack` drops a loaded one when its dictionary changes.
- Requests: `catalogue`, `installedLanguages` (anyone), `installDictionary`,
  `removeDictionary`, `addList` (Wordfinch's own pages only). Installing or
  removing broadcasts `languagesChanged`: content scripts re-detect the page and
  reload videos. Progress: `catalogueProgress` extension messages.
- Content scripts detect only installed languages; a video whose subtitles are in
  a language without a dictionary gets the state `noDictionary` (toolbar note).
- `setup.html` (first install, toolbar, settings) and the settings section share
  `src/ui/Catalogue.svelte`. Downloads ask for the sources' site access first
  (`permissions.request`, inside the click).
- Tests: the harness installs `tests/fixtures/pages/packs/zh/dict.tsv.gz`
  (built by `pnpm data`) into each fresh browser; `catalogue.test.ts` starts
  without one and installs from stand-in sources (`__catalogueBase`).

## Crunchyroll

- The player may be in a frame of another origin (static.crunchyroll.com). The
  page-world script on www.crunchyroll.com catches the play data
  (`cr-play-service…/v1/<id>/<platform>/<browser>/play`); the site adapter in the
  page hands its tracks to the background per tab (`setVideoTracks`), and the
  adapter in the player frame (`crunchyroll-frame.content.ts`, all frames) reads
  them (`videoTracks`) and fetches the ASS files through the background
  (`fetchSubtitle`, Crunchyroll's hosts only). If the video is in the page, the
  page's adapter shows the subtitles itself.
- ASS events with `\pos`/`\move` or drawings are signs, not dialogue: skipped.

## Other languages

- `src/packs/spaced/`: one pack for every language but Chinese: `Intl.Segmenter`
  word breaks (`intlSegment`), statuses by lower case, meanings from a TEI
  bilingual dictionary (WikDict) read in pieces as it downloads (`TeiBuilder`,
  stored as "headword\tsense\u001fsense"). Japanese uses it too (ICU's word
  breaks; no readings yet).
- `src/packs/detect.ts`: `LANGUAGES` (id, name, bcp47, most common words) and
  `detectLanguage(text, installed, pageLang)`: page lang → kana → Chinese → the
  language with the most common-word hits (≥ 15% of words, 1.5× the next).
- Sites pick subtitle tracks among the installed languages (`LoadContext.languages`).
