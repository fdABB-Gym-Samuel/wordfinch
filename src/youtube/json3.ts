// YouTube's "json3" subtitle format.

export interface Line { start: number; end: number; text: string }

interface Event { tStartMs?: number; dDurationMs?: number; segs?: { utf8?: string }[] }

/** Subtitle lines (seconds) from a json3 document (object or text). Anything malformed is skipped. */
export function parseJson3(doc: unknown): Line[] {
  let data = doc;
  if (typeof data === "string") {
    try { data = JSON.parse(data); } catch { return []; }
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
