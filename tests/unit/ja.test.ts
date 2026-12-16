import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { beforeAll, describe, expect, test } from "vitest";
import { deinflect } from "../../src/packs/ja/deinflect";
import { JaDictionary } from "../../src/packs/ja/dictionary";
import { createJaPack } from "../../src/packs/ja";
import { JmdictBuilder } from "../../src/packs/ja/jmdict";
import { furigana, toHiragana } from "../../src/packs/ja/kana";
import type { LanguagePack } from "../../src/core/types";

const XML = gunzipSync(readFileSync(new URL("../fixtures/pages/catalogue/www.edrdg.org/pub/Nihongo/JMdict_e.gz", import.meta.url))).toString("utf8");

function build(chunk = 997) {
  const b = new JmdictBuilder();
  for (let i = 0; i < XML.length; i += chunk) b.push(XML.slice(i, i + chunk));   // streamed in odd pieces
  return b.finish();
}

describe("deinflect: the dictionary forms an inflected word may come from", () => {
  const bases = (w: string) => deinflect(w).map((c) => c.word);
  test.each([
    ["食べました", "食べる"], ["食べない", "食べる"], ["食べなかった", "食べる"], ["食べられる", "食べる"], ["食べさせる", "食べる"],
    ["読んで", "読む"], ["読んでいます", "読む"], ["読みたい", "読む"], ["読まない", "読む"], ["読もう", "読む"], ["読めば", "読む"],
    ["行った", "行く"], ["書いて", "書く"], ["書かれた", "書く"], ["泳げる", "泳ぐ"], ["泳いだ", "泳ぐ"], ["話した", "話す"],
    ["待って", "待つ"], ["死んだ", "死ぬ"], ["遊ばない", "遊ぶ"], ["買った", "買う"], ["帰ります", "帰る"],
    ["来なかった", "来る"], ["来ます", "来る"], ["しました", "する"], ["勉強しています", "勉強する"],
    ["高くない", "高い"], ["高かった", "高い"], ["新しくて", "新しい"], ["食べちゃった", "食べる"],
  ])("%s ← %s", (form, base) => { expect(bases(form)).toContain(base); });

  test("says how: polite past", () => {
    const c = deinflect("食べました").find((x) => x.word === "食べる")!;
    expect(c.reasons).toEqual(["past", "polite"]);   // outermost first; the popup says "polite past"
  });
});

describe("kana and furigana", () => {
  test("katakana to hiragana", () => { expect(toHiragana("カタカナとひらがな")).toBe("かたかなとひらがな"); });
  test("kanji runs get their part of the reading; kana gets none", () => {
    expect(furigana("食べる", "たべる")).toEqual([{ text: "食", reading: "た", cls: 0 }, { text: "べる", reading: "", cls: 0 }]);
    expect(furigana("日本語", "にほんご")).toEqual([{ text: "日本語", reading: "にほんご", cls: 0 }]);
    expect(furigana("お茶", "おちゃ")).toEqual([{ text: "お", reading: "", cls: 0 }, { text: "茶", reading: "ちゃ", cls: 0 }]);
    expect(furigana("ひらがな", "ひらがな")).toBeNull();   // nothing to read
  });
});

describe("JMdict → the pack's file", () => {
  test("streamed in pieces, every entry kept", () => {
    const { entries } = build();
    expect(entries).toBe(78);
    expect(build(50_000).tsv).toBe(build(997).tsv);
  });
});

describe("the Japanese pack", () => {
  let pack: LanguagePack;
  beforeAll(async () => {
    pack = createJaPack(async () => JaDictionary.fromTsv(build().tsv));
    await pack.load();
  });
  const words = (text: string) => pack.segment(text).map((t) => [text.slice(t.start, t.end), t.key]);

  test("a sentence: words joined across the browser's breaks, inflected ones under their dictionary form", () => {
    expect(words("私は毎日日本語を勉強しています。")).toEqual([
      ["私", "私"], ["は", "は"], ["毎日", "毎日"], ["日本語", "日本語"], ["を", "を"], ["勉強しています", "勉強"], ["。", null],
    ]);
    expect(words("寿司を食べました")).toEqual([["寿司", "寿司"], ["を", "を"], ["食べました", "食べる"]]);
  });

  test("行って is 行く (its own irregular te-form), not 行う, though 行う is more common in the news", () => {
    expect(words("学校に行ってください")).toEqual([["学校", "学校"], ["に", "に"], ["行ってください", "行く"]]);
  });

  test("tokens cover the text exactly", () => {
    const text = "東京は雨が降っていました。猫が好きです！";
    const toks = pack.segment(text);
    expect(toks.map((t) => text.slice(t.start, t.end)).join("")).toBe(text);
    for (let i = 1; i < toks.length; i++) expect(toks[i].start).toBe(toks[i - 1].end);
  });

  test("lookup: the dictionary form, its reading and furigana, and how the word on the page was formed", () => {
    const [e] = pack.lookup("食べました");
    expect(e.headword).toBe("食べる");
    expect(e.reading).toBe("たべる");
    expect(e.segments).toEqual([{ text: "食", reading: "た", cls: 0 }, { text: "べる", reading: "", cls: 0 }]);
    expect(e.senses[0]).toMatch(/polite past/);
    expect(e.senses.join(" ")).toMatch(/eat/);
  });

  test("furigana for the form on the page, not the dictionary form", () => {
    expect(pack.readingOfSurface!("食べました", "食べる")).toEqual([{ text: "食", reading: "た", cls: 0 }, { text: "べました", reading: "", cls: 0 }]);
    expect(pack.readingOfSurface!("を", "を")).toBeNull();
  });

  test("a word written in kana that the dictionary has in kanji is found (usually-kana words keep their kana headword)", () => {
    const [e] = pack.lookup("わかる");
    expect(e.headword).toBe("わかる");
    expect(e.variants).toContain("分かる");
    expect(e.senses.join(" ")).toMatch(/understand/);
  });
});

test("word lists from JMdict's frequency ranks (nf01 = the 500 most common words)", () => {
  const d = JaDictionary.fromTsv(build().tsv);
  const top = d.wordsRanked(1, 2);
  expect(top).toContain("私");
  expect(top).toContain("学校");
  expect(top.length).toBeGreaterThan(5);
  expect(d.wordsRanked(1, 2)).not.toContain("寿司");   // not among the most common
});
