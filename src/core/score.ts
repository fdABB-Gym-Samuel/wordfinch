import type { Status } from "./types";

export interface Score { total: number; understood: number; unknownUnique: number; percent: number | null }

/** Comprehension: the share of word tokens that are known or ignored. */
export function computeScore(tokens: { key: string | null; status: Status }[]): Score {
  let total = 0, understood = 0;
  const unknown = new Set<string>();
  for (const t of tokens) {
    if (t.key === null) continue;
    total++;
    if (t.status === "known" || t.status === "ignored") understood++;
    else if (t.status === "unknown") unknown.add(t.key);
  }
  return { total, understood, unknownUnique: unknown.size, percent: total ? Math.round((100 * understood) / total) : null };
}
