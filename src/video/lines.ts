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
  // the line itself: the first words, without a Latin letter in them, spelling exactly the line
  let i = 0;
  while (i < words.length && !/[a-z]/i.test(words[i].normalize("NFD"))) i++;
  if (!i || bare(words.slice(0, i).join("")) !== bare(line)) return translation;
  // its romanisation: lower-case words, at least one with a tone mark (a translation starts with a capital)
  let j = i;
  while (j < words.length && /^[\p{Ll}\p{M}'’-]+[\p{P}]*$/u.test(words[j].normalize("NFD"))) j++;
  if (!words.slice(i, j).some((w) => MARKED.test(w.normalize("NFD")))) j = i;
  const rest = words.slice(j).join(" ");
  return rest || translation;
}
