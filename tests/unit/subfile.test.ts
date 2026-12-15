import { expect, test } from "vitest";
import { parseSubtitles } from "../../src/video/subfile";

test("SRT: BOM, Windows line ends, tags, two-line cues, cues out of order", () => {
  const srt = "﻿1\r\n00:00:00,500 --> 00:00:03,000\r\n<i>我想你们</i>在家里\r\n学习中文。\r\n\r\n"
    + "3\r\n00:01:02,250 --> 00:01:04,000\r\n{\\an8}再见\r\n\r\n"
    + "2\r\n00:00:03,000 --> 00:00:06,000\r\n<font color=\"#fff\">今天天气很好。</font>\r\n";
  expect(parseSubtitles(srt)).toEqual([
    { start: 0.5, end: 3, text: "我想你们在家里 学习中文。" },
    { start: 3, end: 6, text: "今天天气很好。" },
    { start: 62.25, end: 64, text: "再见" },
  ]);
});

test("WebVTT: header, cue ids and settings, short times, notes, entities", () => {
  const vtt = "WEBVTT - test\n\nNOTE a comment\nover two lines\n\nintro\n00:00.500 --> 00:03.000 align:start position:10%\n"
    + "<v Anna>你好 &amp; 再见</v>\n\n01:00:00.000 --> 01:00:01.000\n<c.yellow>好</c>\n";
  expect(parseSubtitles(vtt)).toEqual([
    { start: 0.5, end: 3, text: "你好 & 再见" },
    { start: 3600, end: 3601, text: "好" },
  ]);
});

test("ASS/SSA: dialogue lines with commas in the text, override tags, \\N breaks; other events left out", () => {
  const ass = "[Script Info]\nTitle: t\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    + "Comment: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,not shown\n"
    + "Dialogue: 0,0:00:03.00,0:00:06.00,Default,,0,0,0,,{\\i1}今天{\\i0}天气，很好\\N真的\n"
    + "Dialogue: 0,0:00:00.50,0:00:03.00,Default,,0,0,0,,我想你们在家里学习中文。\n";
  expect(parseSubtitles(ass)).toEqual([
    { start: 0.5, end: 3, text: "我想你们在家里学习中文。" },
    { start: 3, end: 6, text: "今天天气，很好 真的" },
  ]);
});

test("not subtitles: nothing", () => {
  expect(parseSubtitles("hello world")).toEqual([]);
  expect(parseSubtitles("")).toEqual([]);
});

test("SRT: a 'blank' line holding spaces still separates cues", () => {
  const srt = "1\n00:00:01,000 --> 00:00:02,000\n一\n   \n2\n00:00:02,000 --> 00:00:03,000\n二\n";
  expect(parseSubtitles(srt)).toEqual([{ start: 1, end: 2, text: "一" }, { start: 2, end: 3, text: "二" }]);
});

test("ASS: placed signs and drawings are left out, only dialogue stays", () => {
  const ass = "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    + "Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,我想你们在家里学习中文。\n"
    + "Dialogue: 0,0:00:01.00,0:00:05.00,Sign,,0,0,0,,{\\pos(320,50)\\fs40}东京站\n"
    + "Dialogue: 0,0:00:01.00,0:00:05.00,Sign,,0,0,0,,{\\move(1,2,3,4)}出口\n"
    + "Dialogue: 0,0:00:01.00,0:00:05.00,Sign,,0,0,0,,{\\p1}m 0 0 l 100 0 100 100{\\p0}\n";
  expect(parseSubtitles(ass)).toEqual([{ start: 1, end: 3, text: "我想你们在家里学习中文。" }]);
});
