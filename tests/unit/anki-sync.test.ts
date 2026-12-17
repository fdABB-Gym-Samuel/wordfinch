import { beforeEach, expect, test } from "vitest";
import { HELPER_FORBIDDEN } from "../../src/core/anki-link";
import { createAnkiSync } from "../../src/core/anki-sync";
import type { TabMessage } from "../../src/core/messages";
import { DEFAULT_SETTINGS, mergeSettings, type Settings } from "../../src/core/settings";
import { StatusStore } from "../../src/core/statuses";
import { createZhPack } from "../../src/packs/zh";
import { encodeRow } from "../../src/packs/zh/cedict";
import { ZhDictionary } from "../../src/packs/zh/dictionary";
import { FIXTURE_ROWS } from "./zh-fixture";

type Answer = unknown | ((args: Record<string, unknown>) => unknown);

/** A fake helper: records commands; answers per command; pages like the real one. */
function fakeHelper(answers: Record<string, Answer> = {}) {
  const calls: { cmd: string; args: Record<string, unknown> }[] = [];
  let installed = true;
  const manual: Record<string, unknown> = {};
  const notes: Record<string, number> = {};
  const answer = (cmd: string, args: Record<string, unknown>) => {
    const a = answers[cmd];
    return typeof a === "function" ? (a as (x: Record<string, unknown>) => unknown)(args) : a ?? null;
  };
  return {
    calls,
    notes,
    uninstall() { installed = false; },
    install() { installed = true; },
    link: {
      async request<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
        if (!installed) throw new Error("helper not installed");
        calls.push({ cmd, args });
        if (cmd === "version" && !("version" in answers)) return { version: "0.1.0", protocol: 1 } as T;
        if (cmd === "putManual") { Object.assign(manual, args.records as object); return Object.keys(args.records as object).length as T; }
        if (cmd === "getManual") {
          const keys = Object.keys(manual).sort().filter((k) => args.after == null || k > (args.after as string)).slice(0, args.limit as number);
          const last = keys.at(-1);
          return { records: Object.fromEntries(keys.map((k) => [k, manual[k]])), next: last && Object.keys(manual).some((k) => k > last) ? last : null } as T;
        }
        if (cmd === "wordStatuses") {
          const all = (answer(cmd, args) ?? {}) as Record<string, Record<string, string>>;
          const flat = Object.entries(all).flatMap(([l, ws]) => Object.entries(ws).map(([w, s]) => [l, w, s])).sort();
          const start = (args.offset as number) ?? 0;
          const page: Record<string, Record<string, string>> = {};
          for (const [l, w, s] of flat.slice(start, start + (args.limit as number))) (page[l] ??= {})[w] = s;
          return { words: page, next: start + (args.limit as number) < flat.length ? start + (args.limit as number) : null } as T;
        }
        if (cmd === "addNote") {
          const r = answer(cmd, args);
          if (r instanceof Error) throw r;
          notes[(args.fields as { Word: string }).Word] = 1;
          return (r ?? { noteId: 1, duplicate: false }) as T;
        }
        const r = answer(cmd, args);
        if (r instanceof Error) throw r;
        return r as T;
      },
      close() {},
    },
  };
}

let n = 0;
let store: StatusStore;
let broadcasts: TabMessage[];
let settings: Settings;
let pack: ReturnType<typeof createZhPack>;

beforeEach(async () => {
  store = await StatusStore.open(`as${n++}`);
  broadcasts = [];
  settings = mergeSettings(DEFAULT_SETTINGS, { anki: { enabled: true } }).settings;
  // a fresh dictionary each test (addWords changes it). 天下 is in it with frequency 0, made of
  // two very common words, so the segmenter splits it until Anki says it's a word.
  const row = (simp: string, pinyin: string, freq: number) => encodeRow({ trad: simp, simp, pinyin, senses: ["x"] }, freq);
  pack = createZhPack(async () => ZhDictionary.fromRows([...FIXTURE_ROWS,
    row("天", "tian1", 20000), row("下", "xia4", 20000), row("天下", "tian1 xia4", 0)], 60_101_967));
});

const make = (helper: ReturnType<typeof fakeHelper>) => createAnkiSync({
  link: helper.link,
  store: async () => store,
  settings: async () => settings,
  getPack: async (id) => { if (id !== "zh") throw new Error("no pack"); await pack.load(); return pack; },
  languages: ["zh"],
  broadcast: (m) => broadcasts.push(m),
});

const READY = { status: "ready", message: "", fullSync: null, lastSync: "2026-12-14T10:00:00+00:00" };
const LOGGED_OUT = { status: "loggedOut", message: "not logged in to AnkiWeb", fullSync: null, lastSync: null };
const CONFLICT = { status: "fullSyncRequired", message: "choose", fullSync: "both", lastSync: null, localCards: 3 };
const card = { lang: "zh", word: "学习", sentence: "我学习中文。", url: "https://example.com/" };

test("off when Anki isn't enabled: no requests", async () => {
  settings = DEFAULT_SETTINGS;
  const h = fakeHelper();
  expect((await make(h).sync()).state).toBe("off");
  expect(h.calls).toEqual([]);
});

test("sync without a helper leaves statuses alone", async () => {
  await store.set("zh", { 学习: "known" });
  const h = fakeHelper();
  h.uninstall();
  expect((await make(h).sync()).state).toBe("noHelper");
  expect((await store.get("zh", ["学习"])).get("学习")).toBe("known");
});

test("statuses from Anki are applied and broadcast", async () => {
  const h = fakeHelper({ sync: READY, wordStatuses: { zh: { 學習: "known", 中文: "learning" } } });
  const s = await make(h).sync();
  expect(s).toMatchObject({ state: "ready", lastSync: READY.lastSync });
  expect(await store.get("zh", ["学习", "中文"])).toEqual(new Map([["学习", "known"], ["中文", "learning"]]));
  expect(broadcasts).toContainEqual({ type: "statusesChanged", lang: "zh", changes: { 学习: "known", 中文: "learning" } });
  expect(h.calls.map((c) => c.cmd)).toEqual(["version", "configure", "putManual", "sync", "getManual", "wordStatuses"]);
  expect(h.calls[1].args).toEqual({ noteTypes: [], knownInterval: 21, syncMedia: true });
});

test("big replies are read page by page", async () => {
  const many = Object.fromEntries(Array.from({ length: 12_345 }, (_, i) => [`字${i}`, "learning"]));
  const h = fakeHelper({ sync: READY, wordStatuses: { zh: many } });
  await make(h).sync();
  expect(h.calls.filter((c) => c.cmd === "wordStatuses").length).toBe(3);
  expect((await store.ankiKeys("zh")).length).toBe(12_345);
}, 60_000);   // the fake IndexedDB in unit tests is slow with this many words

test("manual statuses go to Anki, and newer ones come back", async () => {
  await store.set("zh", { 猫: "tracked" });
  const h = fakeHelper({ sync: READY, wordStatuses: {} });
  await h.link.request("putManual", { records: { "zh\u0001狗": ["ignored", Date.now() + 1000] } });
  await make(h).sync();
  expect(h.calls.find((c) => c.cmd === "putManual" && "zh\u0001猫" in (c.args.records as object))).toBeTruthy();
  expect((await store.get("zh", ["狗"])).get("狗")).toBe("ignored");
});

test("offline still applies what wordfinch's copy knows", async () => {
  const h = fakeHelper({ sync: { status: "offline", message: "AnkiWeb is unreachable", fullSync: null, lastSync: null }, wordStatuses: { zh: { 中文: "known" } } });
  expect(await make(h).sync()).toMatchObject({ state: "offline", message: "AnkiWeb is unreachable" });
  expect((await store.get("zh", ["中文"])).get("中文")).toBe("known");
});

test("a language whose words are all gone from Anki loses its Anki statuses", async () => {
  const a = make(fakeHelper({ sync: READY, wordStatuses: { zh: { 中文: "known" } } }));
  await a.sync();
  await make(fakeHelper({ sync: READY, wordStatuses: {} })).sync();
  expect((await store.get("zh", ["中文"])).get("中文")).toBe("unknown");
});

test("a full sync choice is reported, and resolving tells the helper what the user saw", async () => {
  const h = fakeHelper({ sync: CONFLICT, wordStatuses: {}, resolveFullSync: READY });
  const a = make(h);
  expect(await a.sync()).toMatchObject({ state: "fullSyncRequired", fullSync: "both", localCards: 3 });
  h.calls.length = 0;
  expect((await a.resolve("download")).state).toBe("ready");
  expect(h.calls[0].cmd).toBe("configure");   // the helper may have restarted since
  expect(h.calls.find((c) => c.cmd === "resolveFullSync")!.args).toEqual({ direction: "download", expected: "both" });
});

test("saving a card: learning now, queued, and not added before a sync has matched AnkiWeb", async () => {
  const h = fakeHelper({ sync: LOGGED_OUT, wordStatuses: {} });
  const a = make(h);
  expect(await a.saveCard(card)).toEqual({ queued: true });
  expect((await store.get("zh", ["学习"])).get("学习")).toBe("learning");
  await a.sync();
  expect(h.calls.some((c) => c.cmd === "addNote")).toBe(false);   // logged out: wordfinch's copy may be empty
  expect((await a.status()).queued).toBe(1);
});

test("queued cards are added after a good sync and dropped only once a later sync sent them", async () => {
  let syncs = 0;
  const h = fakeHelper({ sync: () => (++syncs, READY), wordStatuses: {} });
  const a = make(h);
  await a.saveCard(card);
  await a.sync();
  const cmds = h.calls.map((c) => c.cmd);
  expect(cmds.indexOf("addNote")).toBeGreaterThan(cmds.indexOf("sync"));
  expect(cmds.lastIndexOf("sync")).toBeGreaterThan(cmds.indexOf("addNote"));
  const add = h.calls.find((c) => c.cmd === "addNote")!;
  expect(add.args).toMatchObject({ deck: "wordfinch", fields: { Word: "学习", Meaning: "to learn; to study", Sentence: "我学习中文。" } });
  // the reading, and Anki's own text-to-speech for the word (the system's voice for the language, offline)
  expect((add.args.fields as Record<string, string>).Reading).toBe("xuéxí [anki:tts lang=zh_CN]学习[/anki:tts]");
  // the sentence's reading, syllable by syllable (as in HSK decks), punctuation kept
  expect((add.args.fields as Record<string, string>).SentenceReading).toBe("wǒ xué xí zhōng wén。");
  expect(typeof add.args.cardId).toBe("string");
  expect((await a.status()).queued).toBe(0);
});

test("a card added but not yet sent stays, and goes again after choosing AnkiWeb's copy", async () => {
  let n = 0;   // sync #1 ready, #2 (sending the card) hits a conflict, later ones ready
  const h = fakeHelper({ sync: () => (++n === 2 ? CONFLICT : READY), wordStatuses: {}, resolveFullSync: READY });
  const a = make(h);
  await a.saveCard(card);
  await a.sync();                       // added, then the upload sync hit a conflict
  expect((await a.status()).queued).toBe(1);
  const first = h.calls.filter((c) => c.cmd === "addNote").length;
  await a.resolve("download");          // wordfinch's copy replaced: the card is gone from it
  h.calls.length = 0;
  await a.sync();
  expect(h.calls.filter((c) => c.cmd === "addNote").length).toBe(1);
  expect(first).toBe(1);
  expect((await a.status()).queued).toBe(0);
});

test("a card the helper rejects stays queued", async () => {
  const h = fakeHelper({ sync: READY, wordStatuses: {}, addNote: () => new Error("disk full") });
  const a = make(h);
  await a.saveCard(card);
  await a.sync();
  expect((await a.status()).queued).toBe(1);
});

test("a failed login says why", async () => {
  const h = fakeHelper({ login: () => new Error("AnkiWeb didn't accept that username or password") });
  expect(await make(h).login("u", "bad")).toMatchObject({ state: "loggedOut", message: "AnkiWeb didn't accept that username or password" });
});

test("anki words join the segmenter, also dictionary words it would split", async () => {
  const words = (s: string) => pack.segment(s).filter((t) => t.key).map((t) => s.slice(t.start, t.end));
  await pack.load();
  expect(words("一路平安")).not.toEqual(["一路平安"]);
  expect(words("天下")).toEqual(["天", "下"]);
  await make(fakeHelper({ sync: READY, wordStatuses: { zh: { 一路平安: "learning", 天下: "learning" } } })).sync();
  expect(words("我一路平安")).toEqual(["我", "一路平安"]);
  expect(words("天下")).toEqual(["天下"]);
});

test("a helper too old to report its version asks to be updated, and leaves statuses alone", async () => {
  await store.set("zh", { 学习: "known" });
  const h = fakeHelper({ version: new Error("unknown command 'version'"), sync: READY, wordStatuses: { zh: { 学习: "learning" } } });
  const s = await make(h).sync();
  expect(s.state).toBe("oldHelper");
  expect(s.message).toMatch(/update/i);
  expect(h.calls.map((c) => c.cmd)).toEqual(["version"]);
  expect((await store.get("zh", ["学习"])).get("学习")).toBe("known");
});

test("a helper with an older protocol asks to be updated", async () => {
  const h = fakeHelper({ version: { version: "0.0.9", protocol: 0 }, sync: READY });
  expect((await make(h).sync()).state).toBe("oldHelper");
});

test("logging in with an old helper says so instead of 'logged out'", async () => {
  const h = fakeHelper({ version: new Error("unknown command 'version'") });
  expect((await make(h).login("u", "p")).state).toBe("oldHelper");
  expect(h.calls.some((c) => c.cmd === "login")).toBe(false);
});

test("a helper that doesn't know this copy of Wordfinch asks for an update", async () => {
  const h = fakeHelper({ version: new Error(HELPER_FORBIDDEN) });
  expect((await make(h).sync()).state).toBe("oldHelper");
});

test("probe: asks whether the helper is there without a sync (nothing shown changes); once it answers, syncs", async () => {
  const h = fakeHelper({ sync: READY });
  h.uninstall();
  const persisted: string[] = [];
  const a = createAnkiSync({
    link: h.link, store: async () => store, settings: async () => settings, languages: ["zh"], broadcast: () => {},
    getPack: async () => { await pack.load(); return pack; }, persist: (s) => persisted.push(s.state),
  });
  expect((await a.probe()).state).toBe("noHelper");
  expect(persisted).toEqual([]);   // no "syncing" in between: the settings page doesn't redraw
  h.install();
  expect((await a.probe()).state).toBe("ready");
  expect(persisted).toContain("ready");
});

test("a card goes to its language's own deck when it has one, else the general deck", async () => {
  settings = mergeSettings(DEFAULT_SETTINGS, { anki: { enabled: true, deck: "wordfinch", decks: { zh: "Chinese::Reading" } } }).settings;
  const h = fakeHelper({ sync: READY, wordStatuses: {} });
  const a = make(h);
  await a.saveCard(card);
  await a.sync();
  expect(h.calls.find((c) => c.cmd === "addNote")!.args.deck).toBe("Chinese::Reading");
});

test("after a sync with media, Wordfinch asks until Anki's media sync is done (the helper stays open meanwhile)", async () => {
  settings = mergeSettings(DEFAULT_SETTINGS, { anki: { enabled: true, syncMedia: true } }).settings;
  let left = 3;
  const h = fakeHelper({ sync: READY, wordStatuses: {}, mediaSync: () => ({ active: left-- > 0 }) });
  const a = createAnkiSync({ link: h.link, store: async () => store, settings: async () => settings, languages: ["zh"],
    broadcast: () => {}, getPack: async () => { await pack.load(); return pack; }, mediaPollMs: 5 });
  await a.sync();
  await new Promise((r) => setTimeout(r, 100));
  expect(h.calls.filter((c) => c.cmd === "mediaSync").length).toBe(4);   // three times running, then done: no more
});

test("without media sync, nothing to wait for", async () => {
  settings = mergeSettings(DEFAULT_SETTINGS, { anki: { enabled: true, syncMedia: false } }).settings;
  const h = fakeHelper({ sync: READY, wordStatuses: {}, mediaSync: { active: true } });
  const a = createAnkiSync({ link: h.link, store: async () => store, settings: async () => settings, languages: ["zh"],
    broadcast: () => {}, getPack: async () => { await pack.load(); return pack; }, mediaPollMs: 5 });
  await a.sync();
  await new Promise((r) => setTimeout(r, 50));
  expect(h.calls.filter((c) => c.cmd === "mediaSync")).toHaveLength(0);
});

test("a card with a video clip goes through a helper from before clips: without the clip", async () => {
  const h = fakeHelper({ sync: READY, wordStatuses: {}, addNote: (args: Record<string, unknown>) =>
    (args.media as { field: string }[]).some((m) => m.field === "Video") ? new Error("media field must be Screenshot or Audio, not 'Video'") : undefined });
  const a = make(h);
  await a.saveCard({ ...card, media: [{ field: "Screenshot", name: "s.webp", data: "AA" }, { field: "Video", name: "c.webm", data: "BB" }] });
  await a.sync();
  const adds = h.calls.filter((c) => c.cmd === "addNote");
  expect(adds.at(-1)!.args.media).toEqual([{ field: "Screenshot", name: "s.webp", data: "AA" }]);
  expect((await a.status()).queued).toBe(0);
});

test("a card saved while a sync runs goes out with a sync right after it, not 30 minutes later", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let syncs = 0;
  const h = fakeHelper({ wordStatuses: {}, sync: () => (++syncs, READY) });
  const slow = { ...h.link, request: async <T,>(cmd: string, args?: Record<string, unknown>) => {
    if (cmd === "sync" && syncs === 0) await gate;   // the first sync takes a while
    return h.link.request<T>(cmd, args);
  } };
  const a = createAnkiSync({ link: slow, store: async () => store, settings: async () => settings, languages: ["zh"],
    broadcast: () => {}, getPack: async () => { await pack.load(); return pack; } });
  const first = a.sync();
  await new Promise((r) => setTimeout(r, 20));
  await a.saveCard(card);   // while the first sync waits
  release();
  await first;
  await new Promise((r) => setTimeout(r, 100));
  expect(h.calls.some((c) => c.cmd === "addNote")).toBe(true);
  expect((await a.status()).queued).toBe(0);
});
