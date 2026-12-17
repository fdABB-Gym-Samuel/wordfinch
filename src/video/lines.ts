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

/** Letters only: no spaces, punctuation or symbols ("你好吗？" → "你好吗"). */
const bare = (s: string) => s.replace(/[\s\p{P}\p{S}]/gu, "");
const MARKED = /\p{M}/u;   // a tone or accent mark, once decomposed (ǒ → o + ̌)

/** A translation track whose lines repeat the line itself and its romanisation before the translation
 *  ("我不建议你用 wǒ bú jiànyì nǐ yòng I don't recommend you use"): just the translation. Anything else is
 *  left as it is. */
export function translationOnly(line: string, translation: string): string {
  const words = translation.trim().split(/\s+/);
  const romanised = (w: string) => /^[\p{Ll}\p{M}'’-]+[\p{P}]*$/u.test(w.normalize("NFD"));
  const marked = (w: string) => romanised(w) && MARKED.test(w.normalize("NFD"));
  // the line itself: the first words, spelling exactly the line (it may have Latin letters: "我觉得HSK会…"), its
  // pieces maybe each followed by their pinyin ("不 bù 他们还是不会 tāmen …")
  const want = bare(line);
  let i = 0, got = "";
  while (i < words.length && got.length < want.length) {
    const w = bare(words[i]);
    if (w && want.startsWith(got + w)) got += w;
    else if (!got || !romanised(words[i])) break;   // pinyin between pieces
    i++;
  }
  if (!want || got !== want) return translation;
  // its romanisation: lower-case words, and words written as in the line ("HSK", "10"), up to the last one with
  // a tone mark; unmarked ones after it (neutral tones: "ma", "ba") only when a capital or the end follows
  let j = i, end = i;
  while (j < words.length && (romanised(words[j]) || (bare(words[j]) !== "" && line.includes(bare(words[j]))))) {
    if (marked(words[j])) end = j + 1;
    j++;
  }
  let k = end;
  while (k < words.length && romanised(words[k]) && !marked(words[k])) k++;
  if (end > i && k > end && (k === words.length || /^\p{Lu}/u.test(words[k]))) end = k;
  j = end;
  const rest = words.slice(j).join(" ");
  return rest || translation;
}
