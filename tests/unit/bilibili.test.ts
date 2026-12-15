import { expect, test } from "vitest";
import { parseBcc, pickBili } from "../../src/sites/bilibili/tracks";

test("Bilibili subtitle files (BCC JSON) become clean lines", () => {
  const lines = parseBcc(JSON.stringify({ font_size: 0.4, body: [
    { from: 0.5, to: 2.25, location: 2, content: "大家好\n欢迎回来" },
    { from: 2.25, to: 4, content: "  " },
    { from: 4, to: 6.5, content: "今天我们学习中文" },
  ] }));
  expect(lines).toEqual([
    { start: 0.5, end: 2.25, text: "大家好 欢迎回来" },
    { start: 4, end: 6.5, text: "今天我们学习中文" },
  ]);
  expect(parseBcc("not json")).toEqual([]);
  expect(parseBcc(JSON.stringify({ body: "nope" }))).toEqual([]);
});

const t = (lan: string) => ({ lan, lan_doc: lan, subtitle_url: `//sub/${lan}.json` });

test("picks a Chinese track made by people before Bilibili's AI one, and a translation track", () => {
  expect(pickBili([t("ai-zh"), t("zh-CN"), t("en-US")], "en")).toMatchObject({
    track: { lan: "zh-CN" }, lang: "zh", trackLang: "zh-CN", translation: { lan: "en-US" } });
  expect(pickBili([t("ai-zh"), t("ai-en")], "en")).toMatchObject({ track: { lan: "ai-zh" }, trackLang: "zh", translation: { lan: "ai-en" } });
  expect(pickBili([t("zh-Hans")], "en")).toMatchObject({ track: { lan: "zh-Hans" }, translation: null });
  expect(pickBili([t("en-US")], "en")).toBeNull();
  expect(pickBili([], "en")).toBeNull();
  expect(pickBili([t("zh-CN"), t("en-US")], "")).toMatchObject({ translation: null });
});
