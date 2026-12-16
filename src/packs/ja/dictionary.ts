// The Japanese dictionary in memory (from the pack's file, see jmdict.ts): every written form and
// reading → its entries, and finding the dictionary form behind an inflected word.
import { deinflect, matchesType } from "./deinflect";
import { toHiragana } from "./kana";

export interface JaEntry {
  kebs: string[];
  rebs: string[];
  /** Per reading (index into rebs): the written forms it belongs to; ["-"] for none (kana only). */
  restr: Map<number, string[]>;
  pos: string[];
  rank: number;
  /** Usually written in kana. */
  uk: boolean;
  senses: string[];
}

export interface Found {
  /** The dictionary form as written on the page (食べる, わかる), the word's status key. */
  base: string;
  entries: JaEntry[];
  /** How the word on the page was formed from it (outermost first). */
  reasons: string[];
  /** The word class the forms were read as ("" for the word as written). */
  type: string;
}

export class JaDictionary {
  private entries: JaEntry[] = [];
  private index = new Map<string, number[]>();

  static fromTsv(tsv: string): JaDictionary {
    const d = new JaDictionary();
    for (const row of tsv.split("\n")) {
      const f = row.split("\t");
      if (f.length < 7) continue;
      const restr = new Map<number, string[]>();
      for (const part of f[2] ? f[2].split(";") : []) {
        const [i, list] = part.split(":");
        restr.set(Number(i), list.split(","));
      }
      const e: JaEntry = {
        kebs: f[0] ? f[0].split("|") : [], rebs: f[1].split("|"), restr, pos: f[3] ? f[3].split(",") : [],
        rank: Number(f[4]), uk: f[5] === "1", senses: f[6].split("\u001f"),
      };
      const n = d.entries.push(e) - 1;
      for (const form of new Set([...e.kebs, ...e.rebs, ...e.rebs.map(toHiragana)])) {
        const list = d.index.get(form);
        if (list) list.push(n); else d.index.set(form, [n]);
      }
    }
    return d;
  }

  has(form: string): boolean { return this.index.has(form) || this.index.has(toHiragana(form)); }

  /** Entries for a form as written, most common first. */
  lookup(form: string): JaEntry[] {
    const ids = this.index.get(form) ?? this.index.get(toHiragana(form)) ?? [];
    return ids.map((i) => this.entries[i]).sort((a, b) => a.rank - b.rank);
  }

  /** The dictionary form behind a word on the page (itself if it's one), or null. Fewer steps win;
   *  a suru-noun (勉強しています) is the noun. */
  find(surface: string): Found | null {
    let best: Found | null = null;
    for (const c of deinflect(surface)) {
      const tries = [{ word: c.word, type: c.type }];
      if (c.type === "vs-i" && c.word.endsWith("する") && c.word.length > 2) tries.push({ word: c.word.slice(0, -2), type: "vs" });
      for (const t of tries) {
        const entries = this.lookup(t.word).filter((e) => matchesType(t.type, e.pos));
        if (!entries.length) continue;
        const tie = !!best && c.reasons.length === best.reasons.length;
        const better = !best || c.reasons.length < best.reasons.length
          // 行って/行った: 行く's own irregular forms, over 行う (more common in the news)
          || (tie && t.type === "v5k-s" && best!.type !== "v5k-s")
          || (tie && best!.type !== "v5k-s" && entries[0].rank < best!.entries[0].rank)
          || (t.type === "vs" && best!.base === t.word + "する");
        if (better) {
          best = { base: t.word, entries, reasons: c.reasons, type: t.type };
        }
      }
      if (best && best.reasons.length === 0) return best;   // the word itself is in the dictionary
    }
    return best;
  }

  /** The reading of an entry for one of its written forms. */
  static readingFor(e: JaEntry, written: string): string {
    const i = e.rebs.findIndex((_, j) => {
      const only = e.restr.get(j);
      return !only || (only[0] !== "-" && only.includes(written));
    });
    return e.rebs[Math.max(0, i)];
  }

  /** How a word is best written: its first written form, or its reading when usually written in kana (or no kanji). */
  static headword(e: JaEntry): string {
    return e.uk || !e.kebs.length ? e.rebs[0] : e.kebs[0];
  }

  /** Words ranked between nf ranks lo and hi (nfXX: the XXth 500 most common words), most common first. */
  wordsRanked(lo: number, hi: number): string[] {
    const out = this.entries.filter((e) => e.rank >= lo && e.rank <= hi).sort((a, b) => a.rank - b.rank).map(JaDictionary.headword);
    return [...new Set(out)];
  }
}
