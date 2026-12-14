import { expect, test } from "vitest";
import { decodeRow, encodeRow, parseCedictLine } from "../../src/packs/zh/cedict";

test("parses an entry", () => {
  expect(parseCedictLine("發展中國家 发展中国家 [fa1 zhan3 zhong1 guo2 jia1] /developing country/")).toEqual({
    trad: "發展中國家", simp: "发展中国家", pinyin: "fa1 zhan3 zhong1 guo2 jia1", senses: ["developing country"],
  });
});

test("splits several senses", () => {
  expect(parseCedictLine("學習 学习 [xue2 xi2] /to learn/to study/")!.senses).toEqual(["to learn", "to study"]);
});

test("comments and junk are null", () => {
  expect(parseCedictLine("# comment")).toBeNull();
  expect(parseCedictLine("")).toBeNull();
  expect(parseCedictLine("nonsense")).toBeNull();
});

test("rows round-trip, including senses with / and ;", () => {
  const e = { trad: "對", simp: "对", pinyin: "dui4", senses: ["right; correct", "a/b", "CL:個|个[ge4]"] };
  expect(decodeRow(encodeRow(e, 42))).toEqual({ entry: e, freq: 42 });
});
