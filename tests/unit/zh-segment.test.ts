import { expect, test } from "vitest";
import { segmentZh } from "../../src/packs/zh/segment";
import { fixtureDictionary } from "./zh-fixture";

const dict = fixtureDictionary();
const toks = (s: string) => segmentZh(dict, s);
const words = (s: string) => toks(s).filter((t) => t.key !== null).map((t) => s.slice(t.start, t.end));
const keys = (s: string) => toks(s).filter((t) => t.key !== null).map((t) => t.key);

test("picks the most probable split", () => {
  expect(words("发展中国家")).toEqual(["发展中", "国家"]);
});

test("traditional text is keyed by simplified", () => {
  expect(words("我學習中文")).toEqual(["我", "學習", "中文"]);
  expect(keys("我學習中文")).toEqual(["我", "学习", "中文"]);
});

test("non-Han text becomes non-word tokens", () => {
  expect(toks("Hi，我")).toEqual([
    { start: 0, end: 3, key: null },
    { start: 3, end: 4, key: "我" },
  ]);
});

test("an unknown Han character is its own word", () => {
  expect(keys("龘")).toEqual(["龘"]);
});

test("characters outside the BMP keep correct offsets", () => {
  const s = "𠀀我";
  expect(toks(s)).toEqual([{ start: 0, end: 2, key: "𠀀" }, { start: 2, end: 3, key: "我" }]);
});

test("tokens cover the input exactly", () => {
  for (const s of ["", "我", "Hello 我學習中文！ok 发展中国家。\n家里 𠀀x", "  "]) {
    const t = toks(s);
    expect(t.map((x) => s.slice(x.start, x.end)).join("")).toBe(s);
    t.forEach((x, i) => expect(x.start).toBe(i === 0 ? 0 : t[i - 1].end));
  }
});

test("a verb doubled with 一 or 了 between (说一说, 看了看) is one word, keyed and looked up as the verb", async () => {
  const { encodeRow } = await import("../../src/packs/zh/cedict");
  const { ZhDictionary } = await import("../../src/packs/zh/dictionary");
  const { FIXTURE_ROWS } = await import("./zh-fixture");
  const row = (trad: string, simp: string, pinyin: string, freq: number) => encodeRow({ trad, simp, pinyin, senses: ["x"] }, freq);
  // 要说 ("as for") is a strong word on its own, and would take 要 + 说 apart from 一说
  const d = ZhDictionary.fromRows([...FIXTURE_ROWS, row("要", "要", "yao4", 50000), row("說", "说", "shuo1", 40000),
    row("要說", "要说", "yao4 shuo1", 30000), row("一", "一", "yi1", 90000), row("看", "看", "kan4", 40000),
    row("們", "们", "men5", 1000), row("我們", "我们", "wo3 men5", 98740)], 60_101_967);
  const seg = (s: string) => segmentZh(d, s).filter((t) => t.key !== null).map((t) => [s.slice(t.start, t.end), t.key]);
  expect(seg("我们要说一说")).toEqual([["我们", "我们"], ["要", "要"], ["说一说", "说"]]);
  expect(seg("看了看")).toEqual([["看了看", "看"]]);
  expect(seg("我說一說")).toEqual([["我", "我"], ["說一說", "说"]]);   // traditional: keyed by the simplified verb
  expect(seg("一一")).toEqual([["一", "一"], ["一", "一"]]);   // not a verb doubled
});
