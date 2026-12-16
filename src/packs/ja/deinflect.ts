// Japanese inflections back to dictionary forms (食べました → 食べる, "polite, past").
//
// Rules map the end of an inflected word to the end of a less inflected one. Each rule says which
// word class the result is (v1, v5k, adj-i, …) and, for rules that continue a chain, what the
// inflected word itself must be (食べなかった → 食べない is an i-adjective rule, so the next step,
// 食べない → 食べる, needs an "adj-i" word). The table is generated per verb class.

export interface Candidate {
  word: string;
  /** Word class the dictionary entry must have ("" for the word as written: any class). */
  type: string;
  /** How the word was formed, outermost first ("polite", "past"). */
  reasons: string[];
}

interface Rule { from: string; to: string; in: string[]; out: string; reason: string }

const RULES: Rule[] = [];
const rule = (from: string, to: string, out: string, reason: string, ...inTypes: string[]) =>
  RULES.push({ from, to, in: inTypes, out, reason });

// godan verbs: dictionary ending, the a/i/e/o stems, and the te/ta endings
const GODAN: [string, string, string, string, string, string, string, string][] = [
  // class, ending, a, i, e, o, te, ta
  ["v5u", "う", "わ", "い", "え", "お", "って", "った"],
  ["v5k", "く", "か", "き", "け", "こ", "いて", "いた"],
  ["v5k-s", "く", "か", "き", "け", "こ", "って", "った"],
  ["v5g", "ぐ", "が", "ぎ", "げ", "ご", "いで", "いだ"],
  ["v5s", "す", "さ", "し", "せ", "そ", "して", "した"],
  ["v5t", "つ", "た", "ち", "て", "と", "って", "った"],
  ["v5n", "ぬ", "な", "に", "ね", "の", "んで", "んだ"],
  ["v5b", "ぶ", "ば", "び", "べ", "ぼ", "んで", "んだ"],
  ["v5m", "む", "ま", "み", "め", "も", "んで", "んだ"],
  ["v5r", "る", "ら", "り", "れ", "ろ", "って", "った"],
];

/** The forms every verb has, given its stems. */
function verb(cls: string, end: string, s: { a: string; i: string; e: string; vol: string; imp: string; te: string; ta: string;
    pot: string; pass: string; caus: string }) {
  rule(s.a + "ない", end, cls, "negative", "adj-i");
  rule(s.a + "ず", end, cls, "negative");
  rule(s.a + "ぬ", end, cls, "negative");
  rule(s.i + "ます", end, cls, "polite", "masu");
  rule(s.i + "たい", end, cls, "want", "adj-i");
  rule(s.i + "なさい", end, cls, "imperative");
  rule(s.i + "そう", end, cls, "looks like");
  rule(s.i + "ながら", end, cls, "while");
  rule(s.ta, end, cls, "past");
  rule(s.ta + "ら", end, cls, "conditional");
  rule(s.ta + "り", end, cls, "listing");
  rule(s.te, end, cls, "te-form", "te");
  rule(s.e + "ば", end, cls, "conditional");
  rule(s.vol, end, cls, "volitional");
  if (s.imp) rule(s.imp, end, cls, "imperative");
  rule(s.pot, end, cls, "potential", "v1");
  rule(s.pass, end, cls, "passive", "v1");
  rule(s.caus, end, cls, "causative", "v1");
}

for (const [cls, end, a, i, e, o, te, ta] of GODAN) {
  verb(cls, end, { a, i, e, vol: o + "う", imp: e, te, ta, pot: e + "る", pass: a + "れる", caus: a + "せる" });
}
// ichidan verbs (食べる, 見る)
verb("v1", "る", { a: "", i: "", e: "れ", vol: "よう", imp: "ろ", te: "て", ta: "た", pot: "られる", pass: "られる", caus: "させる" });
rule("れる", "る", "v1", "potential", "v1");   // 食べれる (spoken)
// する, and nouns that take it (勉強する → 勉強 is looked up separately)
verb("vs-i", "する", { a: "し", i: "し", e: "すれ", vol: "しよう", imp: "しろ", te: "して", ta: "した", pot: "できる", pass: "される", caus: "させる" });
// 来る, in kana and kanji
for (const k of ["く", "来"]) {
  const ko = k === "来" ? "来" : "こ", ki = k === "来" ? "来" : "き";
  verb("vk", k === "来" ? "来る" : "くる", { a: ko, i: ki, e: k === "来" ? "来れ" : "くれ", vol: ko + "よう", imp: ko + "い", te: ki + "て",
    ta: ki + "た", pot: ko + "られる", pass: ko + "られる", caus: ko + "させる" });
}
// i-adjectives (高い)
rule("かった", "い", "adj-i", "past", "adj-i");
rule("くない", "い", "adj-i", "negative", "adj-i");
rule("くて", "い", "adj-i", "te-form", "adj-i");
rule("く", "い", "adj-i", "adverb", "adj-i");
rule("ければ", "い", "adj-i", "conditional", "adj-i");
rule("さ", "い", "adj-i", "noun", "adj-i");
rule("そう", "い", "adj-i", "looks like", "adj-i");
rule("かったら", "い", "adj-i", "conditional", "adj-i");
// polite endings
rule("ました", "ます", "masu", "past");
rule("ません", "ます", "masu", "negative");
rule("ませんでした", "ます", "masu", "negative past");
rule("ましょう", "ます", "masu", "volitional");
rule("まして", "ます", "masu", "te-form");
// what follows the te-form
for (const [t, d] of [["て", "で"]]) {
  rule(t + "いる", t, "te", "progressive", "v1");
  rule(t + "る", t, "te", "progressive", "v1");
  rule(d + "いる", d, "te", "progressive", "v1");
  rule(d + "る", d, "te", "progressive", "v1");
  rule(t + "しまう", t, "te", "completed", "v5u");
  rule(d + "しまう", d, "te", "completed", "v5u");
  rule("ちゃう", t, "te", "completed", "v5u");
  rule("じゃう", d, "te", "completed", "v5u");
  rule(t + "おく", t, "te", "in advance", "v5k");
  rule(d + "おく", d, "te", "in advance", "v5k");
  rule(t + "ある", t, "te", "resulting state", "v5r-i");
  rule(t + "ください", t, "te", "please");
  rule(d + "ください", d, "te", "please");
}

/** Rules by the last character of what they take off (a word only meets the rules for its ending). */
const BY_LAST = new Map<string, Rule[]>();
for (const r of RULES) {
  const k = r.from.at(-1)!;
  const list = BY_LAST.get(k);
  if (list) list.push(r); else BY_LAST.set(k, [r]);
}

/** Every dictionary form the word may come from, the word itself first. A candidate only counts when
 *  the dictionary has it with the class asked for (Candidate.type; see matchesType). */
export function deinflect(word: string): Candidate[] {
  const out: Candidate[] = [{ word, type: "", reasons: [] }];
  const seen = new Set([`${word}|`]);
  for (let i = 0; i < out.length && i < 300; i++) {
    const c = out[i];
    if (c.reasons.length >= 5) continue;
    for (const r of BY_LAST.get(c.word.at(-1)!) ?? []) {
      if (!c.word.endsWith(r.from) || c.word.length <= r.from.length - r.to.length) continue;
      if (c.type && !r.in.includes(c.type)) continue;
      const w = c.word.slice(0, c.word.length - r.from.length) + r.to;
      if (!w || w === r.to && r.to.length < 2 && r.out !== "vk") continue;   // nothing left of the word
      const key = `${w}|${r.out}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ word: w, type: r.out, reasons: [...c.reasons, r.reason] });
    }
  }
  return out;
}

/** Whether a dictionary entry with these part-of-speech codes can be the result of the rules. */
export function matchesType(type: string, pos: string[]): boolean {
  if (!type) return true;
  if (type === "masu" || type === "te") return false;   // never a dictionary form
  if (type === "v1") return pos.some((p) => p === "v1" || p === "v1-s");
  if (type === "v5r") return pos.some((p) => p === "v5r" || p === "v5r-i" || p === "v5aru");
  if (type === "adj-i") return pos.some((p) => p === "adj-i" || p === "adj-ix");
  if (type === "vs-i") return pos.some((p) => p === "vs-i" || p === "vs-s");
  return pos.includes(type);
}

/** Reasons as the popup says them, innermost first ("polite past"). */
export function describe(reasons: string[]): string {
  return [...reasons].reverse().join(" ");
}
