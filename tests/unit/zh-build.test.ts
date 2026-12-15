import { expect, test } from "vitest";
import { buildZhTsv } from "../../src/packs/zh/build";
import { ZhDictionary } from "../../src/packs/zh/dictionary";

const CEDICT = "# CC-CEDICT\n#! date=2026-12-14\n學習 学习 [xue2 xi2] /to learn/to study/\n中文 中文 [Zhong1 wen2] /Chinese language/\nbad line\n";
const JIEBA = "学习 5000 v\n中文 3000 nz\n其他 10 r\n";

test("CC-CEDICT and jieba's counts become the dictionary file the Chinese pack reads", () => {
  const { tsv, entries } = buildZhTsv(CEDICT, JIEBA);
  expect(entries).toBe(2);
  expect(tsv.split("\n")[0]).toBe("#total\t8010");
  const d = ZhDictionary.fromTsv(tsv);
  expect(d.has("学习")).toBe(true);
  expect(d.has("學習")).toBe(true);
  expect(d.entries("中文")[0].senses).toEqual(["Chinese language"]);
});

test("not CC-CEDICT: an error, not an empty dictionary", () => {
  expect(() => buildZhTsv("<html>Not found</html>", JIEBA)).toThrow(/CC-CEDICT/);
  expect(() => buildZhTsv(CEDICT, "<html>")).toThrow(/jieba/);
});
