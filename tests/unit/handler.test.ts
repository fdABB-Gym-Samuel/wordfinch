import { beforeEach, expect, test } from "vitest";
import { createHandler } from "../../src/core/handler";
import type { TabMessage } from "../../src/core/messages";
import { StatusStore } from "../../src/core/statuses";
import type { LanguagePack } from "../../src/core/types";

// A trivial pack: words are runs of non-spaces, keys lower-cased.
const fakePack = (): LanguagePack => ({
  id: "xx", name: "Test", bcp47: "en",
  load: async () => {},
  segment: (text) => Array.from(text.matchAll(/\S+|\s+/g), (m) => ({
    start: m.index!, end: m.index! + m[0].length, key: /\S/.test(m[0]) ? m[0].toLowerCase() : null,
  })),
  normalize: (s) => s.toLowerCase(),
  lookup: (s) => [{ headword: s, variants: [], reading: "", segments: [], senses: ["test"] }],
  readingOf: (k) => (k === "foo" ? [{ text: "foo", reading: "fu", cls: 1 }] : null),
});

const PAGE = { extensionPage: true };   // requests from wordfinch's own pages
let dbn = 0;
let db: string;
let broadcasts: TabMessage[];
let badges: [number, string][];
const make = () => createHandler({
  getPack: async (id) => { if (id !== "xx") throw new Error(`no language pack "${id}"`); return fakePack(); },
  store: () => StatusStore.open(db),
  setBadge: (tab, text) => badges.push([tab, text]),
  broadcast: (m) => broadcasts.push(m),
});

beforeEach(() => { db = `h${dbn++}`; broadcasts = []; badges = []; });

test("analyze returns tokens with statuses and readings", async () => {
  const h = make();
  await h({ type: "setStatus", lang: "xx", changes: { foo: "known" } }, {});
  expect(await h({ type: "analyze", lang: "xx", texts: ["foo bar"] }, {})).toEqual([[
    { start: 0, end: 3, key: "foo", status: "known", segments: [{ text: "foo", reading: "fu", cls: 1 }] },
    { start: 3, end: 4, key: null, status: "unknown" },
    { start: 4, end: 7, key: "bar", status: "unknown" },
  ]]);
});

test("setStatus broadcasts and returns previous", async () => {
  const h = make();
  expect(await h({ type: "setStatus", lang: "xx", changes: { foo: "known" } }, {})).toEqual({ foo: "unknown" });
  expect(broadcasts).toContainEqual({ type: "statusesChanged", lang: "xx", changes: { foo: "known" } });
});

test("score sets the sender tab's badge", async () => {
  const h = make();
  await h({ type: "score", score: { total: 4, understood: 3, unknownUnique: 1, percent: 75 } }, { tabId: 7 });
  await h({ type: "score", score: { total: 0, understood: 0, unknownUnique: 0, percent: null } }, { tabId: 8 });
  expect(badges).toEqual([[7, "75"], [8, ""]]);
});

test("word list import normalises through the pack and broadcasts", async () => {
  const h = make();
  expect(await h({ type: "importWordList", lang: "xx", text: "Foo\nbaz", status: "known" }, {})).toBe(2);
  expect(broadcasts).toContainEqual({ type: "statusesChanged", lang: "xx", changes: { foo: "known", baz: "known" } });
});

test("status import broadcasts a reload of everything", async () => {
  const h = make();
  const data = { format: "wordfinch-statuses", version: 1, statuses: [{ lang: "xx", key: "foo", status: "known", updated: 1 }] };
  expect(await h({ type: "importStatuses", data, mode: "merge" }, PAGE)).toBe(1);
  expect(broadcasts).toContainEqual({ type: "statusesChanged", lang: "xx", changes: { foo: "known" } });
});

test("errors become replies", async () => {
  const h = make();
  expect(await h({ type: "analyze", lang: "nope", texts: ["x"] }, {})).toEqual({ error: expect.stringMatching(/no language pack/) });
  expect(await h({ type: "bogus" } as never, {})).toEqual({ error: expect.stringMatching(/unknown request/) });
});

test("handler reloads after restart", async () => {
  await make()({ type: "setStatus", lang: "xx", changes: { foo: "known" } }, {});
  const fresh = make();   // a restarted background: new handler, same database
  const [[first]] = (await fresh({ type: "analyze", lang: "xx", texts: ["foo"] }, {})) as { status: string }[][];
  expect(first.status).toBe("known");
});

test("stats count analyze requests", async () => {
  const h = make();
  await h({ type: "analyze", lang: "xx", texts: ["a"] }, {});
  expect(await h({ type: "stats" }, {})).toEqual({ analyze: 1 });
});

test("replace import tells pages which words became unknown", async () => {
  const h = make();
  await h({ type: "setStatus", lang: "xx", changes: { old: "known" } }, {});
  broadcasts = [];
  const data = { format: "wordfinch-statuses", version: 1, statuses: [{ lang: "xx", key: "new", status: "known", updated: 1 }] };
  await h({ type: "importStatuses", data, mode: "replace" }, PAGE);
  expect(broadcasts).toEqual([{ type: "statusesChanged", lang: "xx", changes: { old: "unknown", new: "known" } }]);
});

test("a failed database open is retried on the next request", async () => {
  let opens = 0;
  const h = createHandler({
    getPack: async () => fakePack(),
    store: () => { if (++opens === 1) return Promise.reject(new Error("blocked")); return StatusStore.open(db); },
    setBadge: () => {}, broadcast: () => {},
  });
  expect(await h({ type: "analyze", lang: "xx", texts: ["a"] }, {})).toEqual({ error: "blocked" });
  expect(await h({ type: "analyze", lang: "xx", texts: ["a"] }, {})).toEqual([[{ start: 0, end: 1, key: "a", status: "unknown" }]]);
});

test("anki requests go to the anki sync; without it they're an error", async () => {
  const seen: string[] = [];
  const anki = {
    status: async () => { seen.push("status"); return { state: "off" }; },
    sync: async () => { seen.push("sync"); return { state: "ready" }; },
    login: async (u: string, p: string) => { seen.push(`login ${u} ${p}`); return { state: "ready" }; },
    logout: async () => { seen.push("logout"); return { state: "loggedOut" }; },
    resolve: async (d: string) => { seen.push(`resolve ${d}`); return { state: "ready" }; },
    saveCard: async (c: { word: string }) => { seen.push(`save ${c.word}`); return { queued: false }; },
  };
  const h = createHandler({
    getPack: async () => fakePack(), store: () => StatusStore.open(db), setBadge: () => {}, broadcast: () => {},
    anki: anki as never,
  });
  await h({ type: "ankiStatus" }, {});
  await h({ type: "ankiSync" }, {});
  await h({ type: "ankiLogin", username: "u", password: "p" }, PAGE);
  await h({ type: "ankiLogout" }, PAGE);
  await h({ type: "ankiResolve", direction: "upload" }, PAGE);
  expect(await h({ type: "saveCard", lang: "zh", word: "学", sentence: "", url: "" }, {})).toEqual({ queued: false });
  expect(seen).toEqual(["status", "sync", "login u p", "logout", "resolve upload", "save 学"]);
  expect(await make()({ type: "ankiSync" }, {})).toEqual({ error: expect.stringMatching(/anki/i) });
});

test("account and data requests aren't accepted from web pages", async () => {
  const anki = { login: async () => ({ state: "ready" }) };
  const h = createHandler({ getPack: async () => fakePack(), store: () => StatusStore.open(db), setBadge: () => {}, broadcast: () => {}, anki: anki as never });
  for (const req of [{ type: "ankiLogin", username: "u", password: "p" }, { type: "ankiLogout" }, { type: "ankiResolve", direction: "upload" },
    { type: "exportStatuses" }, { type: "importStatuses", data: {}, mode: "replace" }]) {
    expect(await h(req as never, { tabId: 3 })).toEqual({ error: expect.stringMatching(/settings page/) });   // a web page
    expect(await h(req as never, {})).toEqual({ error: expect.stringMatching(/settings page/) });              // unknown sender
  }
  // wordfinch's own pages (in a tab or not)
  expect(await h({ type: "ankiLogin", username: "u", password: "p" }, { tabId: 3, extensionPage: true })).toEqual({ state: "ready" });
});

test("explanations go to the AI; its key is set and read only from Wordfinch's own pages", async () => {
  const asked: unknown[] = [];
  const keys: Record<string, string> = {};
  const key = () => keys.claude ?? "";
  const h = createHandler({
    getPack: async () => fakePack(), store: () => StatusStore.open(db), setBadge: () => {}, broadcast: () => {},
    explain: async (input) => { asked.push(input); return "it means this"; },
    aiKey: { get: async (p) => keys[p] ?? "", set: async (p, k) => { keys[p] = k; } },
    aiModels: async (p) => [`${p}-model`],
  });
  const input = { lang: "zh", word: "打", sentence: "打车", reading: "dǎ", meanings: ["to hit"] };
  expect(await h({ type: "explain", ...input }, { tabId: 3 })).toBe("it means this");
  expect(asked).toEqual([input]);
  // from a web page's tab: refused
  expect(await h({ type: "setAiKey", key: "stolen" }, { tabId: 3 })).toEqual({ error: expect.stringMatching(/only available/) });
  expect(await h({ type: "aiKeyStatus" }, { tabId: 3 })).toEqual({ error: expect.stringMatching(/only available/) });
  // from the settings page: the key is kept (trimmed), and only whether there is one is told back
  expect(await h({ type: "setAiKey", key: "  sk-ant-123  " }, PAGE)).toBeNull();
  expect(key()).toBe("sk-ant-123");
  expect(await h({ type: "aiKeyStatus" }, PAGE)).toEqual({ set: true, hint: "…123" });
  await h({ type: "setAiKey", key: "" }, PAGE);
  expect(await h({ type: "aiKeyStatus" }, PAGE)).toEqual({ set: false, hint: "" });
  // a key per provider (no provider: Claude's)
  await h({ type: "setAiKey", key: "sk-or-999", provider: "openrouter" }, PAGE);
  expect(keys.openrouter).toBe("sk-or-999");
  expect(await h({ type: "aiKeyStatus", provider: "openrouter" }, PAGE)).toEqual({ set: true, hint: "…999" });
  expect(await h({ type: "aiKeyStatus" }, PAGE)).toEqual({ set: false, hint: "" });
  // a provider's models: from the settings page only (it uses the key)
  expect(await h({ type: "aiModels", provider: "openai" }, PAGE)).toEqual(["openai-model"]);
  expect(await h({ type: "aiModels", provider: "openai" }, { tabId: 3 })).toEqual({ error: expect.stringMatching(/only available/) });
});

test("without AI explanations wired up: an error", async () => {
  expect(await make()({ type: "explain", lang: "zh", word: "a", sentence: "a" }, {})).toEqual({ error: expect.stringMatching(/explanations/i) });
});

test("the catalogue: dictionaries installed and removed only from Wordfinch's own pages; lists mark their words", async () => {
  const installed: Record<string, { id: string; lang: string; entries: number }> = {};
  const h = createHandler({
    getPack: async () => fakePack(), store: () => StatusStore.open(db), setBadge: () => {}, broadcast: (m) => broadcasts.push(m),
    catalogue: {
      installed: async () => ({ ...installed }),
      install: async (id) => { installed.xx = { id, lang: "xx", entries: 3 }; return { entries: 3 }; },
      remove: async (id) => { if (installed.xx?.id === id) delete installed.xx; },
      listWords: async () => ({ lang: "xx", words: ["Foo", "bar"] }),
    },
  });
  expect(await h({ type: "installDictionary", id: "xx-dict" }, { tabId: 1 })).toEqual({ error: expect.stringMatching(/only available/) });
  expect(await h({ type: "installDictionary", id: "xx-dict" }, PAGE)).toEqual({ entries: 3 });
  expect(broadcasts).toContainEqual({ type: "languagesChanged" });
  expect(await h({ type: "installedLanguages" }, { tabId: 1 })).toEqual(["xx"]);
  expect((await h({ type: "catalogue" }, PAGE) as { installed: object }).installed).toMatchObject({ xx: { id: "xx-dict" } });
  expect(await h({ type: "addList", id: "some-list", status: "known" }, { tabId: 1 })).toEqual({ error: expect.stringMatching(/only available/) });
  expect(await h({ type: "addList", id: "some-list", status: "known" }, PAGE)).toBe(2);
  expect(await h({ type: "listStatus", lang: "xx", status: "known" }, PAGE)).toEqual(expect.arrayContaining(["foo", "bar"]));
  expect(await h({ type: "removeDictionary", id: "xx-dict" }, PAGE)).toBeNull();
  expect(await h({ type: "installedLanguages" }, {})).toEqual([]);
});

test("video tracks seen in a tab's page reach the player frame of the same tab only; subtitle files through the background", async () => {
  const fetched: string[] = [];
  const h = createHandler({
    getPack: async () => fakePack(), store: () => StatusStore.open(db), setBadge: () => {}, broadcast: () => {},
    fetchSubtitle: async (url) => { fetched.push(url); return "WEBVTT"; },
  });
  expect(await h({ type: "videoTracks" }, { tabId: 7 })).toBeNull();
  expect(await h({ type: "setVideoTracks", id: "G1", data: { subtitles: {} } }, { tabId: 7 })).toBeNull();
  expect(await h({ type: "videoTracks" }, { tabId: 7 })).toEqual({ id: "G1", data: { subtitles: {} } });
  expect(await h({ type: "videoTracks" }, { tabId: 8 })).toBeNull();
  expect(await h({ type: "setVideoTracks", id: "G1", data: {} }, {})).toEqual({ error: expect.stringMatching(/tab/) });
  expect(await h({ type: "fetchSubtitle", url: "https://v.vrv.co/a.ass" }, { tabId: 7 })).toBe("WEBVTT");
  expect(fetched).toEqual(["https://v.vrv.co/a.ass"]);
});

test("translate: the pack prepares the text for the engine when it says how (and the engine's language)", async () => {
  const seen: [string, string, string[]][] = [];
  const h = createHandler({
    getPack: async () => ({ ...fakePack(), translateAs: "yy", forTranslation: (t: string) => t.toUpperCase() }),
    store: () => StatusStore.open(db), setBadge: () => {}, broadcast: () => {},
    translate: async (from, to, texts) => { seen.push([from, to, texts]); return texts; },
  });
  expect(await h({ type: "translate", from: "xx", to: "en", texts: ["foo bar"], lang: "xx" }, {})).toEqual(["FOO BAR"]);
  expect(seen).toEqual([["yy", "en", ["FOO BAR"]]]);
  await h({ type: "translate", from: "xx", to: "en", texts: ["foo"] }, {});   // no lang: as given
  expect(seen[1]).toEqual(["xx", "en", ["foo"]]);
});
