import "fake-indexeddb/auto";
import { gzipSync } from "node:zlib";
import { expect, test } from "vitest";
import { CATALOGUE, listWords, type DictionaryItem, type ListItem } from "../../src/catalogue/catalogue";
import { DictionaryStore } from "../../src/catalogue/store";
import { installDictionary } from "../../src/catalogue/install";

test("the catalogue: one Chinese dictionary from its original sources; HSK lists by level", () => {
  const dicts = CATALOGUE.filter((i) => i.kind === "dictionary");
  expect(dicts.length).toBe(20);   // Chinese (CC-CEDICT) and 19 from WikDict
  expect(dicts.find((d) => d.id === "es-wikdict")!.sources.map((s) => s.url)).toEqual([
    "https://download.wikdict.com/dictionaries/tei/recommended/spa-eng.tei",
    "https://raw.githubusercontent.com/michmech/lemmatization-lists/master/lemmatization-es.txt",   // inflected forms
  ]);
  expect(dicts.find((d) => d.id === "nl-wikdict")!.sources.length).toBe(1);   // no table of forms for Dutch
  expect(new Set(dicts.map((d) => d.lang)).size).toBe(dicts.length);   // one per language
  expect(dicts.find((d) => d.id === "zh-cedict")!.sources.map((s) => s.url)).toEqual([
    "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz",
    "https://raw.githubusercontent.com/fxsjy/jieba/master/jieba/dict.txt",
  ]);
  const lists = CATALOGUE.filter((i) => i.kind === "list");
  // the most common words of 18 languages, in four ranges each (Japanese's list isn't usable)
  expect(lists.filter((l) => l.id.startsWith("sv-freq-")).map((l) => l.name)).toEqual(["Top 1000", "1001–2000", "2001–5000", "5001–10 000"]);
  expect(new Set(lists.filter((l) => l.id.includes("-freq-")).map((l) => l.lang)).size).toBe(18);
  expect(lists.filter((l) => l.group.startsWith("HSK 2.0")).length).toBe(6);
  expect(lists.filter((l) => l.group.startsWith("HSK 3.0")).length).toBe(7);
  expect(lists.find((l) => l.id === "hsk2-1")!.url).toBe(
    "https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/wordlists/exclusive/old/1.json");
  expect(new Set(CATALOGUE.map((i) => i.id)).size).toBe(CATALOGUE.length);
});

test("a frequency list gives the words of its range", () => {
  const item = CATALOGUE.find((i) => i.id === "es-freq-2") as ListItem;
  const text = Array.from({ length: 2500 }, (_, i) => `w${i + 1} ${5000 - i}`).join("\n");
  const words = listWords(item, text);
  expect(words[0]).toBe("w1001");
  expect(words.at(-1)).toBe("w2000");
  expect(words.length).toBe(1000);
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
  // a TEI dictionary, read as it downloads
  files["https://download.wikdict.com/dictionaries/tei/recommended/spa-eng.tei"] = new TextEncoder().encode(
    "<TEI><text><body><entry><form><orth>casa</orth></form><sense><cit type=\"trans\"><quote>house</quote></cit></sense></entry></body></text></TEI>");
  files["https://raw.githubusercontent.com/michmech/lemmatization-lists/master/lemmatization-es.txt"] = new TextEncoder().encode("casa\tcasas\n");
  const es = await installDictionary(CATALOGUE.find((i) => i.id === "es-wikdict") as DictionaryItem, store, { fetch });
  expect(es.entries).toBe(1);
  expect(await store.text("es")).toBe("casa\thouse\n#forms\ncasas\tcasa\n");
  expect(r.entries).toBe(1);
  expect(await store.text("zh")).toContain("学习");
  expect(progress.at(-1)).toBe(1);
  // a source that's gone: a clear error, and nothing half-installed
  delete files["https://raw.githubusercontent.com/fxsjy/jieba/master/jieba/dict.txt"];
  const fresh = new DictionaryStore("t3");
  await expect(installDictionary(item, fresh, { fetch })).rejects.toThrow(/404/);
  expect(await fresh.installed()).toEqual({});
});
