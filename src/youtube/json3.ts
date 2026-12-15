// YouTube's subtitle formats: json3 (what wordfinch asks for), and the XML ones YouTube may answer with.

export interface Line { start: number; end: number; text: string }

interface Event { tStartMs?: number; dDurationMs?: number; segs?: { utf8?: string }[] }

const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const clean = (s: string) => s.replace(/<[^>]*>/g, "").replace(/\s*\n\s*/g, " ").trim();
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/** XML subtitles: srv3 (<p t="ms" d="ms">, word <s> spans) or the old <text start="s" dur="s"> transcript. */
function parseXml(xml: string): Line[] {
  const lines: Line[] = [];
  for (const m of xml.matchAll(/<p(\s[^>]*)>([\s\S]*?)<\/p>/g)) {
    const t = Number(attr(m[1], "t")), d = Number(attr(m[1], "d") ?? 0);
    const text = clean(decode(m[2].replace(/<[^>]*>/g, "")));
    if (Number.isFinite(t) && text) lines.push({ start: t / 1000, end: (t + d) / 1000, text });
  }
  for (const m of xml.matchAll(/<text(\s[^>]*)>([\s\S]*?)<\/text>/g)) {
    const start = Number(attr(m[1], "start")), dur = Number(attr(m[1], "dur") ?? 0);
    const text = clean(decode(decode(m[2])));   // this old format escapes twice
    if (Number.isFinite(start) && text) lines.push({ start, end: start + dur, text });
  }
  return lines;
}

/** Subtitle lines (seconds) from a json3 document (object or text) or YouTube's XML formats. Anything malformed is skipped. */
export function parseJson3(doc: unknown): Line[] {
  let data = doc;
  if (typeof data === "string") {
    const text = data.replace(/^\)\]\}'\s*/, "").trim();   // some YouTube JSON starts with )]}' against hijacking
    if (text.startsWith("<")) return finish(parseXml(text));
    try { data = JSON.parse(text); } catch { return []; }
  }
  const events = (data as { events?: unknown })?.events;
  if (!Array.isArray(events)) return [];
  const lines: Line[] = [];
  for (const e of events as (Event | null)[]) {
    if (!e || !Array.isArray(e.segs) || typeof e.tStartMs !== "number") continue;
    const text = e.segs.map((s) => (typeof s?.utf8 === "string" ? s.utf8 : "")).join("").replace(/\s*\n\s*/g, " ").trim();
    if (!text) continue;
    const start = e.tStartMs / 1000;
    lines.push({ start, end: start + (e.dDurationMs ?? 0) / 1000, text });
  }
  return finish(lines);
}

function finish(lines: Line[]): Line[] {
  lines.sort((a, b) => a.start - b.start);
  // auto-generated tracks overlap (rolling windows): a line ends when the next begins
  for (let i = 0; i + 1 < lines.length; i++) {
    if (lines[i + 1].start > lines[i].start) lines[i].end = Math.min(lines[i].end, lines[i + 1].start);
  }
  return lines;
}

/** Index of the line showing at time t (seconds), or -1. */
export function lineAt(lines: Line[], t: number): number {
  let lo = 0, hi = lines.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].start <= t) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found >= 0 && t < lines[found].end ? found : -1;
}
