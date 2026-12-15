// TEI bilingual dictionaries (WikDict, FreeDict) → a pack's file: one line per entry,
// "headword\tsense\u001fsense…". Read in pieces as they download (German's is over 100 MB).

const decode = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const clean = (s: string) => decode(s.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();

export class TeiBuilder {
  private buf = "";
  private rows: string[] = [];

  push(chunk: string): void {
    this.buf += chunk;
    let end: number;
    while ((end = this.buf.indexOf("</entry>")) >= 0) {
      const start = this.buf.lastIndexOf("<entry", end);
      if (start >= 0) this.entry(this.buf.slice(start, end));
      this.buf = this.buf.slice(end + 8);
    }
  }

  private entry(xml: string) {
    const orth = clean(/<orth>([\s\S]*?)<\/orth>/.exec(xml)?.[1] ?? "");
    if (!orth) return;
    const pos = clean(/<pos>([\s\S]*?)<\/pos>/.exec(xml)?.[1] ?? "");
    const translations: string[] = [], definitions: string[] = [];
    // each <sense …> up to the next one: its translations, else its definition (in the language itself)
    for (const part of xml.split(/<sense\b[^>]*>/).slice(1)) {
      const quotes = [...part.matchAll(/<cit\b[^>]*type="trans"[^>]*>([\s\S]*?)<\/cit>/g)]
        .flatMap((c) => [...c[1].matchAll(/<quote>([\s\S]*?)<\/quote>/g)].map((q) => clean(q[1]))).filter(Boolean);
      const def = clean(/<def>([\s\S]*?)<\/def>/.exec(part)?.[1] ?? "");
      if (quotes.length) translations.push(quotes.join(", "));
      else if (def) definitions.push(def);
    }
    // a learner reading in English wants the translations; definitions only when there are none
    const senses = [...new Set(translations.length ? translations : definitions)];
    if (!senses.length) return;
    if (pos) senses[0] = `(${pos}) ${senses[0]}`;
    this.rows.push(`${orth.replace(/\t/g, " ")}\t${senses.map((s) => s.replace(/[\t\u001f]/g, " ")).join("\u001f")}`);
  }

  private formRows: string[] = [];

  /** Inflected forms (lemmatization-lists: "lemma\tform" lines), kept after the entries. */
  forms(text: string): void {
    for (const line of text.split("\n")) {
      const [lemma, form] = line.replace(/^\uFEFF/, "").trim().split("\t");
      if (lemma && form && lemma !== form) this.formRows.push(`${form}\t${lemma}`);
    }
  }

  finish(): { tsv: string; entries: number } {
    if (!this.rows.length) throw new Error("the dictionary file doesn't look like a TEI dictionary");
    const forms = this.formRows.length ? `#forms\n${this.formRows.join("\n")}\n` : "";
    return { tsv: this.rows.join("\n") + "\n" + forms, entries: this.rows.length };
  }
}
