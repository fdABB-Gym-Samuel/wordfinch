// JMdict (EDRDG, CC BY-SA 4.0) → the Japanese pack's file, read as it downloads (about 60 MB of XML).
//
// One row per entry: written forms | readings | reading restrictions | part-of-speech codes |
// frequency rank | usually written in kana | senses ("(godan verb) to read; to recite").

const POS_LABEL: Record<string, string> = {
  n: "noun", "n-pr": "name", pn: "pronoun", v1: "ichidan verb", "v1-s": "ichidan verb", vk: "kuru verb", vs: "suru verb",
  "vs-i": "suru verb", "vs-s": "suru verb", "adj-i": "i-adjective", "adj-ix": "i-adjective", "adj-na": "na-adjective",
  "adj-no": "no-adjective", "adj-pn": "pre-noun adjective", "adj-t": "taru adjective", "adj-f": "noun modifier", adv: "adverb",
  "adv-to": "adverb", prt: "particle", exp: "expression", int: "interjection", conj: "conjunction", "aux-v": "auxiliary verb",
  aux: "auxiliary", "aux-adj": "auxiliary adjective", ctr: "counter", suf: "suffix", pref: "prefix", "n-suf": "suffix",
  "n-pref": "prefix", cop: "copula", num: "numeral", unc: "",
};
const label = (code: string) => (code in POS_LABEL ? POS_LABEL[code] : code.startsWith("v5") ? "godan verb" : code);

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const all = (xml: string, tag: string) => Array.from(xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g")), (m) => m[1]);
const codes = (xml: string, tag: string) => Array.from(xml.matchAll(new RegExp(`<${tag}>&([\\w-]+);</${tag}>`, "g")), (m) => m[1]);

/** Frequency rank from priority tags: nfXX (XX × 500 words), else the "1"/"2" lists; 99 for none. */
function rank(pri: string[]): number {
  let best = 99;
  for (const p of pri) {
    const nf = /^nf(\d\d)$/.exec(p);
    const r = nf ? Number(nf[1]) : /^(news|ichi|spec|gai)1$/.test(p) ? 24 : /^(news|ichi|spec|gai)2$/.test(p) ? 48 : 99;
    best = Math.min(best, r);
  }
  return best;
}

export class JmdictBuilder {
  private rest = "";
  private rows: string[] = [];

  push(chunk: string): void {
    let text = this.rest + chunk;
    let end: number;
    while ((end = text.indexOf("</entry>")) >= 0) {
      const start = text.lastIndexOf("<entry>", end);
      if (start >= 0) this.entry(text.slice(start + 7, end));
      text = text.slice(end + 8);
    }
    this.rest = text;
  }

  private entry(xml: string) {
    const kEles = all(xml, "k_ele"), rEles = all(xml, "r_ele");
    const kebs = kEles.map((k) => decode(all(k, "keb")[0] ?? "")).filter(Boolean);
    const rebs = rEles.map((r) => decode(all(r, "reb")[0] ?? "")).filter(Boolean);
    if (!rebs.length) return;
    const restr = rEles.flatMap((r, i) => {
      if (/<re_nokanji\s*\/?>/.test(r)) return [`${i}:-`];
      const only = all(r, "re_restr").map(decode);
      return only.length ? [`${i}:${only.join(",")}`] : [];
    });
    const pri = [...kEles.flatMap((k) => all(k, "ke_pri")), ...rEles.flatMap((r) => all(r, "re_pri"))];
    const senses: string[] = [];
    const pos = new Set<string>();
    let lastPos: string[] = [];
    let uk = false;
    all(xml, "sense").forEach((s, i) => {
      const p = codes(s, "pos");
      if (p.length) lastPos = p;   // a sense without pos has the previous one's
      lastPos.forEach((c) => pos.add(c));
      if (i === 0 && codes(s, "misc").includes("uk")) uk = true;
      const glosses = all(s, "gloss").map(decode);
      if (!glosses.length) return;
      const tag = lastPos.map(label).filter(Boolean).filter((x, j, a) => a.indexOf(x) === j).join(", ");
      senses.push((tag ? `(${tag}) ` : "") + glosses.join("; "));
    });
    if (!senses.length) return;
    const clean = (s: string) => s.replace(/[\t\n|\u001f]/g, " ");
    this.rows.push([kebs.map(clean).join("|"), rebs.map(clean).join("|"), restr.join(";"), [...pos].join(","), rank(pri), uk ? 1 : 0,
      senses.map(clean).join("\u001f")].join("\t"));
  }

  finish(): { tsv: string; entries: number } {
    if (!this.rows.length) throw new Error("no entries: not a JMdict file?");
    return { tsv: this.rows.join("\n"), entries: this.rows.length };
  }
}
