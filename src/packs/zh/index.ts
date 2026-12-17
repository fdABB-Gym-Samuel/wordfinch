import type { Entry, LanguagePack, ReadingSegment } from "../../core/types";
import type { CedictEntry } from "./cedict";
import type { ZhDictionary } from "./dictionary";
import { numberedToMarked, readingSegments } from "./pinyin";
import { segmentZh } from "./segment";

const VARIANT = /^(old |archaic |erhua )?variant of /;
const REF = /([^\s\[\]|,;:()"]+)(?:\|([^\s\[\]|,;:()"]+))?\[([A-Za-z:·,\s]+?[1-5](?:\s+[A-Za-z:]+[1-5])*)\]/g;

/** CC-CEDICT cross-references in a sense ("跑堂兒的|跑堂儿的[pao3 tang2 r5 de5]") as "跑堂儿的 pǎotángrde". */
export function formatSense(sense: string): string {
  return sense.replace(REF, (_, first: string, simp: string | undefined, py: string) =>
    `${simp ?? first} ${py.trim().split(/\s+/).map((s) => numberedToMarked(s).reading).join("")}`);
}

/** Common entries first: not "variant of …", lower-case pinyin (not names); otherwise dictionary order. */
function rank(e: CedictEntry): number {
  return (VARIANT.test(e.senses[0] ?? "") ? 2 : 0) + (/^[A-Z]/.test(e.pinyin) ? 1 : 0);
}

function toEntry(e: CedictEntry, freq: number): Entry {
  const segments = readingSegments(e.simp, e.pinyin);
  return {
    headword: e.simp,
    variants: e.trad !== e.simp ? [e.trad] : [],
    reading: segments.map((s) => s.reading).join(segments.length > 1 ? "" : " "),
    segments,
    senses: e.senses.map(formatSense),
    frequency: freq,
  };
}

export function createZhPack(loadDictionary: () => Promise<ZhDictionary>): LanguagePack {
  let dict: ZhDictionary | null = null;
  let loading: Promise<void> | null = null;
  const d = () => {
    if (!dict) throw new Error("the Chinese pack isn't loaded yet");
    return dict;
  };
  const sorted = (surface: string) =>
    d().entries(surface).map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i).map((x) => x.e);

  return {
    id: "zh",
    name: "Chinese",
    bcp47: "zh",
    load() {
      return (loading ??= loadDictionary().then((x) => { dict = x; }, (e) => { loading = null; throw e; }));
    },
    segment: (text) => segmentZh(d(), text),
    normalize: (surface) => d().toSimp(surface) ?? surface,
    // Mozilla's model reads simplified characters only: traditional ones come out untranslated
    translateAs: "zh-Hans",
    forTranslation(text) {
      let out = "";
      for (const t of segmentZh(d(), text)) {
        const surface = text.slice(t.start, t.end);
        const simp = t.key !== null ? d().toSimp(surface) : null;
        out += simp && Array.from(simp).length === Array.from(surface).length ? simp : surface;
      }
      return out;
    },
    lookup(surface) {
      const chars = Array.from(surface.trim());
      for (let n = chars.length; n > 0; n--) {
        const s = chars.slice(0, n).join("");
        if (d().has(s)) return sorted(s).map((e) => toEntry(e, d().freq(e.simp)));
      }
      return [];
    },
    addWords(words) {
      for (const w of words) if (/\p{Script=Han}/u.test(w) && !/\s/.test(w)) d().addUserWord(w);
    },
    readingOf(key): ReadingSegment[] | null {
      const [best] = sorted(key);
      return best ? readingSegments(key, best.pinyin) : null;
    },
    // a doubled verb (说一说, 看了看; one word keyed as the verb): each character's reading, as written
    readingOfSurface(surface, key): ReadingSegment[] | null {
      const m = /^(.)([一了])(.)$/u.exec(surface);
      if (!m || m[1] !== m[3]) return this.readingOf!(key);
      const verb = this.readingOf!(key);
      const [mid] = sorted(m[2]);
      if (!verb || verb.length !== 1 || !mid) return verb;
      return [{ ...verb[0], text: m[1] }, ...readingSegments(m[2], mid.pinyin), { ...verb[0], text: m[3] }];
    },
  };
}
