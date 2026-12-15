import { expect, test } from "vitest";
import { subtitleUrl } from "../../src/sites/youtube/bridge";

test("variants of the player's subtitle URL keep its token and ask for json3", () => {
  const played = "https://www.youtube.com/api/timedtext?v=abc&lang=zh-Hans&fmt=srv3&pot=TOKEN&c=WEB&cver=2.1";
  const tl = new URL(subtitleUrl(played, null, { tlang: "en" }));
  expect(Object.fromEntries(tl.searchParams)).toEqual({ v: "abc", lang: "zh-Hans", fmt: "json3", pot: "TOKEN", c: "WEB", cver: "2.1", tlang: "en" });
  const other = new URL(subtitleUrl(played, "/api/timedtext?v=abc&lang=en&kind=asr"));
  expect(Object.fromEntries(other.searchParams)).toEqual({ v: "abc", lang: "en", kind: "asr", pot: "TOKEN", c: "WEB", cver: "2.1", fmt: "json3" });
  expect(other.origin).toBe("https://www.youtube.com");
});
