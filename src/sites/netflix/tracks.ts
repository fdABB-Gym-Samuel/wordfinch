// Netflix's text tracks (from its playback manifest) and which to use.
import { LANGUAGES } from "../../packs/detect";
import { belongs } from "../youtube/site";

export interface NetflixTrack { language: string; kind: string; url: string; format: "webvtt" | "ttml" }

/** Downloadable formats, best first: WebVTT (asked for by the page script), then TTML/DFXP. */
const FORMATS: [string, NetflixTrack["format"]][] = [
  ["webvtt-lssdh-ios8", "webvtt"], ["imsc1.1", "ttml"], ["dfxp-ls-sdh", "ttml"], ["simplesdh", "ttml"],
];

/** The usable tracks of a manifest's timedtexttracks (no "off" track, no forced-narrative-only tracks). */
export function netflixTracks(raw: unknown): NetflixTrack[] {
  if (!Array.isArray(raw)) return [];
  const out: NetflixTrack[] = [];
  for (const t of raw as Record<string, unknown>[]) {
    if (!t || t.isNoneTrack || t.isForcedNarrative || typeof t.language !== "string") continue;
    const dl = (t.ttDownloadables ?? {}) as Record<string, { urls?: { url?: unknown }[]; downloadUrls?: Record<string, unknown> }>;
    for (const [profile, format] of FORMATS) {
      const d = dl[profile];
      const url = d?.urls?.find((u) => typeof u?.url === "string")?.url ?? Object.values(d?.downloadUrls ?? {}).find((u) => typeof u === "string");
      if (typeof url === "string") {
        out.push({ language: t.language, kind: String(t.rawTrackType ?? "subtitles"), url, format });
        break;
      }
    }
  }
  return out;
}

/** A track in one of Wordfinch's languages (subtitles before closed captions), and one in the translation language. */
export function pickNetflix(tracks: NetflixTrack[], translation: string, languages: string[] = LANGUAGES.map((l) => l.id)):
    { track: NetflixTrack; lang: string; translation: NetflixTrack | null } | null {
  const best = (list: NetflixTrack[]) => list.find((t) => t.kind === "subtitles") ?? list[0];
  for (const id of languages) {
    const track = best(tracks.filter((t) => belongs(t.language, id)));
    if (!track) continue;
    const other = translation && !belongs(track.language, translation) ? best(tracks.filter((t) => belongs(t.language, translation))) : undefined;
    return { track, lang: id, translation: other ?? null };
  }
  return null;
}
