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
