import { expect, test } from "vitest";
import { crunchyrollTracks, pickCrunchyroll } from "../../src/sites/crunchyroll/tracks";

const play = {
  url: "https://x/manifest.mpd", audioLocale: "ja-JP",
  subtitles: {
    "en-US": { format: "ass", language: "en-US", url: "https://v.vrv.co/en.ass" },
    "zh-CN": { format: "ass", language: "zh-CN", url: "https://v.vrv.co/zh.ass" },
    none: { format: "ass", language: "none", url: "" },
  },
  captions: { "en-US": { format: "vtt", language: "en-US", url: "https://v.vrv.co/en-cc.vtt" } },
};

test("tracks from Crunchyroll's play data (subtitles before captions; none without a file)", () => {
  expect(crunchyrollTracks(play)).toEqual([
    { language: "en-US", url: "https://v.vrv.co/en.ass", kind: "subtitles" },
    { language: "zh-CN", url: "https://v.vrv.co/zh.ass", kind: "subtitles" },
    { language: "en-US", url: "https://v.vrv.co/en-cc.vtt", kind: "captions" },
  ]);
  expect(crunchyrollTracks(null)).toEqual([]);
  expect(crunchyrollTracks({ subtitles: "nope" })).toEqual([]);
});

test("picks a track in a language Wordfinch reads, and one in the translation language", () => {
  expect(pickCrunchyroll(crunchyrollTracks(play), "en")).toMatchObject({ lang: "zh", track: { language: "zh-CN" }, translation: { url: "https://v.vrv.co/en.ass" } });
  expect(pickCrunchyroll(crunchyrollTracks({ subtitles: { "en-US": play.subtitles["en-US"] } }), "en")).toBeNull();
});
