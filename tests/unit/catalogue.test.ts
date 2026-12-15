import "fake-indexeddb/auto";
import { gzipSync } from "node:zlib";
import { expect, test } from "vitest";
import { CATALOGUE, listWords, type DictionaryItem, type ListItem } from "../../src/catalogue/catalogue";
import { DictionaryStore } from "../../src/catalogue/store";
import { installDictionary } from "../../src/catalogue/install";

test("the catalogue: one Chinese dictionary from its original sources; HSK lists by level", () => {
  const dicts = CATALOGUE.filter((i) => i.kind === "dictionary");
  expect(dicts.map((d) => d.id)).toEqual(["zh-cedict"]);
  expect(dicts[0].sources.map((s) => s.url)).toEqual([
    "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz",
    "https://raw.githubusercontent.com/fxsjy/jieba/master/jieba/dict.txt",
  ]);
  const lists = CATALOGUE.filter((i) => i.kind === "list");
  expect(lists.filter((l) => l.group.startsWith("HSK 2.0")).length).toBe(6);
  expect(lists.filter((l) => l.group.startsWith("HSK 3.0")).length).toBe(7);
  expect(lists.find((l) => l.id === "hsk2-1")!.url).toBe(
    "https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/wordlists/exclusive/old/1.json");
  expect(new Set(CATALOGUE.map((i) => i.id)).size).toBe(CATALOGUE.length);
});

test("an HSK list file gives its words; something else is an error", () => {
  const item = CATALOGUE.find((i) => i.id === "hsk2-1") as ListItem;
  expect(listWords(item, JSON.stringify([{ simplified: "爱", forms: [] }, { simplified: "八" }, { nope: 1 }]))).toEqual(["爱", "八"]);
  expect(() => listWords(item, "<html>")).toThrow(/list/);
});

test("installed dictionaries are kept (compressed) and can be removed", async () => {
  const store = new DictionaryStore("t1");
  expect(await store.installed()).toEqual({});
  await store.save({ id: "zh-cedict", lang: "zh", entries: 2 }, "#total\t1\nrow\n");
  expect(await store.installed()).toMatchObject({ zh: { id: "zh-cedict", entries: 2 } });
  expect(await store.text("zh")).toBe("#total\t1\nrow\n");
  await store.remove("zh");
  expect(await store.text("zh")).toBeNull();
});

test("installing: downloads every source (with progress), builds the pack's file, keeps it", async () => {
  const cedict = "學習 学习 [xue2 xi2] /to learn/\n";
  const files: Record<string, Uint8Array> = {
    "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz": gzipSync(cedict),
    "https://raw.githubusercontent.com/fxsjy/jieba/master/jieba/dict.txt": new TextEncoder().encode("学习 50 v\n"),
  };
  const fetch = (async (url: string) => (files[url] ? new Response(files[url] as BodyInit) : new Response("no", { status: 404 }))) as typeof globalThis.fetch;
  const store = new DictionaryStore("t2");
  const progress: number[] = [];
  const item = CATALOGUE.find((i) => i.id === "zh-cedict") as DictionaryItem;
  const r = await installDictionary(item, store, { fetch, progress: (done) => progress.push(done) });
  expect(r.entries).toBe(1);
  expect(await store.text("zh")).toContain("学习");
  expect(progress.at(-1)).toBe(1);
  // a source that's gone: a clear error, and nothing half-installed
  delete files["https://raw.githubusercontent.com/fxsjy/jieba/master/jieba/dict.txt"];
  const fresh = new DictionaryStore("t3");
  await expect(installDictionary(item, fresh, { fetch })).rejects.toThrow(/404/);
  expect(await fresh.installed()).toEqual({});
});
