# wordfinch phase 1 (page reader) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Firefox + Chromium extension that underlines every Chinese word on a page by status, shows a dictionary popup, offers pinyin/tone-colour aids and shows a comprehension score, with a language-agnostic core.

**Architecture:** WXT builds one TypeScript code base for both browsers. The background script owns the language packs (Chinese: CC-CEDICT + jieba frequencies, loaded from a file shipped in the extension), the IndexedDB status store and settings; content scripts scan text nodes, ask the background to analyse them, and paint statuses with the CSS Custom Highlight API. UI is Svelte 5 inside Shadow DOM.

**Tech Stack:** Node 22, pnpm, WXT 0.21, Svelte 5, TypeScript, `idb`, Vitest (+ `fake-indexeddb`), `puppeteer-core` (end-to-end in real Firefox and Chromium from nixpkgs), Nix flake.

**Spec:** `docs/superpowers/specs/2026-12-14-wordfinch-design.md` (sections: Architecture, Language packs, Words on pages, Settings, Settled after review, Testing). Phase 2 (Anki), 3 (YouTube), 4 are out of scope here.

## Global Constraints

- Manifest V3 for both browsers; Firefox add-on id `wordfinch@fdabb-gym-samuel`.
- Nothing under `src/core/`, `src/page/` or `src/ui/` may mention Chinese, pinyin, tones by number, or CJK ranges. Language-specific code lives in `src/packs/<id>/`. The core talks to packs only through `LanguagePack` (Task 3). Tone colours are "reading segment classes" `1..5` to the core.
- Statuses: `unknown | learning | known | tracked | ignored`. Absent from the store = `unknown`.
- Default status styling: unknown red underline, learning yellow, tracked mauve, known and ignored none. Default tone colours (anki-bar's): 1 red, 2 peach, 3 green, 4 blue, 5 subtext0. Catppuccin Mocha hex values.
- Never modify `input`, `textarea`, `[contenteditable]`, `script`, `style`, `noscript`, our own UI; `code`/`pre` skipped by default (setting `skipCode`).
- No network use at all in phase 1 (the dictionary ships inside the extension).
- Data snapshots: `data/cedict_ts.u8.gz` (CC-CEDICT 2026-12-14, CC BY-SA 4.0) and `data/jieba-dict.txt.gz` (jieba commit `67fa2e36e72f69d9134b8a1037b83fbb070b9775`, MIT, total frequency 60101967). Attribution in README and the options page.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Work on branch `phase1`, merge to `main` locally when done; never push.

## Review Focus

1. **Pages with no Chinese** (most pages the user visits): no DOM changes, no highlights, no `analyze` messages. → Task 6 e2e `english page untouched`.
2. **Huge or endless pages** (a web-novel chapter, infinite scroll): scanning must not freeze the page. → Task 6 e2e `long page stays responsive` (200 000 characters; a 50 ms interval timer never sees a gap > 250 ms while scanning).
3. **Sites that re-render text** (React/Vue replacing text nodes): stale ranges are dropped, new nodes are painted, ruby restore never throws. → Task 6 e2e `replaced nodes repainted`, Task 8 e2e `ruby off after rerender`.
4. **Chromium stopping the background service worker** mid-session: the next request reloads the dictionary and answers. → Task 5 unit `handler reloads after restart`, Task 6 e2e `survives service worker stop` (Chromium only).
5. **Typing in editors on a Chinese page** (comment boxes, Google Docs-like `contenteditable`): text typed stays exactly as typed, no highlights inside. → Task 6 e2e `editables untouched`.

---

## File structure

```
flake.nix                      dev shell (node, pnpm, firefox, chromium, web-ext), later packages
package.json, wxt.config.ts, tsconfig.json, vitest.config.ts
data/                          vendored dictionary snapshots + SOURCES.md
scripts/build-zh-data.ts       data/ → public/packs/zh/dict.tsv.gz (generated, git-ignored)
src/core/types.ts              Status, Token, AnalyzedToken, ReadingSegment, Entry, LanguagePack
src/core/segment-intl.ts       default Intl.Segmenter-based segmenter
src/core/settings.ts           Settings type, defaults, merge (local + managed)
src/core/statuses.ts           IndexedDB status store, export/import
src/core/wordlist.ts           word list parsing
src/core/score.ts              comprehension score
src/core/messages.ts           request/response types + send helpers
src/core/handler.ts            background request handler (pure, testable)
src/packs/detect.ts            detectLanguage(text) over all packs' detectors (content-safe, tiny)
src/packs/registry.ts          id → lazy LanguagePack
src/packs/zh/detect.ts         Han detector
src/packs/zh/pinyin.ts         numbered pinyin → syllables with tone
src/packs/zh/cedict.ts         CC-CEDICT line parser
src/packs/zh/dictionary.ts     load dict.tsv.gz, indexes
src/packs/zh/segment.ts        jieba-style max-probability segmentation
src/packs/zh/index.ts          the zh LanguagePack
src/page/scan.ts               text-node collection, skip rules, mutation observer, chunking
src/page/highlights.ts         CSS highlight registry + injected ::highlight styles
src/page/hit.ts                point → (text node, token)
src/page/ruby.ts               ruby insertion/restore
src/page/controller.ts         ties scan, analyze, highlights, popup, score together
src/ui/theme.ts                Catppuccin palette, CSS variables from settings
src/ui/WordPopup.svelte        dictionary popup (shadow root)
src/ui/Toolbar.svelte          toolbar popup
src/ui/Options.svelte          options page
src/entrypoints/background.ts, content.ts, popup/, options/
tests/unit/*.test.ts           Vitest
tests/e2e/harness.ts, tests/e2e/*.test.ts, tests/fixtures/pages/*.html
```

---

### Task 1: Project scaffold and two-browser test harness

**Files:**
- Create: `flake.nix`, `package.json`, `wxt.config.ts`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `data/SOURCES.md`, `src/entrypoints/background.ts`, `src/entrypoints/content.ts`, `tests/e2e/harness.ts`, `tests/e2e/smoke.test.ts`, `tests/fixtures/pages/hello.html`

**Interfaces:**
- Produces: `pnpm build` → `.output/firefox-mv3/` and `.output/chrome-mv3/`; `pnpm test` (unit), `pnpm e2e` (end-to-end, both browsers).
- Produces in `tests/e2e/harness.ts`:
  - `type BrowserName = "firefox" | "chromium"`
  - `startFixtureServer(): Promise<{ url(path: string): string; close(): Promise<void> }>` (serves `tests/fixtures/pages/`, random port, `http://127.0.0.1`)
  - `launch(name: BrowserName): Promise<{ browser: Browser; open(url: string): Promise<Page>; background(): Promise<WebWorker | Page>; close(): Promise<void> }>` — puppeteer-core, headless, `executablePath` from `WORDFINCH_FIREFOX_BIN` / `WORDFINCH_CHROMIUM_BIN`, extension installed with `browser.installExtension(<.output dir>)`.
  - `forEachBrowser(fn: (name: BrowserName) => void)` — `describe.each` over both.
- Content script marks pages with `document.documentElement.dataset.wordfinch = "ready"` (kept permanently; tests rely on it).

- [ ] **Step 1:** `flake.nix` dev shell with `nodejs_22`, `pnpm`, `firefox`, `chromium`, `web-ext`, and `WORDFINCH_FIREFOX_BIN`/`WORDFINCH_CHROMIUM_BIN` set to the nix binaries. `nix develop -c pnpm --version` prints a version.
- [ ] **Step 2:** WXT project with the Svelte module, `srcDir: "src"`, manifest: name `wordfinch`, gecko id from Global Constraints, `host_permissions: ["<all_urls>"]`, permissions `storage`, `unlimitedStorage`. Content script on `<all_urls>`, `run_at: document_idle`, top frame only. `wxt.config.ts` builds both targets with `pnpm build` (`wxt build -b firefox --mv3 && wxt build -b chrome`).
- [ ] **Step 3: Write the failing e2e test** `tests/e2e/smoke.test.ts`:

```ts
forEachBrowser((name) => {
  test(`${name}: content script runs`, async () => {
    const page = await ctx.open(server.url("hello.html"));
    await page.waitForFunction(() => document.documentElement.dataset.wordfinch === "ready", { timeout: 10_000 });
  });
});
```

- [ ] **Step 4:** Run `nix develop -c pnpm e2e` → FAIL (marker never set).
- [ ] **Step 5:** Content script sets the marker. If Firefox doesn't run it because the host permission isn't granted to a temporarily installed MV3 add-on, fix that in the manifest/harness (not by skipping Firefox) and note how in `tests/e2e/harness.ts`.
- [ ] **Step 6:** `pnpm e2e` → PASS in both browsers. `pnpm test` runs (no unit tests yet is fine: `--passWithNoTests`).
- [ ] **Step 7:** `data/SOURCES.md` (where each snapshot came from, date/commit, licence). Commit `chore: scaffold wordfinch`.

### Task 2: Chinese data — pinyin, CC-CEDICT parser, data build

**Files:**
- Create: `src/core/types.ts` (only `ReadingSegment` for now), `src/packs/zh/pinyin.ts`, `src/packs/zh/cedict.ts`, `scripts/build-zh-data.ts`
- Test: `tests/unit/zh-pinyin.test.ts`, `tests/unit/zh-cedict.test.ts`

**Interfaces:**
- Produces (`src/core/types.ts`): `interface ReadingSegment { text: string; reading: string; cls: number }` — `text` the characters the reading belongs to, `reading` display form, `cls` 0 = none, 1..5 pack-defined class (tones for zh).
- Produces (`pinyin.ts`): `numberedToMarked(syllable: string): { reading: string; tone: number }` and `readingSegments(word: string, numbered: string): ReadingSegment[]`.
- Produces (`cedict.ts`): `interface CedictEntry { trad: string; simp: string; pinyin: string /* numbered */; senses: string[] }`, `parseCedictLine(line: string): CedictEntry | null`, `encodeRow(e: CedictEntry, freq: number): string`, `decodeRow(row: string): { entry: CedictEntry; freq: number }`.
- Produces: `pnpm data` writes `public/packs/zh/dict.tsv.gz`; `pnpm build` runs it first (`prebuild`). Script runs with `node` directly (type stripping), no extra runner.

- [ ] **Step 1: Failing tests:**

```ts
expect(numberedToMarked("zhong1")).toEqual({ reading: "zhōng", tone: 1 });
expect(numberedToMarked("lu:4")).toEqual({ reading: "lǜ", tone: 4 });
expect(numberedToMarked("Lu:e4")).toEqual({ reading: "Lüè", tone: 4 });
expect(numberedToMarked("gou3")).toEqual({ reading: "gǒu", tone: 3 });
expect(numberedToMarked("liu2")).toEqual({ reading: "liú", tone: 2 });
expect(numberedToMarked("de5")).toEqual({ reading: "de", tone: 5 });
expect(numberedToMarked("r5")).toEqual({ reading: "r", tone: 5 });
expect(readingSegments("发展", "fa1 zhan3")).toEqual([
  { text: "发", reading: "fā", cls: 1 }, { text: "展", reading: "zhǎn", cls: 3 }]);
// syllable count ≠ character count: one segment for the whole word, cls 0
expect(readingSegments("AA制", "A A zhi4")).toEqual([{ text: "AA制", reading: "A A zhì", cls: 0 }]);
expect(parseCedictLine("發展中國家 发展中国家 [fa1 zhan3 zhong1 guo2 jia1] /developing country/"))
  .toEqual({ trad: "發展中國家", simp: "发展中国家", pinyin: "fa1 zhan3 zhong1 guo2 jia1", senses: ["developing country"] });
expect(parseCedictLine("# comment")).toBeNull();
expect(decodeRow(encodeRow(e, 42))).toEqual({ entry: e, freq: 42 });   // senses containing "/" and ";" survive
```

- [ ] **Step 2:** `pnpm test` → FAIL (modules missing).
- [ ] **Step 3:** Implement. Tone mark placement: on `a` or `e` if present; `o` in `ou`; otherwise the last vowel; `u:`/`v` → `ü`; keep the syllable's capitalisation. `encodeRow` is TSV `trad, simp, pinyin, senses joined by U+001F, freq`.
- [ ] **Step 4:** `scripts/build-zh-data.ts`: read both `.gz` files, freq per simplified word from jieba (missing → 0, meaning "not in jieba"), one row per CEDICT entry, gzip to `public/packs/zh/dict.tsv.gz`. Add `public/packs/` to `.gitignore`.
- [ ] **Step 5:** `pnpm test` → PASS; `pnpm data` creates the file (expect ~120k rows).
- [ ] **Step 6:** Commit `feat(zh): pinyin, CC-CEDICT parsing, data build`.

### Task 3: Language pack interface, Chinese pack, default segmenter

**Files:**
- Modify: `src/core/types.ts`
- Create: `src/core/segment-intl.ts`, `src/packs/zh/{detect,dictionary,segment,index}.ts`, `src/packs/detect.ts`, `src/packs/registry.ts`
- Test: `tests/unit/zh-segment.test.ts`, `tests/unit/zh-pack.test.ts`, `tests/unit/segment-intl.test.ts`, `tests/unit/zh-realdata.test.ts`

**Interfaces:**
- Produces (`types.ts`):

```ts
export type Status = "unknown" | "learning" | "known" | "tracked" | "ignored";
export interface Token { start: number; end: number; key: string | null }   // key null: not a word (space, punctuation, other script)
export interface Entry { headword: string; variants: string[]; reading: string; segments: ReadingSegment[]; senses: string[]; frequency?: number }
export interface LanguagePack {
  id: string; name: string; bcp47: string;
  load(): Promise<void>;                       // idempotent
  segment(text: string): Token[];              // covers the text completely, in order
  normalize(surface: string): string;          // status key for a surface form
  lookup(surface: string): Entry[];            // best first
  readingOf?(key: string): ReadingSegment[] | null;  // preferred reading for ruby/colours
}
```

- Produces: `intlSegment(bcp47: string, text: string): Token[]` (key = lower-cased segment for `isWordLike`, else null).
- Produces: `detectLanguage(text: string): string | null` (`src/packs/detect.ts`; imports only detectors, safe in content scripts). zh detector: ≥ 2 Han characters (`\p{Script=Han}`) in the text.
- Produces: `getPack(id: string): Promise<LanguagePack>` (loads once, cached).
- Produces (`dictionary.ts`): `class ZhDictionary { static fromRows(rows: string[], total: number): ZhDictionary; entries(surface: string): CedictEntry[]; freq(simp: string): number; toSimp(surface: string): string | null; maxLen: number; total: number }` and `loadZhDictionary(url: string): Promise<ZhDictionary>` (fetch + `DecompressionStream("gzip")`). Indexes both simplified and traditional headwords.
- Produces (`segment.ts`): `segmentZh(dict: ZhDictionary, text: string): Token[]`.

- [ ] **Step 1: Failing tests.** Fixture dictionary built with `ZhDictionary.fromRows(rows, 60_101_967)` from rows for 发展 (1000), 发展中 (300), 中国 (2000), 国家 (1500), 家 (800), 中 (500), 我 (5000), 学习 (900), 中文 (400), 學習/学习 (traditional row):

```ts
expect(words("发展中国家")).toEqual(["发展中", "国家"]);              // not 发展/中国/家
expect(words("我學習中文")).toEqual(["我", "學習", "中文"]);
expect(keys("我學習中文")).toEqual(["我", "学习", "中文"]);            // keyed by simplified
expect(tokens("Hi，我")).toEqual([{start:0,end:2,key:null},{start:2,end:3,key:null},{start:3,end:4,key:"我"}]);
expect(keys("龘")).toEqual(["龘"]);                                    // unknown Han char: its own word
// coverage: concatenating token slices gives back the input, for any input
expect(pack.lookup("學習")[0]).toMatchObject({ headword: "学习", variants: ["學習"], reading: "xuéxí" });
expect(pack.readingOf("发展")!.map(s => s.cls)).toEqual([1, 3]);
expect(intlSegment("en", "Hello, world")).toEqual([{start:0,end:5,key:"hello"},{start:5,end:7,key:null},{start:7,end:12,key:"world"}]);
expect(detectLanguage("Hello world")).toBeNull();
expect(detectLanguage("今天天气很好")).toBe("zh");
```

Real-data test (`zh-realdata.test.ts`, skipped when `public/packs/zh/dict.tsv.gz` is missing):
`words("我想你们在家里学习中文")` → `["我","想","你们","在","家里","学习","中文"]`; `words("发展中国家")` → `["发展中国家"]`; loading takes < 2 s.

- [ ] **Step 2:** `pnpm test` → FAIL.
- [ ] **Step 3:** Implement `segmentZh`: split the text into Han runs and others. Non-Han runs: one token each, key null. Han runs: jieba's method.

```
for i from n-1 down to 0:
  route[i] = max over dictionary words w = run[i..j] (j < i+maxLen, plus the single char always)
             of ln(max(freq(w),1)) - ln(total) + route[j+1]     (ties: longer w)
walk route from 0 to emit tokens
```

`freq` is the jieba frequency of the word's simplified form. Pick `lookup` order: exact surface match first, then entries whose senses don't start with "variant of" / "old variant of", and lower-case pinyin (common words) before capitalised (names). `readingOf` uses the first entry in that order.
- [ ] **Step 4:** `pnpm test` → PASS.
- [ ] **Step 5:** Commit `feat: language pack interface and Chinese pack`.

### Task 4: Settings, status store, word lists, score

**Files:**
- Create: `src/core/settings.ts`, `src/core/statuses.ts`, `src/core/wordlist.ts`, `src/core/score.ts`, `public/managed-schema.json`
- Test: `tests/unit/settings.test.ts`, `tests/unit/statuses.test.ts`, `tests/unit/wordlist.test.ts`, `tests/unit/score.test.ts`

**Interfaces:**
- Produces (`settings.ts`):

```ts
export interface Settings {
  theme: { colors: Record<CatppuccinColor, string>; font: string };   // CatppuccinColor: the 26 Mocha names
  statusColors: Record<Status, string | null>;                         // null: no underline
  popup: { hoverModifier: "Shift" | "Alt" | "Control" | "none" | "off"; click: boolean };
  readings: { ruby: "off" | "unknown" | "all"; colors: "off" | "hover" | "always"; classColors: [string, string, string, string, string] };
  skipCode: boolean;
  disabledSites: string[];          // hostnames
}
export const DEFAULT_SETTINGS: Settings;   // values from Global Constraints; popup Shift + click: true
export function mergeSettings(base: Settings, ...layers: unknown[]): { settings: Settings; errors: string[] };
export function loadSettings(): Promise<Settings>;    // defaults ← storage.local "settings" ← storage.managed (managed wins)
export function saveSettings(patch: unknown): Promise<void>;
```
  `mergeSettings` deep-merges known keys, ignores unknown keys and wrong types (reported in `errors`, never thrown). `public/managed-schema.json` mirrors the type (Chromium `storage.managed_schema`).
- Produces (`statuses.ts`):

```ts
export interface StatusRecord { lang: string; key: string; status: Exclude<Status, "unknown">; updated: number }
export interface StatusExport { format: "wordfinch-statuses"; version: 1; statuses: StatusRecord[] }
export class StatusStore {
  static open(dbName?: string): Promise<StatusStore>;          // default "wordfinch"
  get(lang: string, keys: string[]): Promise<Map<string, Status>>;          // missing → "unknown"
  set(lang: string, changes: Record<string, Status>): Promise<Record<string, Status>>;  // returns previous; "unknown" deletes
  exportAll(): Promise<StatusExport>;
  importAll(data: unknown, mode: "merge" | "replace"): Promise<number>;    // validates; throws Error with a readable message
}
```
- Produces (`wordlist.ts`): `parseWordList(text: string, column?: number): string[]` — one word per line; with tabs or commas, takes `column` (default 0); strips HTML tags and surrounding quotes; trims; drops empty lines and duplicates; keeps order.
- Produces (`score.ts`): `interface Score { total: number; understood: number; unknownUnique: number; percent: number | null }`, `computeScore(tokens: { key: string | null; status: Status }[]): Score` — counts word tokens; understood = known | ignored; `unknownUnique` = distinct keys with status unknown; percent rounded, null when total 0.

- [ ] **Step 1: Failing tests** (with `fake-indexeddb/auto`):

```ts
expect(mergeSettings(DEFAULT_SETTINGS, { popup: { hoverModifier: "Alt" } }).settings.popup).toEqual({ hoverModifier: "Alt", click: true });
expect(mergeSettings(DEFAULT_SETTINGS, { skipCode: "yes", bogus: 1 }).errors).toHaveLength(2);
expect(mergeSettings(DEFAULT_SETTINGS, { statusColors: { known: "#a6e3a1" } }, { statusColors: { known: null } }).settings.statusColors.known).toBeNull();
// store
await s.set("zh", { 学习: "known", 中文: "learning" });
expect(await s.get("zh", ["学习", "龘"])).toEqual(new Map([["学习", "known"], ["龘", "unknown"]]));
expect(await s.set("zh", { 学习: "unknown" })).toEqual({ 学习: "known" });
const ex = await s.exportAll(); await fresh.importAll(ex, "replace"); expect(await fresh.exportAll()).toEqual(ex);
await expect(s.importAll({ format: "nope" }, "merge")).rejects.toThrow(/not a wordfinch status export/);
// word list
expect(parseWordList("学习\n<b>中文</b>\n\n学习")).toEqual(["学习", "中文"]);
expect(parseWordList("1\t学习\txuéxí\n2\t中文\tzhōngwén", 1)).toEqual(["学习", "中文"]);
expect(parseWordList('"学习",study', 0)).toEqual(["学习"]);
// score
expect(computeScore([{key:"a",status:"known"},{key:null,status:"unknown"},{key:"b",status:"unknown"},{key:"b",status:"unknown"},{key:"c",status:"ignored"}]))
  .toEqual({ total: 4, understood: 2, unknownUnique: 1, percent: 50 });
```

- [ ] **Step 2:** FAIL. **Step 3:** Implement (`idb`; object store `statuses`, key path `["lang","key"]`). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: settings, status store, word lists, score`.

### Task 5: Background request handler

**Files:**
- Create: `src/core/messages.ts`, `src/core/handler.ts`
- Modify: `src/entrypoints/background.ts`
- Test: `tests/unit/handler.test.ts`

**Interfaces:**
- Consumes: Tasks 3–4.
- Produces (`messages.ts`):

```ts
export interface AnalyzedToken extends Token { status: Status; segments?: ReadingSegment[] }
export type Request =
  | { type: "analyze"; lang: string; texts: string[] }                         // → AnalyzedToken[][]
  | { type: "lookup"; lang: string; text: string }                             // → Entry[]
  | { type: "setStatus"; lang: string; changes: Record<string, Status> }       // → previous Record<string, Status>
  | { type: "score"; score: Score }                                            // → null; badge for the sender's tab
  | { type: "exportStatuses" }                                                 // → StatusExport
  | { type: "importStatuses"; data: unknown; mode: "merge" | "replace" }       // → number
  | { type: "importWordList"; lang: string; text: string; column?: number; status: Status };  // → number
export type TabMessage =                                                       // background/popup → content
  | { type: "statusesChanged"; lang: string; changes: Record<string, Status> }
  | { type: "collectUnknown" }                                                 // → { lang: string; keys: string[] } | null
  | { type: "getScore" };                                                      // → Score | null
export function send<R extends Request>(req: R): Promise<ResponseOf<R>>;      // throws Error(message) on { error }
export function sendToTab<M extends TabMessage>(tabId: number, msg: M): Promise<TabResponseOf<M>>;
```
- Produces (`handler.ts`): `createHandler(deps: { getPack(id: string): Promise<LanguagePack>; store: () => Promise<StatusStore>; setBadge(tabId: number, text: string): void; broadcast(msg: TabMessage): void }): (req: Request, sender: { tabId?: number }) => Promise<unknown>`. Errors become `{ error: string }` replies, never unhandled rejections. `setStatus` and both imports broadcast `statusesChanged`.

- [ ] **Step 1: Failing tests** with a fake pack (whitespace segmenter) and real `StatusStore` on fake-indexeddb:

```ts
await h({ type: "setStatus", lang: "xx", changes: { foo: "known" } }, {});
expect(await h({ type: "analyze", lang: "xx", texts: ["foo bar"] }, {}))
  .toEqual([[{ start: 0, end: 3, key: "foo", status: "known" }, { start: 3, end: 4, key: null, status: "unknown" }, { start: 4, end: 7, key: "bar", status: "unknown" }]]);
expect(broadcasts).toContainEqual({ type: "statusesChanged", lang: "xx", changes: { foo: "known" } });
await h({ type: "score", score: { total: 4, understood: 3, unknownUnique: 1, percent: 75 } }, { tabId: 7 });
expect(badges).toContainEqual([7, "75"]);
expect(await h({ type: "importWordList", lang: "xx", text: "Foo\nbaz", status: "known" }, {})).toBe(2);   // normalised via pack
expect(await h({ type: "analyze", lang: "nope", texts: ["x"] }, {})).toEqual({ error: expect.stringMatching(/no language pack/) });
// handler reloads after restart: a second createHandler over the same DB answers analyze with stored statuses
```

- [ ] **Step 2:** FAIL. **Step 3:** Implement; `background.ts` wires `browser.runtime.onMessage` → handler (returning the promise), `browser.action.setBadgeText/BackgroundColor` per tab, and `broadcast` via `browser.tabs.query({})` + `tabs.sendMessage` ignoring tabs without the content script. No top-level `await`; the pack loads on first use.
- [ ] **Step 4:** PASS. **Step 5:** Commit `feat: background request handler`.

### Task 6: Scanning and status underlines

**Files:**
- Create: `src/page/scan.ts`, `src/page/highlights.ts`, `src/page/controller.ts`
- Modify: `src/entrypoints/content.ts`
- Test: `tests/e2e/underlines.test.ts`; fixtures `tests/fixtures/pages/{zh-simple,zh-traditional,english,long,dynamic,editables}.html`

**Interfaces:**
- Consumes: `send`, `TabMessage`, `detectLanguage`, `loadSettings`, `computeScore`.
- Produces (`scan.ts`): `class Scanner { constructor(root: Node, opts: { skipCode: boolean; onNodes(nodes: Text[]): void }); start(): void; stop(): void }` — collects eligible text nodes, visible ones first (IntersectionObserver on their parent elements), the rest in idle chunks of ≤ 200 nodes; MutationObserver reports added/changed text nodes; skip rules from Global Constraints plus anything inside `[data-wordfinch-ui]`.
- Produces (`highlights.ts`): `class HighlightLayer { constructor(settings: Settings); paint(node: Text, tokens: AnalyzedToken[]): void; forget(node: Text): void; restyle(settings: Settings): void; clear(): void }` — one `Highlight` per status named `wordfinch-<status>` registered in `CSS.highlights`, a `<style data-wordfinch-ui>` in `document.head` with `::highlight(wordfinch-<status>) { text-decoration: underline 2px <colour>; text-underline-offset: 3px }`; statuses with colour null get no highlight. Detached nodes are forgotten on each paint pass.
- Produces (`controller.ts`): `class PageController { constructor(lang: string, settings: Settings); start(): void; stop(): void; tokensOf(node: Text): AnalyzedToken[] | undefined; allKeys(status?: Status): string[]; applyChanges(changes: Record<string, Status>): void; score(): Score }` — batches up to 100 nodes / 20 000 chars per `analyze`, keeps tokens per node in a `WeakMap`, sends `score` (debounced 1 s) after changes.
- Content entry: if the host is in `disabledSites`, do nothing. Otherwise sample `document.body.textContent` (first 20 000 chars) with `detectLanguage`; if null, watch mutations with a cheap check of added text and start once Chinese appears (stop checking after 60 s or 50 000 chars inspected). Handles `statusesChanged`, `collectUnknown`, `getScore`. Sets `data-wordfinch-lang` on `<html>` when active.

- [ ] **Step 1: Failing e2e tests** (both browsers unless noted):
  - `zh page painted`: on `zh-simple.html` (contains 我想你们在家里学习中文), `CSS.highlights.get("wordfinch-unknown").size` > 0 and a screenshot clip under 学习 contains pixels within ΔE of the red default.
  - `status change repaints`: `send setStatus {学习: "known"}` from the background → within 2 s the ranges for 学习 move out of `wordfinch-unknown`; in a second tab of the same page too.
  - `traditional keyed by simplified`: marking 学习 known also clears the underline of 學習 on `zh-traditional.html`.
  - `english page untouched`: on `english.html`, after 3 s, no `data-wordfinch-lang`, `CSS.highlights.size === 0`, and the background received zero `analyze` requests (count exposed by a test-only `globalThis.__wordfinchStats` in the background, enabled by build mode `test`).
  - `long page stays responsive`: `long.html` (200 000 Han chars in paragraphs): a 50 ms `setInterval` in the page sees no gap > 250 ms during the first 10 s; the visible paragraphs are painted within 2 s.
  - `replaced nodes repainted`: `dynamic.html` replaces all its text nodes after 1 s (React-like); new nodes are painted, no console errors.
  - `editables untouched`: `editables.html` with Chinese in `input`, `textarea`, `[contenteditable]`, `<pre><code>`: no highlight range inside them; typing 你好 into the contenteditable yields exactly `你好` in its `textContent`.
  - `survives service worker stop` (Chromium): stop the worker via CDP `ServiceWorker.stopAllWorkers`, then `setStatus` from a page round-trip still works.
- [ ] **Step 2:** `pnpm build && pnpm e2e` → FAIL.
- [ ] **Step 3:** Implement. If `CSS.highlights` is missing, log once and do nothing (both target browsers have it; no span fallback in phase 1).
- [ ] **Step 4:** PASS in both browsers. **Step 5:** Commit `feat: status underlines on pages`.

### Task 7: Word popup

**Files:**
- Create: `src/page/hit.ts`, `src/ui/theme.ts`, `src/ui/WordPopup.svelte`
- Modify: `src/page/controller.ts`, `src/entrypoints/content.ts`
- Test: `tests/e2e/popup.test.ts`, `tests/unit/theme.test.ts`

**Interfaces:**
- Consumes: `PageController.tokensOf`, `send lookup / setStatus`, `Settings.popup`, `Settings.theme`.
- Produces (`hit.ts`): `hitTest(x: number, y: number, tokensOf: (n: Text) => AnalyzedToken[] | undefined): { node: Text; token: AnalyzedToken; rect: DOMRect } | null` — `caretPositionFromPoint` (fallback `caretRangeFromPoint`), then checks the token's client rects actually contain the point.
- Produces (`theme.ts`): `themeCss(settings: Settings): string` — CSS custom properties `--wordfinch-<colour>`, `--wordfinch-font`, `--wordfinch-status-<status>`, `--wordfinch-class-<1..5>`.
- Popup is mounted once in a shadow root (`createShadowRootUi`, host has `data-wordfinch-ui`). Shows: headword (reading segments coloured by class when `readings.colors !== "off"`), reading, all entries' senses (scrolls past 60 % of the viewport height), a frequency band from `Entry.frequency` (≥ 1000 "common", ≥ 50 "uncommon", else "rare"), the sentence around the word, status buttons with the current one highlighted. Keys while open: `1` unknown, `2` learning, `3` known, `t` tracked, `i` ignored, `Escape` close; only while the popup is open, and never when focus is in an editable.
- Triggers: pointer over a word while `hoverModifier` is held (or always, for `"none"`; never for `"off"`); click on a word not inside `a, button, label, [role=button], summary` when `popup.click`. Selecting text (≥ 1 char, ≤ 20 chars, inside eligible text) looks up the selection instead.

- [ ] **Step 1: Failing tests:**
  - unit: `themeCss(DEFAULT_SETTINGS)` contains `--wordfinch-status-unknown: #f38ba8` and `--wordfinch-class-2: #fab387`.
  - e2e `shift-hover opens popup`: Shift held, move to 学习 → popup shows `学习`, `xuéxí`, a sense containing `learn`.
  - e2e `click opens, link click navigates`: clicking 学习 opens the popup; clicking Chinese text inside `<a href="#x">` changes `location.hash` to `#x` and opens no popup.
  - e2e `key sets status`: with popup open, press `3` → underline of 学习 cleared; button "known" marked current.
  - e2e `selection lookup`: select 家里学 → popup lists 家里 entries (closest dictionary prefix of the selection) without error.
  - e2e `popup unaffected by page CSS`: fixture page with `* { color: lime !important; font-size: 40px !important }` → popup text colour is the theme's `text`.
  - e2e `escape and outside click close`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement (pack `lookup` handles the selection: longest dictionary prefix when there's no exact entry). **Step 4:** PASS both browsers; take a screenshot of the popup for the final report. **Step 5:** Commit `feat: word popup`.

### Task 8: Reading aids (reading colours and ruby)

**Files:**
- Create: `src/page/ruby.ts`
- Modify: `src/page/highlights.ts`, `src/page/controller.ts`
- Test: `tests/e2e/readings.test.ts`

**Interfaces:**
- Consumes: `AnalyzedToken.segments`, `Settings.readings`.
- Produces (`highlights.ts`): additional highlights `wordfinch-class-1..5` (colour set via `::highlight(wordfinch-class-N) { color: ... }`) used for `colors: "always"`, and `wordfinch-hover-class-N` filled only for the hovered word for `"hover"`.
- Produces (`ruby.ts`): `class RubyLayer { apply(node: Text, tokens: AnalyzedToken[], mode: "unknown" | "all"): void; restoreAll(): void }` — replaces the text node with a fragment of text and `<ruby data-wordfinch-ui-ruby><rb>字</rb><rt>zì</rt></ruby>` per segment, records the original node, and on restore puts the original back (if its replacement fragment's nodes are no longer in the document, drop the record silently). Ruby-wrapped words still get underlines (the controller re-registers the new text nodes).
- Settings changes (`storage.onChanged`) apply live: switching ruby off restores the page.

- [ ] **Step 1: Failing e2e tests:**
  - `colours always`: 学 of 学习 has `wordfinch-class-2` coverage; screenshot pixel near peach.
  - `colours hover`: no class highlights until Shift-hover over 学习, removed after leaving.
  - `ruby unknown only`: 学习 unknown → `<rt>` with `xué`; after marking known, its ruby disappears; known words never get ruby.
  - `ruby off restores page`: `document.body.innerHTML` after on→off equals the original.
  - `ruby off after rerender`: `dynamic.html` replaces nodes while ruby is on; switching off throws nothing.
  - `layout`: with ruby off, enabling then disabling the extension's underlines changes no element's bounding box (`getBoundingClientRect` of all `<p>` identical).
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS both browsers. **Step 5:** Commit `feat: reading colours and ruby`.

### Task 9: Toolbar popup and options page

**Files:**
- Create: `src/ui/Toolbar.svelte`, `src/entrypoints/popup/{index.html,main.ts}`, `src/ui/Options.svelte`, `src/entrypoints/options/{index.html,main.ts}`
- Test: `tests/e2e/toolbar.test.ts`, `tests/e2e/options.test.ts`

**Interfaces:**
- Consumes: `sendToTab collectUnknown / getScore`, `send setStatus / exportStatuses / importStatuses / importWordList`, `loadSettings`, `saveSettings`.
- Toolbar popup (opened in tests as `browser-extension://…/popup.html?tab=<id>` — the page reads the tab id from the query when present, else the active tab):
  - Score: percent large, "N unknown words on this page".
  - "Mark remaining unknown as known" → `collectUnknown` → `setStatus` all to known; stores `{ tabId, previous }` in `storage.session` under `lastBulk`; an "Undo" button appears while `lastBulk` is for this tab and restores `previous`.
  - Per-site switch "Enabled on <host>" editing `disabledSites` (reload notice when switched on/off).
  - Link to options.
- Options page sections: Appearance (theme colours, font, status colours with "no underline" checkbox), Popup (modifier, click), Reading aids (ruby mode, colours mode, five class colours), Pages (skip code, disabled sites list), Words (export statuses as file `wordfinch-statuses-YYYY-MM-DD.json`, import file with merge/replace, import word list: paste box or file, column number, target status), About (licences: CC-CEDICT CC BY-SA 4.0, jieba MIT). Fields controlled by managed storage are shown disabled with "set by your system configuration".

- [ ] **Step 1: Failing e2e tests:**
  - `toolbar shows score`: on `zh-simple.html` after marking 我 known, popup shows a percent equal to the content script's `getScore().percent`.
  - `bulk known and undo`: "Mark remaining unknown as known" → page has no `wordfinch-unknown` ranges; "Undo" → same ranges as before.
  - `disable site`: switch off → after reload, no `data-wordfinch-lang`.
  - `options change applies live`: set unknown colour to `#89b4fa` → open page's underline pixel near blue without reload.
  - `export import round trip`: export, clear via replace with empty export, import the file → statuses restored.
  - `word list import`: paste `学习\n中文`, status known → both words lose their underline on an open page.
  - `managed setting locked`: in build mode `test`, a stubbed `storage.managed` returning `{ readings: { ruby: "all" } }` → the ruby control is disabled and shows "set by your system configuration".
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS both browsers; screenshots of both pages for the report. **Step 5:** Commit `feat: toolbar popup and options page`.

### Task 10: Packaging, docs, full verification

**Files:**
- Modify: `flake.nix`
- Create: `README.md`, `docs/ARCHITECTURE.md`, `scripts/sign-firefox.sh`

**Interfaces:**
- Produces: `nix build .#firefox` → `result/wordfinch-firefox.zip` (unsigned xpi contents), `nix build .#chromium` → unpacked dir + zip; `nix flake check` runs the unit tests and the data build. Dependencies fetched with nixpkgs' pnpm dependency fetcher (fixed hash).
- `scripts/sign-firefox.sh`: `web-ext sign --channel unlisted` using `AMO_JWT_ISSUER`/`AMO_JWT_SECRET` from the environment; prints the signed `.xpi` path.

- [ ] **Step 1:** Packages + check; `nix build .#firefox .#chromium && nix flake check` succeed.
- [ ] **Step 2:** README: what it does, install for Firefox (signing once with an AMO key, publishing the signed `.xpi` as a GitHub release, `ExtensionSettings` policy snippet with `install_url` and `force_installed`, matching the user's existing `firefox.nix` style; dev via `web-ext run`), Chromium (load unpacked / policy), settings from Nix via `policies."3rdparty".Extensions."wordfinch@fdabb-gym-samuel"` (example setting the font and ruby mode), without Nix (`pnpm install && pnpm build`), data licences, how to add a language pack (the `LanguagePack` interface, where detectors go). `docs/ARCHITECTURE.md`: components, message types, data flow.
- [ ] **Step 3:** Full run: `pnpm test && pnpm build && pnpm e2e` in both browsers, all green; manual check in a real Firefox window with `web-ext run` on a Chinese site (e.g. a Wikipedia zh article) with screenshots.
- [ ] **Step 4:** Commit `docs: readme, architecture, packaging`; merge `phase1` into `main` locally.

## Deferred from the spec (not phase 1)

- Yomitan dictionary import (no second language yet; the `LanguagePack` interface keeps room for it).
- Simplified ↔ traditional display conversion of page text (statuses already shared across scripts via CEDICT).
- "Save card", tracked-word list page (need phase 2).
