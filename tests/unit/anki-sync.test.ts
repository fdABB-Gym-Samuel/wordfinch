import { beforeEach, expect, test } from "vitest";
import { createAnkiSync } from "../../src/core/anki-sync";
import type { TabMessage } from "../../src/core/messages";
import { DEFAULT_SETTINGS, mergeSettings, type Settings } from "../../src/core/settings";
import { StatusStore } from "../../src/core/statuses";
import { createZhPack } from "../../src/packs/zh";
import { fixtureDictionary } from "./zh-fixture";

/** A fake helper: records commands, answers from `answers` (a function or a value per command). */
function fakeHelper(answers: Record<string, unknown> = {}) {
  const calls: { cmd: string; args: Record<string, unknown> }[] = [];
  let installed = true;
  const manual: Record<string, unknown> = {};
  return {
    calls,
    uninstall() { installed = false; },
    install() { installed = true; },
    link: {
      async request<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
        if (!installed) throw new Error("helper not installed");
        calls.push({ cmd, args });
        if (cmd === "putManual") Object.assign(manual, args.records as object);
        if (cmd === "getManual") return manual as T;
        const a = answers[cmd];
        return (typeof a === "function" ? a(args) : a ?? null) as T;
      },
      close() {},
    },
  };
}

let n = 0;
let store: StatusStore;
let broadcasts: TabMessage[];
let settings: Settings;
const pack = createZhPack(async () => fixtureDictionary());

beforeEach(async () => {
  store = await StatusStore.open(`as${n++}`);
  broadcasts = [];
  settings = mergeSettings(DEFAULT_SETTINGS, { anki: { enabled: true } }).settings;
});

const make = (helper: ReturnType<typeof fakeHelper>) => createAnkiSync({
  link: helper.link,
  store: async () => store,
  settings: async () => settings,
  getPack: async () => { await pack.load(); return pack; },
  broadcast: (m) => broadcasts.push(m),
});

const READY = { status: "ready", message: "", fullSync: null, lastSync: "2026-12-14T10:00:00+00:00" };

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
  const s = await make(h).sync();
  expect(s.state).toBe("noHelper");
  expect((await store.get("zh", ["学习"])).get("学习")).toBe("known");
});

test("statuses from Anki are applied and broadcast", async () => {
  const h = fakeHelper({ sync: READY, wordStatuses: { zh: { 學習: "known", 中文: "learning" } } });
  const s = await make(h).sync();
  expect(s).toMatchObject({ state: "ready", lastSync: READY.lastSync });
  expect(await store.get("zh", ["学习", "中文"])).toEqual(new Map([["学习", "known"], ["中文", "learning"]]));   // keyed by simplified
  expect(broadcasts).toContainEqual({ type: "statusesChanged", lang: "zh", changes: { 学习: "known", 中文: "learning" } });
  expect(h.calls.map((c) => c.cmd)).toEqual(["configure", "putManual", "sync", "getManual", "wordStatuses"]);
  expect(h.calls[0].args).toEqual({ noteTypes: [], knownInterval: 21 });
});

test("manual statuses go to Anki, and newer ones come back", async () => {
  await store.set("zh", { 猫: "tracked" });
  const h = fakeHelper({ sync: READY, wordStatuses: {} });
  await h.link.request("putManual", { records: { "zh\u0001狗": ["ignored", Date.now() + 1000] } });
  await make(h).sync();
  expect(h.calls.find((c) => c.cmd === "putManual" && "zh\u0001猫" in (c.args.records as object))).toBeTruthy();
  expect((await store.get("zh", ["狗"])).get("狗")).toBe("ignored");
  expect(broadcasts).toContainEqual({ type: "statusesChanged", lang: "zh", changes: { 狗: "ignored" } });
});

test("logged out and offline still apply what the local collection knows", async () => {
  const h = fakeHelper({ sync: { status: "offline", message: "AnkiWeb is unreachable", fullSync: null, lastSync: null }, wordStatuses: { zh: { 中文: "known" } } });
  const s = await make(h).sync();
  expect(s).toMatchObject({ state: "offline", message: "AnkiWeb is unreachable" });
  expect((await store.get("zh", ["中文"])).get("中文")).toBe("known");
});

test("a full sync choice is reported and resolved", async () => {
  const h = fakeHelper({ sync: { status: "fullSyncRequired", message: "choose", fullSync: "both", lastSync: null }, wordStatuses: {},
    resolveFullSync: READY });
  const a = make(h);
  expect(await a.sync()).toMatchObject({ state: "fullSyncRequired", fullSync: "both" });
  expect((await a.resolve("download")).state).toBe("ready");
  expect(h.calls.find((c) => c.cmd === "resolveFullSync")!.args).toEqual({ direction: "download" });
});

test("saving a card: word becomes learning; queued while the helper is missing, sent after reconnect", async () => {
  const h = fakeHelper({ sync: READY, wordStatuses: {}, addNote: { noteId: 1, duplicate: false } });
  h.uninstall();
  const a = make(h);
  const r = await a.saveCard({ lang: "zh", word: "学习", sentence: "我学习中文。", url: "https://example.com/" });
  expect(r).toEqual({ queued: true });
  expect((await store.get("zh", ["学习"])).get("学习")).toBe("learning");
  expect((await a.status()).queued).toBe(1);
  h.install();
  await a.sync();
  const add = h.calls.find((c) => c.cmd === "addNote")!;
  expect(add.args).toMatchObject({ deck: "glean", fields: { Word: "学习", Reading: "xuéxí", Meaning: "to learn; to study", Sentence: "我学习中文。", Source: "https://example.com/" } });
  expect((await a.status()).queued).toBe(0);
  expect(h.calls.map((c) => c.cmd).indexOf("addNote")).toBeLessThan(h.calls.map((c) => c.cmd).indexOf("sync"));
});

test("a card the helper rejects stays queued", async () => {
  const h = fakeHelper({ sync: READY, wordStatuses: {}, addNote: () => { throw new Error("disk full"); } });
  const a = make(h);
  await a.saveCard({ lang: "zh", word: "学习", sentence: "", url: "" });
  expect((await a.status()).queued).toBe(1);
});

test("anki words join the segmenter", async () => {
  const words = (s: string) => pack.segment(s).filter((t) => t.key).map((t) => s.slice(t.start, t.end));
  await pack.load();
  expect(words("一路平安")).not.toEqual(["一路平安"]);
  const h = fakeHelper({ sync: READY, wordStatuses: { zh: { 一路平安: "learning" } } });
  await make(h).sync();
  expect(words("一路平安")).toEqual(["一路平安"]);
  expect(words("我一路平安")).toEqual(["我", "一路平安"]);
});
