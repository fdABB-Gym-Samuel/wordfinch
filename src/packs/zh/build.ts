// The Chinese pack's dictionary file, from CC-CEDICT and jieba's word counts: one row per CC-CEDICT
// entry with the jieba count of its simplified form (0 when jieba doesn't have it), after a
// "#total\t<n>" line. Built in the browser after download (and by scripts/build-zh-data.ts for tests).
import { encodeRow, parseCedictLine } from "./cedict.ts";   // with .ts: also run by Node (scripts/build-zh-data.ts)

export function buildZhTsv(cedict: string, jieba: string): { tsv: string; entries: number } {
  const freq = new Map<string, number>();
  let total = 0;
  for (const line of jieba.split("\n")) {
    const [word, n] = line.split(" ");
    const count = Number(n);
    if (!word || !Number.isFinite(count) || count <= 0) continue;
    freq.set(word, count);
    total += count;
  }
  if (!freq.size) throw new Error("the word counts don't look like jieba's dict.txt");
  const rows = [`#total\t${total}`];
  for (const line of cedict.split("\n")) {
    const e = parseCedictLine(line.trimEnd());
    if (e) rows.push(encodeRow(e, freq.get(e.simp) ?? 0));
  }
  if (rows.length === 1) throw new Error("the dictionary file doesn't look like CC-CEDICT");
  return { tsv: rows.join("\n") + "\n", entries: rows.length - 1 };
}
