import type { ReadingSegment } from "../../core/types";

const MARKS: Record<string, string> = {
  a: "āáǎà", e: "ēéěè", i: "īíǐì", o: "ōóǒò", u: "ūúǔù", "ü": "ǖǘǚǜ",
};

/** Which vowel (index into s) takes the tone mark. */
function markIndex(s: string): number {
  const lower = s.toLowerCase();
  for (const v of ["a", "e"]) {
    const i = lower.indexOf(v);
    if (i >= 0) return i;
  }
  const ou = lower.indexOf("ou");
  if (ou >= 0) return ou;
  for (let i = lower.length - 1; i >= 0; i--) if ("iouü".includes(lower[i])) return i;
  return -1;
}

/** CC-CEDICT numbered pinyin ("lu:4") → marked pinyin ("lǜ") and its tone (0 when none). */
export function numberedToMarked(syllable: string): { reading: string; tone: number } {
  const m = /^(.*?)([1-5])$/.exec(syllable);
  if (!m) return { reading: syllable, tone: 0 };
  const tone = Number(m[2]);
  const base = m[1].replace(/u:/g, "ü").replace(/U:/g, "Ü").replace(/v/g, "ü").replace(/V/g, "Ü");
  if (tone === 5) return { reading: base, tone };
  const i = markIndex(base);
  if (i < 0) return { reading: base, tone };
  const ch = base[i];
  const marked = MARKS[ch.toLowerCase()][tone - 1];
  return { reading: base.slice(0, i) + (ch === ch.toLowerCase() ? marked : marked.toUpperCase()) + base.slice(i + 1), tone };
}

/** Reading segments for a word: one per character when the syllables line up, else one for the whole word. */
export function readingSegments(word: string, numbered: string): ReadingSegment[] {
  const chars = Array.from(word);
  const syllables = numbered.trim().split(/\s+/).map(numberedToMarked);
  if (syllables.length === chars.length) {
    return chars.map((text, i) => ({ text, reading: syllables[i].reading, cls: syllables[i].tone }));
  }
  return [{ text: word, reading: syllables.map((s) => s.reading).join(" "), cls: 0 }];
}
