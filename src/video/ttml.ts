// TTML / DFXP subtitles (Netflix's text tracks), to lines. Read with patterns rather than a DOM
// parser: it runs in content scripts and tests alike, and only <p> timing and text are needed.
import type { Line } from "./lines";

const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** "123t" (ticks), "1.5s", "500ms", "00:00:01.500" (or with frames ":12" — taken as seconds' fraction 0) → seconds. */
function time(v: string | undefined, tickRate: number): number {
  if (!v) return NaN;
  let m = /^([\d.]+)(t|s|ms|m|h)$/.exec(v.trim());
  if (m) {
    const n = Number(m[1]);
    return m[2] === "t" ? n / tickRate : m[2] === "ms" ? n / 1000 : m[2] === "m" ? n * 60 : m[2] === "h" ? n * 3600 : n;
  }
  m = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)(?::\d+)?$/.exec(v.trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : NaN;
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

export function parseTtml(xml: string): Line[] {
  const root = /<tt\b[^>]*>/.exec(xml)?.[0];
  if (!root) return [];
  const tickRate = Number(attr(root, "ttp:tickRate")) || 1;
  const lines: Line[] = [];
  for (const m of xml.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
    const start = time(attr(m[1], "begin"), tickRate), end = time(attr(m[1], "end"), tickRate);
    const text = decode(m[2].replace(/<br\s*\/?>/g, "\n").replace(/<[^>]*>/g, "")).replace(/\s*\n\s*/g, " ").replace(/[ \t]+/g, " ").trim();
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && text) lines.push({ start, end, text });
  }
  return lines.sort((a, b) => a.start - b.start);
}
