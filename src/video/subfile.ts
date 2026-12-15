// Subtitle files from disk: SRT, WebVTT and ASS/SSA, to lines.
import type { Line } from "./lines";

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const tidy = (s: string) => s.replace(/\s*\n\s*/g, " ").replace(/[ \t]+/g, " ").trim();

/** 01:02:03,450 / 01:02:03.450 / 02:03.450 (WebVTT) / 1:02:03.45 (ASS) → seconds. */
function time(s: string): number {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(s.trim());
  if (!m) return NaN;
  const frac = m[4] ? Number(m[4]) / 10 ** m[4].length : 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + frac;
}

/** SRT and WebVTT: blocks with a "start --> end" line, the text after it. */
function parseCues(text: string): Line[] {
  const lines: Line[] = [];
  for (const block of text.split(/\n[ \t]*\n/)) {
    const rows = block.split("\n");
    const at = rows.findIndex((r) => r.includes("-->"));
    if (at < 0) continue;
    const [a, rest] = rows[at].split("-->");
    const start = time(a), end = time(rest.trim().split(/\s+/)[0]);
    const body = rows.slice(at + 1).join("\n")
      .replace(/\{\\[^}]*\}/g, "")      // ASS-style overrides some SRT files carry ({\an8})
      .replace(/<[^>]*>/g, "");         // <i>, <font>, WebVTT <v Name>, <c.class>, <00:01.000>
    const t = tidy(decode(body));
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && t) lines.push({ start, end, text: t });
  }
  return lines;
}

/** ASS/SSA: "Dialogue:" events; the Format line says which field is which (Text is last). */
function parseAss(text: string): Line[] {
  const lines: Line[] = [];
  let fields = ["layer", "start", "end", "style", "name", "marginl", "marginr", "marginv", "effect", "text"];
  for (const row of text.split("\n")) {
    const f = /^Format:\s*(.*)$/i.exec(row);
    if (f && /text/i.test(f[1])) { fields = f[1].split(",").map((x) => x.trim().toLowerCase()); continue; }
    const d = /^Dialogue:\s*(.*)$/i.exec(row);
    if (!d) continue;
    const parts = d[1].split(",");
    const value = (name: string) => {
      const i = fields.indexOf(name);
      return i === fields.length - 1 ? parts.slice(i).join(",") : parts[i] ?? "";
    };
    const raw = value("text");
    // placed signs ({\pos}, {\move}) and drawings ({\p1}): not what's said, so not a subtitle line
    if (/\\(pos|move)\(|\\p[1-9]/.test(raw)) continue;
    const start = time(value("start")), end = time(value("end"));
    const t = tidy(raw.replace(/\{[^}]*\}/g, "").replace(/\\[Nn]/g, "\n").replace(/\\h/g, " "));
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && t) lines.push({ start, end, text: t });
  }
  return lines;
}

/** Any of the formats, told apart by their content. Lines sorted by time. */
export function parseSubtitles(raw: string): Line[] {
  const text = raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const lines = /^\s*\[Script Info\]/i.test(text) || /^Dialogue:/m.test(text) ? parseAss(text) : parseCues(text);
  return lines.sort((a, b) => a.start - b.start);
}
