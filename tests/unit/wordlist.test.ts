import { expect, test } from "vitest";
import { parseWordList } from "../../src/core/wordlist";

test("one word per line, HTML stripped, duplicates and blanks dropped", () => {
  expect(parseWordList("学习\n<b>中文</b>\n\n学习\r\n")).toEqual(["学习", "中文"]);
});

test("picks a column from tab-separated lines", () => {
  expect(parseWordList("1\t学习\txuéxí\n2\t中文\tzhōngwén", 1)).toEqual(["学习", "中文"]);
});

test("comma-separated with quotes", () => {
  expect(parseWordList('"学习",study\n中文,Chinese', 0)).toEqual(["学习", "中文"]);
});

test("lines without the column are skipped", () => {
  expect(parseWordList("a\tb\nc", 1)).toEqual(["b"]);
});
