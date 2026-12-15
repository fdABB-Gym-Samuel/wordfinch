import { expect, test } from "vitest";
import { parseTtml } from "../../src/video/ttml";

test("Netflix TTML: tick times, <br/>, nested spans, entities, empty cues skipped", () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ttp:tickRate="10000000">
<body><div>
<p begin="5000000t" end="30000000t" region="r0" xml:id="subtitle0"><span style="s1">我想<span style="s2">你们</span></span>在家里<br/>学习中文。</p>
<p begin="30000000t" end="60000000t" xml:id="subtitle1">今天天气很好 &amp; 晴朗。</p>
<p begin="60000000t" end="70000000t" xml:id="subtitle2"><span>  </span></p>
</div></body></tt>`;
  expect(parseTtml(xml)).toEqual([
    { start: 0.5, end: 3, text: "我想你们在家里 学习中文。" },
    { start: 3, end: 6, text: "今天天气很好 & 晴朗。" },
  ]);
});

test("clock and offset times; the default tick rate", () => {
  const xml = `<tt xmlns="http://www.w3.org/ns/ttml"><body><div>
<p begin="00:00:01.500" end="00:00:02.250">一</p>
<p begin="3s" end="4.5s">二</p>
<p begin="50t" end="60t">三</p>
</div></body></tt>`;
  expect(parseTtml(xml)).toEqual([
    { start: 1.5, end: 2.25, text: "一" },
    { start: 3, end: 4.5, text: "二" },
    { start: 50, end: 60, text: "三" },   // no tickRate: 1 tick a second
  ]);
});

test("not TTML: nothing", () => {
  expect(parseTtml("{}")).toEqual([]);
});
