// Crunchyroll's subtitle tracks, from the play data its player loads
// ({ subtitles: { <locale>: { url, format, language } }, captions: { … } }).
import { LANGUAGES } from "../../packs/detect";
import { belongs } from "../youtube/site";

export interface CrunchyrollTrack { language: string; url: string; kind: "subtitles" | "captions" }

export function crunchyrollTracks(play: unknown): CrunchyrollTrack[] {
  const out: CrunchyrollTrack[] = [];
  for (const kind of ["subtitles", "captions"] as const) {
    const map = (play as Record<string, unknown> | null)?.[kind];
    if (!map || typeof map !== "object" || Array.isArray(map)) continue;
    for (const [locale, t] of Object.entries(map as Record<string, { url?: unknown; language?: unknown }>)) {
      const url = typeof t?.url === "string" ? t.url : "";
      if (!url || locale === "none") continue;
      out.push({ language: typeof t.language === "string" && t.language ? t.language : locale, url, kind });
    }
  }
  return out;
}

/** A track in one of Wordfinch's languages, and one in the translation language (subtitles before captions). */
export function pickCrunchyroll(tracks: CrunchyrollTrack[], translation: string, languages: string[] = LANGUAGES.map((l) => l.id)):
    { track: CrunchyrollTrack; lang: string; translation: CrunchyrollTrack | null } | null {
  const best = (list: CrunchyrollTrack[]) => list.find((t) => t.kind === "subtitles") ?? list[0];
  for (const id of languages) {
    const track = best(tracks.filter((t) => belongs(t.language, id)));
    if (!track) continue;
    const other = translation && !belongs(track.language, translation) ? best(tracks.filter((t) => belongs(t.language, translation))) : undefined;
    return { track, lang: id, translation: other ?? null };
  }
  return null;
}
