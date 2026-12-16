// Kana, and furigana: which part of a word's reading goes over which kanji.
import type { ReadingSegment } from "../../core/types";

const KATAKANA = /[ァ-ヶ]/g;

/** Katakana as hiragana (other characters unchanged). */
export function toHiragana(s: string): string {
  return s.replace(KATAKANA, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** Hiragana, katakana or the long-vowel mark. */
export const isKana = (c: string) => /^[ぁ-ゟ゠-ヿㇰ-ㇿｦ-ﾟ]$/u.test(c);
/** Any Japanese writing: kana, kanji (and 々). */
export const isJapanese = (s: string) => /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆ヶ]+$/u.test(s);

/** The word in runs: kana and the rest (kanji). */
export function runs(word: string): { text: string; kana: boolean }[] {
  const out: { text: string; kana: boolean }[] = [];
  for (const c of word) {
    const kana = isKana(c);
    const last = out.at(-1);
    if (last && last.kana === kana) last.text += c;
    else out.push({ text: c, kana });
  }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The reading of each kanji run of a word written with kanji (null: all kana, or no fit). */
export function kanjiReadings(written: string, reading: string): string[] | null {
  const parts = runs(written);
  if (!parts.some((p) => !p.kana)) return null;
  const re = new RegExp("^" + parts.map((p) => (p.kana ? escape(toHiragana(p.text)) : "(.+?)")).join("") + "$", "u");
  const m = re.exec(toHiragana(reading));
  return m ? m.slice(1) : null;
}

/** Furigana for a written word: each kanji run with its reading, kana runs with none. Null when there's
 *  nothing to read (all kana). A reading that doesn't fit goes over the whole word. */
export function furigana(written: string, reading: string): ReadingSegment[] | null {
  const parts = runs(written);
  if (!parts.some((p) => !p.kana)) return null;
  const r = kanjiReadings(written, reading);
  if (!r) return [{ text: written, reading, cls: 0 }];
  let k = 0;
  return parts.map((p) => ({ text: p.text, reading: p.kana ? "" : r[k++], cls: 0 }));
}

/** Furigana for an inflected form, from its dictionary form's: the same kanji runs, read the same way
 *  (食べました from 食べる/たべる → 食[た]べました). Null when the kanji don't line up. */
export function furiganaFor(surface: string, written: string, reading: string): ReadingSegment[] | null {
  const parts = runs(surface);
  if (!parts.some((p) => !p.kana)) return null;
  const base = runs(written).filter((p) => !p.kana).map((p) => p.text);
  const r = kanjiReadings(written, reading);
  const kanji = parts.filter((p) => !p.kana).map((p) => p.text);
  if (!r || kanji.length > base.length || kanji.some((t, i) => t !== base[i])) return null;
  let k = 0;
  return parts.map((p) => ({ text: p.text, reading: p.kana ? "" : r[k++], cls: 0 }));
}
