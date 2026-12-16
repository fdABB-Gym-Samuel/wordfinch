// Japanese: words from the browser's word breaks, joined where together they're a dictionary word
// or an inflection of one (食べ|まし|た → 食べました, counted as 食べる); JMdict meanings; furigana.
import { intlSegment } from "../../core/segment-intl";
import type { Entry, LanguagePack, ReadingSegment, Token } from "../../core/types";
import { describe } from "./deinflect";
import { JaDictionary, type Found } from "./dictionary";
import { furigana, furiganaFor, isJapanese, isKana } from "./kana";

const MAX_CHARS = 12;   // the longest word looked for

export function createJaPack(loadDictionary: () => Promise<JaDictionary>): LanguagePack {
  let dict: JaDictionary | null = null;
  let loading: Promise<void> | null = null;
  const d = () => {
    if (!dict) throw new Error("the Japanese pack isn't loaded yet");
    return dict;
  };
  const cache = new Map<string, Found | null>();
  const find = (s: string) => {
    if (!cache.has(s)) {
      if (cache.size > 20_000) cache.clear();
      cache.set(s, d().find(s));
    }
    return cache.get(s)!;
  };

  /** How good a word a span is: longer and more common is better; unknown spans barely count. */
  const score = (f: Found | null, len: number, onePiece: boolean) => {
    if (!f) return onePiece ? 0.3 * len * len : len === 1 ? 0.1 : -1;
    const e = f.entries[0];
    const rank = Math.min(48, e?.rank ?? 99);
    let v = len * len * (1 + (48 - rank) / 96);   // length first (とても over と|て|も); how common breaks near-ties
    // a whole expression across particles (雨が降る, 吾輩は猫である) loses to its words
    if (e?.pos.includes("exp")) v *= 0.3;
    // a word normally written in kanji, met in kana (であう for 出会う in で|あった), is unlikely
    if (e && e.kebs.length && !e.uk && !e.kebs.includes(f.base)) v *= 0.6;
    return v;
  };

  /** One run of Japanese: the best way to cut it into words. Cuts at the browser's word breaks, and
   *  anywhere next to kana (the browser cuts kana oddly: あり|ま|すか). */
  function cut(text: string, start: number, end: number, breaks: Set<number>): Token[] {
    const run = text.slice(start, end);
    const chars = Array.from(run);
    const at: number[] = [0];   // offsets of characters (code units), and the end
    for (const c of chars) at.push(at.at(-1)! + c.length);
    const n = chars.length;
    const kana = chars.map((c) => isKana(c));
    const canCut = (i: number) => i === 0 || i === n || breaks.has(start + at[i]) || kana[i - 1] || kana[i];
    const best: { score: number; next: number; f: Found | null }[] = Array(n + 1);
    best[n] = { score: 0, next: n, f: null };
    for (let i = n - 1; i >= 0; i--) {
      best[i] = { score: -Infinity, next: i + 1, f: null };
      if (!canCut(i)) continue;
      for (let j = i + 1; j <= n; j++) {
        if (!canCut(j) || best[j].score === -Infinity) continue;
        const onePiece = breaks.has(start + at[i]) && breaks.has(start + at[j]) && ![...breaks].some((b) => b > start + at[i] && b < start + at[j]);
        if (j - i > MAX_CHARS && !onePiece) continue;   // longer: only the browser's own (unknown) word
        const f = j - i <= MAX_CHARS ? find(run.slice(at[i], at[j])) : null;
        const v = score(f, j - i, onePiece) + best[j].score;
        if (v > best[i].score) best[i] = { score: v, next: j, f };
      }
    }
    const out: Token[] = [];
    for (let i = 0; i < n;) {
      const b = best[i];
      const j = b.score === -Infinity ? i + 1 : b.next;
      const s = start + at[i], e = start + at[j];
      out.push({ start: s, end: e, key: b.f ? b.f.base : text.slice(s, e) });
      i = j;
    }
    return out;
  }

  /** The browser's pieces, with Japanese script split off pieces it calls "not a word" (Firefox: "た。"). */
  function splitPieces(text: string): Token[] {
    const out: Token[] = [];
    for (const p of intlSegment("ja", text)) {
      if (p.key !== null) { out.push(p); continue; }
      const part = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆ヶ]+|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々〆ヶ]+/gu;
      for (const m of text.slice(p.start, p.end).matchAll(part)) {
        const start = p.start + m.index!;
        out.push({ start, end: start + m[0].length, key: isJapanese(m[0]) ? m[0] : null });
      }
    }
    return out;
  }

  function segment(text: string): Token[] {
    const pieces = splitPieces(text);
    const out: Token[] = [];
    // Japanese script is part of a run whatever the browser says (Firefox calls た "not a word")
    const ja = (t: Token) => isJapanese(text.slice(t.start, t.end));
    for (let i = 0; i < pieces.length;) {
      const p = pieces[i];
      if (!ja(p)) {
        out.push(p.key === null ? p : { ...p, key: text.slice(p.start, p.end) });
        i++;
        continue;
      }
      // a run of Japanese word pieces, cut afresh
      let j = i;
      const breaks = new Set<number>();
      while (j < pieces.length && ja(pieces[j])) {
        breaks.add(pieces[j].start);
        breaks.add(pieces[j].end);
        j++;
      }
      out.push(...cut(text, p.start, pieces[j - 1].end, breaks));
      i = j;
    }
    return out;
  }

  function toEntry(e: Found["entries"][number], found: Found, first: boolean): Entry {
    // the form the dictionary has that matches the word's base (分かる for わかる written in kana)
    const written = e.kebs.includes(found.base) ? found.base : JaDictionary.headword(e);
    const reading = JaDictionary.readingFor(e, written);
    const how = first && found.reasons.length ? [`${describe(found.reasons)} of ${found.base}`] : [];
    return {
      headword: written,
      variants: e.kebs.filter((k) => k !== written).slice(0, 4),
      reading,
      segments: furigana(written, reading) ?? [],
      senses: [...how, ...e.senses],
    };
  }

  return {
    id: "ja",
    name: "Japanese",
    bcp47: "ja",
    load() {
      return (loading ??= loadDictionary().then((x) => { dict = x; }, (e) => { loading = null; throw e; }));
    },
    segment,
    ranked: (lo, hi) => d().wordsRanked(lo, hi),
    normalize: (surface) => find(surface.trim())?.base ?? surface.trim(),
    lookup(surface) {
      // the word, else its longest start that is one (a selection running past the word)
      const chars = Array.from(surface.trim());
      for (let n = Math.min(chars.length, 20); n > 0; n--) {
        const f = find(chars.slice(0, n).join(""));
        if (f) return f.entries.slice(0, 6).map((e, i) => toEntry(e, f, i === 0));
      }
      return [];
    },
    readingOf(key): ReadingSegment[] | null {
      const f = find(key);
      const e = f?.entries[0];
      if (!e) return null;
      const written = e.kebs.includes(key) ? key : JaDictionary.headword(e);
      return written === key ? furigana(key, JaDictionary.readingFor(e, key)) : null;
    },
    readingOfSurface(surface, key): ReadingSegment[] | null {
      const f = find(key);
      const e = f?.entries[0];
      if (!e || !e.kebs.includes(key)) return null;
      return furiganaFor(surface, key, JaDictionary.readingFor(e, key));
    },
  };
}
