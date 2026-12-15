// A language pack for languages whose words the browser can find (spaces, or ICU's word breaks):
// statuses by lower case, meanings from a downloaded bilingual dictionary (src/packs/spaced/tei.ts).
import { intlSegment } from "../../core/segment-intl";
import type { Entry, LanguagePack } from "../../core/types";

interface Item { headword: string; senses: string[] }

export class SpacedDictionary {
  private byKey = new Map<string, Item[]>();
  /** Inflected form → its dictionary form (lower case). */
  private lemmas = new Map<string, string>();
  private constructor(private bcp47: string) {}

  static fromTsv(tsv: string, bcp47: string): SpacedDictionary {
    const d = new SpacedDictionary(bcp47);
    let forms = false;
    for (const row of tsv.split("\n")) {
      if (row === "#forms") { forms = true; continue; }
      const tab = row.indexOf("\t");
      if (tab <= 0) continue;
      if (forms) {
        const form = row.slice(0, tab).toLocaleLowerCase(bcp47);
        if (!d.lemmas.has(form)) d.lemmas.set(form, row.slice(tab + 1).toLocaleLowerCase(bcp47));
        continue;
      }
      const item = { headword: row.slice(0, tab), senses: row.slice(tab + 1).split("\u001f") };
      const key = item.headword.toLocaleLowerCase(bcp47);
      const list = d.byKey.get(key);
      if (list) list.push(item); else d.byKey.set(key, [item]);
    }
    return d;
  }

  /** What a word is kept under: itself (lower case) if the dictionary has it, else its dictionary form if known. */
  key(surface: string): string {
    const lower = surface.toLocaleLowerCase(this.bcp47);
    if (this.byKey.has(lower)) return lower;
    const lemma = this.lemmas.get(lower);
    return lemma && this.byKey.has(lemma) ? lemma : lower;
  }

  entries(surface: string): Entry[] {
    return (this.byKey.get(this.key(surface)) ?? []).map((i) => ({
      headword: i.headword, variants: [], reading: "", segments: [], senses: i.senses,
    }));
  }
}

export function createSpacedPack(meta: { id: string; name: string; bcp47: string },
    loadDictionary: () => Promise<SpacedDictionary>): LanguagePack {
  let dict: SpacedDictionary | null = null;
  let loading: Promise<void> | null = null;
  const d = () => {
    if (!dict) throw new Error(`the ${meta.name} pack isn't loaded yet`);
    return dict;
  };
  return {
    ...meta,
    load() {
      return (loading ??= loadDictionary().then((x) => { dict = x; }, (e) => { loading = null; throw e; }));
    },
    // statuses under the dictionary form, so "comiendo" counts as "comer"
    segment: (text) => intlSegment(meta.bcp47, text).map((t) => (t.key === null ? t : { ...t, key: d().key(text.slice(t.start, t.end)) })),
    normalize: (surface) => d().key(surface),
    lookup: (surface) => d().entries(surface),
  };
}
