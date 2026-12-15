// Bilibili's subtitle tracks (from its player API) and subtitle files (BCC JSON).
import { LANGUAGES } from "../../packs/detect";
import type { Line } from "../../video/lines";
import { belongs } from "../youtube/site";

export interface BiliTrack { lan: string; lan_doc: string; subtitle_url: string }

/** The track's language: Bilibili's AI tracks are "ai-zh", "ai-en", …; people's are "zh-CN", "en-US", … */
const langOf = (t: BiliTrack) => t.lan.replace(/^ai-/, "");
const isAi = (t: BiliTrack) => t.lan.startsWith("ai-");

/** A track in one of Wordfinch's languages (people's before AI), and one in the translation language. */
export function pickBili(tracks: BiliTrack[], translation: string, languages: string[] = LANGUAGES.map((l) => l.id)):
    { track: BiliTrack; lang: string; trackLang: string; translation: BiliTrack | null } | null {
  for (const id of languages) {
    const mine = tracks.filter((t) => belongs(langOf(t), id));
    const track = mine.find((t) => !isAi(t)) ?? mine[0];
    if (!track) continue;
    const other = translation && !belongs(langOf(track), translation)
      ? tracks.filter((t) => belongs(langOf(t), translation)) : [];
    return { track, lang: id, trackLang: langOf(track), translation: other.find((t) => !isAi(t)) ?? other[0] ?? null };
  }
  return null;
}

/** BCC JSON: { body: [{ from, to, content }] } (seconds). */
export function parseBcc(json: string): Line[] {
  let doc: unknown;
  try { doc = JSON.parse(json); } catch { return []; }
  const body = (doc as { body?: unknown })?.body;
  if (!Array.isArray(body)) return [];
  const lines: Line[] = [];
  for (const c of body as { from?: unknown; to?: unknown; content?: unknown }[]) {
    const start = Number(c?.from), end = Number(c?.to);
    const text = typeof c?.content === "string" ? c.content.replace(/\s*\n\s*/g, " ").trim() : "";
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && text) lines.push({ start, end, text });
  }
  return lines.sort((a, b) => a.start - b.start);
}
