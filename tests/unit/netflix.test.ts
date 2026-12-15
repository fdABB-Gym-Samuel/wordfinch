import { expect, test } from "vitest";
import { netflixTracks, pickNetflix } from "../../src/sites/netflix/tracks";

const manifestTracks = [
  { language: "zh-Hans", rawTrackType: "closedcaptions", isNoneTrack: false, isForcedNarrative: false,
    ttDownloadables: { "dfxp-ls-sdh": { urls: [{ url: "https://x/cc-zh.xml" }] } } },
  { language: "zh-Hans", rawTrackType: "subtitles", isNoneTrack: false, isForcedNarrative: false,
    ttDownloadables: { "imsc1.1": { urls: [{ url: "https://x/zh.xml" }] }, "webvtt-lssdh-ios8": { downloadUrls: { 7: "https://x/zh.vtt" } } } },
  { language: "zh-Hans", rawTrackType: "subtitles", isForcedNarrative: true, ttDownloadables: { "imsc1.1": { urls: [{ url: "https://x/forced.xml" }] } } },
  { language: "en", rawTrackType: "subtitles", ttDownloadables: { "dfxp-ls-sdh": { downloadUrls: { 1: "https://x/en.xml" } } } },
  { language: "off", isNoneTrack: true, ttDownloadables: {} },
  { language: "ja", rawTrackType: "subtitles", ttDownloadables: { "nflx-cmisc": { urls: [{ url: "https://x/ja.zip" }] } } },
];

test("tracks from a manifest: WebVTT when offered, else TTML; no off, forced or unreadable tracks", () => {
  expect(netflixTracks(manifestTracks)).toEqual([
    { language: "zh-Hans", kind: "closedcaptions", url: "https://x/cc-zh.xml", format: "ttml" },
    { language: "zh-Hans", kind: "subtitles", url: "https://x/zh.vtt", format: "webvtt" },
    { language: "en", kind: "subtitles", url: "https://x/en.xml", format: "ttml" },
  ]);
  expect(netflixTracks(null)).toEqual([]);
});

test("picks subtitles before closed captions, and a translation track", () => {
  const p = pickNetflix(netflixTracks(manifestTracks), "en");
  expect(p).toMatchObject({ lang: "zh", track: { url: "https://x/zh.vtt" }, translation: { language: "en" } });
  expect(pickNetflix(netflixTracks(manifestTracks), "")?.translation).toBeNull();
  expect(pickNetflix(netflixTracks(manifestTracks.slice(3)), "en")).toBeNull();
});
