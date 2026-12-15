import { expect, test } from "vitest";
import { parseJson3 } from "../../src/sites/youtube/json3";
import { lineAt } from "../../src/video/lines";

test("manual tracks: one line per event", () => {
  expect(parseJson3({ events: [
    { tStartMs: 0, dDurationMs: 2000, segs: [{ utf8: "我想你们在家里学习中文。" }] },
    { tStartMs: 2500, dDurationMs: 1500, segs: [{ utf8: "今天天气" }, { utf8: "很好。" }] },
  ] })).toEqual([
    { start: 0, end: 2, text: "我想你们在家里学习中文。" },
    { start: 2.5, end: 4, text: "今天天气很好。" },
  ]);
});

test("auto-generated tracks: word segments joined, newline events and window events skipped, overlaps cut", () => {
  expect(parseJson3({ events: [
    { tStartMs: 0, dDurationMs: 5000, id: 1, wpWinPosId: 1 },
    { tStartMs: 100, dDurationMs: 4900, wWinId: 1, segs: [{ utf8: "我想", acAsrConf: 0 }, { utf8: "你们", tOffsetMs: 400 }] },
    { tStartMs: 2000, dDurationMs: 10, wWinId: 1, aAppend: 1, segs: [{ utf8: "\n" }] },
    { tStartMs: 2010, dDurationMs: 5000, wWinId: 1, segs: [{ utf8: "学习" }, { utf8: "中文" }] },
  ] })).toEqual([
    { start: 0.1, end: 2.01, text: "我想你们" },
    { start: 2.01, end: 7.01, text: "学习中文" },
  ]);
});

test("line breaks inside a line become spaces; whitespace trimmed; junk ignored", () => {
  expect(parseJson3({ events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: " 第一行\n第二行 " }] }, { nope: 1 }, null] })).toEqual([
    { start: 0, end: 1, text: "第一行 第二行" },
  ]);
  expect(parseJson3({})).toEqual([]);
  expect(parseJson3("not json")).toEqual([]);
});

test("lineAt finds the line at a time (between lines: none)", () => {
  const lines = [{ start: 0, end: 2, text: "a" }, { start: 2.5, end: 4, text: "b" }];
  expect(lineAt(lines, 1)).toBe(0);
  expect(lineAt(lines, 2.2)).toBe(-1);
  expect(lineAt(lines, 3.99)).toBe(1);
  expect(lineAt(lines, 9)).toBe(-1);
});

test("json3 behind an anti-hijacking prefix", () => {
  expect(parseJson3(")]}'\n" + JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: "Hello" }] }] })))
    .toEqual([{ start: 0, end: 1, text: "Hello" }]);
});

test("YouTube's XML format (srv3): paragraphs with word spans, entities decoded", () => {
  const xml = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>
<p t="0" d="2000">I think <s ac="0">you</s> study &amp; learn</p>
<p t="2500" d="1500" w="1"><s>The weather&#39;s</s><s t="400"> nice.</s></p>
<p t="5000" d="10" a="1">
</p></body></timedtext>`;
  expect(parseJson3(xml)).toEqual([
    { start: 0, end: 2, text: "I think you study & learn" },
    { start: 2.5, end: 4, text: "The weather's nice." },
  ]);
});

test("the old XML transcript format (seconds)", () => {
  expect(parseJson3(`<transcript><text start="1.5" dur="2">Hi &amp;amp; bye</text><text start="4" dur="1">ok</text></transcript>`))
    .toEqual([{ start: 1.5, end: 3.5, text: "Hi & bye" }, { start: 4, end: 5, text: "ok" }]);
});
