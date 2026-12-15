// Subtitle lines, whatever the site or file they came from.

export interface Line { start: number; end: number; text: string }

/** The line showing at time t (seconds), or -1. */
export function lineAt(lines: Line[], t: number): number {
  let lo = 0, hi = lines.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].start <= t) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found >= 0 && t < lines[found].end ? found : -1;
}
