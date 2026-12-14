export interface CedictEntry {
  trad: string;
  simp: string;
  /** Numbered pinyin, e.g. "xue2 xi2". */
  pinyin: string;
  senses: string[];
}

const LINE = /^(\S+) (\S+) \[([^\]]*)\] \/(.*)\/\s*$/;

/** One line of CC-CEDICT, or null for comments and anything malformed. */
export function parseCedictLine(line: string): CedictEntry | null {
  if (line.startsWith("#")) return null;
  const m = LINE.exec(line);
  if (!m) return null;
  return { trad: m[1], simp: m[2], pinyin: m[3], senses: m[4].split("/").filter((s) => s !== "") };
}

const SEP = "\u001f";

/** The row format of the shipped dictionary file: TSV of trad, simp, pinyin, senses, freq. */
export function encodeRow(e: CedictEntry, freq: number): string {
  return [e.trad, e.simp, e.pinyin, e.senses.join(SEP), String(freq)].join("\t");
}

export function decodeRow(row: string): { entry: CedictEntry; freq: number } {
  const [trad, simp, pinyin, senses, freq] = row.split("\t");
  return { entry: { trad, simp, pinyin, senses: senses ? senses.split(SEP) : [] }, freq: Number(freq) || 0 };
}
