# glean architecture

How the parts fit together, for whoever works on it next. The design and its
reasons are in `docs/superpowers/specs/2026-12-14-glean-design.md`; this is the
code as built (phase 1, the page reader).

## Parts

```
page ── content script (src/entrypoints/content.ts)
          detect language → PageController (src/page/controller.ts)
            Scanner      src/page/scan.ts        which text nodes, visible first, mutations
            WordLayer    src/page/words.ts       <glean-word> elements: underlines, ruby, tone colours
          PopupController (src/page/popup.ts)  dictionary popup in a shadow root
                 │  runtime messages (src/core/messages.ts)
                 ▼
background (src/entrypoints/background.ts) → createHandler (src/core/handler.ts)
            language packs   src/packs/registry.ts → src/packs/zh/*
            StatusStore      src/core/statuses.ts (IndexedDB "glean")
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
   `WordLayer.wrap` inserts glean's copy (`<glean-word data-glean-key
   data-glean-status>` per word, plain text between) before the page's text
   node and empties that node, which stays in place. If the page writes new
   text into it, the scanner reports it and the copy is rebuilt; if the page
   removes it, the copy is removed (`onRemoved`). The scanner ignores word
   elements and glean's own text pieces.
5. Underlines are CSS on `glean-word[data-glean-status]`: a background line
   inset 1px at each end, so neighbouring words have separate underlines and
   layout doesn't change. A status change just sets the attribute. Ruby (one
   `<rt>` per character) and tone colours (`<glean-c data-c>` per character,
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
background ── AnkiLink (src/core/anki-link.ts) ── runtime.connectNative("glean")
   createAnkiSync (src/core/anki-sync.ts)               │ native messaging (length + JSON)
                                                         ▼
                                    glean-helper (helper/glean_helper, Python + nixpkgs anki)
                                    $GLEAN_DATA (~/.local/share/glean): collection.anki2, auth.json
                                         ▲ AnkiWeb sync
```

- Helper commands (`server.py`): `status`, `login`, `logout`, `configure`
  (note type fields, known interval), `sync`, `resolveFullSync`,
  `wordStatuses`, `getManual`/`putManual` (manual statuses in the collection
  config `glean.statuses`, newest per word wins), `addNote`.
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
  manifest allows the extension by id.

## Storage

- Statuses: IndexedDB `glean`, store `statuses`, key `[lang, key]`, value
  `{ lang, key, status, updated }`. Unknown = no record.
- Settings: `storage.local.settings` (only what the user changed), merged over
  `DEFAULT_SETTINGS`, then `storage.managed` (policies) on top. `mergeSettings`
  validates every value and ignores bad ones.
- Last bulk "mark as known", for undo: `storage.session.lastBulk`.
- Anki: `anki` store (statuses from Anki), `cards` store (cards waiting for the
  helper), `storage.local.ankiStatus` (last sync state, shown in the UI).

## The Chinese pack

- `scripts/build-zh-data.ts` turns the vendored CC-CEDICT and jieba snapshots
  into `public/packs/zh/dict.tsv.gz` (one row per CEDICT entry with jieba's
  frequency of its simplified form; first line `#total\t<n>`). The background
  fetches and decompresses it on first use (well under a second).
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
