import { decodeRow, type CedictEntry } from "./cedict";

interface Item { entry: CedictEntry; freq: number }

/** CC-CEDICT indexed by simplified and traditional headwords, with jieba frequencies. */
export class ZhDictionary {
  private bySurface = new Map<string, Item[]>();
  private freqBySimp = new Map<string, number>();
  /** Longest headword, in code points. */
  maxLen = 1;

  private constructor(readonly total: number) {}

  static fromRows(rows: string[], total: number): ZhDictionary {
    const d = new ZhDictionary(total);
    for (const row of rows) {
      if (!row || row.startsWith("#")) continue;
      const item = decodeRow(row);
      d.add(item.entry.simp, item);
      if (item.entry.trad !== item.entry.simp) d.add(item.entry.trad, item);
      d.freqBySimp.set(item.entry.simp, Math.max(item.freq, d.freqBySimp.get(item.entry.simp) ?? 0));
    }
    return d;
  }

  /** The shipped file's text: a "#total\t<n>" line, then rows. */
  static fromTsv(text: string): ZhDictionary {
    const rows = text.split("\n");
    const total = rows[0]?.startsWith("#total\t") ? Number(rows[0].split("\t")[1]) : 60_000_000;
    return ZhDictionary.fromRows(rows, total);
  }

  private add(surface: string, item: Item) {
    const list = this.bySurface.get(surface);
    if (list) list.push(item);
    else this.bySurface.set(surface, [item]);
    const len = Array.from(surface).length;
    if (len > this.maxLen) this.maxLen = len;
  }

  has(surface: string): boolean {
    return this.bySurface.has(surface);
  }

  entries(surface: string): CedictEntry[] {
    return (this.bySurface.get(surface) ?? []).map((i) => i.entry);
  }

  /** jieba frequency of a simplified word (0 when unknown). */
  freq(simp: string): number {
    return this.freqBySimp.get(simp) ?? 0;
  }

  /** The simplified form of a dictionary word, or null when it isn't one. */
  toSimp(surface: string): string | null {
    const list = this.bySurface.get(surface);
    if (!list) return null;
    return list.find((i) => i.entry.simp === surface)?.entry.simp ?? list[0].entry.simp;
  }
}

/** Fetch and decompress the shipped dictionary file. */
export async function loadZhDictionary(url: string): Promise<ZhDictionary> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`could not load the Chinese dictionary (${res.status})`);
  const text = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).text();
  return ZhDictionary.fromTsv(text);
}
