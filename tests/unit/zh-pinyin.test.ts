import { expect, test } from "vitest";
import { numberedToMarked, readingSegments } from "../../src/packs/zh/pinyin";

test("tone marks go on the right vowel", () => {
  expect(numberedToMarked("zhong1")).toEqual({ reading: "zhōng", tone: 1 });
  expect(numberedToMarked("gou3")).toEqual({ reading: "gǒu", tone: 3 });
  expect(numberedToMarked("liu2")).toEqual({ reading: "liú", tone: 2 });
  expect(numberedToMarked("gui4")).toEqual({ reading: "guì", tone: 4 });
  expect(numberedToMarked("xue2")).toEqual({ reading: "xué", tone: 2 });
});

test("ü, capitals and neutral tone", () => {
  expect(numberedToMarked("lu:4")).toEqual({ reading: "lǜ", tone: 4 });
  expect(numberedToMarked("Lu:e4")).toEqual({ reading: "Lüè", tone: 4 });
  expect(numberedToMarked("nv3")).toEqual({ reading: "nǚ", tone: 3 });
  expect(numberedToMarked("An1")).toEqual({ reading: "Ān", tone: 1 });
  expect(numberedToMarked("de5")).toEqual({ reading: "de", tone: 5 });
  expect(numberedToMarked("r5")).toEqual({ reading: "r", tone: 5 });
});

test("syllables without a tone number are kept as they are", () => {
  expect(numberedToMarked("A")).toEqual({ reading: "A", tone: 0 });
  expect(numberedToMarked("·")).toEqual({ reading: "·", tone: 0 });
});

test("one segment per character when the counts match", () => {
  expect(readingSegments("发展", "fa1 zhan3")).toEqual([
    { text: "发", reading: "fā", cls: 1 },
    { text: "展", reading: "zhǎn", cls: 3 },
  ]);
});

test("one segment for the whole word when the counts differ", () => {
  expect(readingSegments("AA制", "A A zhi4 x")).toEqual([{ text: "AA制", reading: "A A zhì x", cls: 0 }]);
});
