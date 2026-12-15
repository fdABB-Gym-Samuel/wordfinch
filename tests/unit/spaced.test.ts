import { expect, test } from "vitest";
import { TeiBuilder } from "../../src/packs/spaced/tei";
import { SpacedDictionary, createSpacedPack } from "../../src/packs/spaced";
import { detectLanguage } from "../../src/packs/detect";

const TEI = `<?xml version="1.0"?><TEI><teiHeader>…</teiHeader><text><body>
<entry><form><orth>casa</orth></form><gramGrp><pos>noun</pos></gramGrp>
  <sense><cit type="trans" xml:lang="en"><quote>house</quote></cit><cit type="trans"><quote>home</quote></cit></sense>
  <sense><def>Edificio para habitar.</def></sense></entry>
<entry><form><orth>Casa</orth></form><sense><cit type="trans"><quote>Casa (surname)</quote></cit></sense></entry>
<entry><form><orth>comiendo</orth></form><sense><cit type="trans"><quote>eating</quote></cit></sense></entry>
<entry><form><orth>a &amp; b</orth></form><sense><cit type="trans"><quote>&lt;x&gt;</quote></cit></sense></entry>
</body></text></TEI>`;

test("TEI dictionaries (WikDict, FreeDict) become the pack's file, read in pieces", () => {
  const b = new TeiBuilder();
  for (let i = 0; i < TEI.length; i += 37) b.push(TEI.slice(i, i + 37));   // split anywhere, even inside tags
  const { tsv, entries } = b.finish();
  expect(entries).toBe(4);
  const d = SpacedDictionary.fromTsv(tsv, "es");
  expect(d.entries("casa").map((e) => e.headword)).toEqual(["casa", "Casa"]);
  // definitions in the language itself are left out when there are translations
  expect(d.entries("casa")[0].senses).toEqual(["(noun) house, home"]);
  expect(d.entries("a & b")[0].senses).toEqual(["<x>"]);
  expect(() => new TeiBuilder().finish()).toThrow(/TEI/);
});

test("inflected forms count as their dictionary form; a word that is a headword stays itself", () => {
  const b = new TeiBuilder();
  b.push(`<entry><form><orth>comer</orth></form><sense><cit type="trans"><quote>eat</quote></cit></sense></entry>
    <entry><form><orth>como</orth></form><sense><cit type="trans"><quote>like, as</quote></cit></sense></entry>`);
  b.forms("comer\tcomiendo\ncomer\tComo\ncomer\tcomemos\nbad line\n");
  const d = SpacedDictionary.fromTsv(b.finish().tsv, "es");
  expect(d.key("Comiendo")).toBe("comer");
  expect(d.key("como")).toBe("como");          // a headword itself: not "comer"
  expect(d.key("nadie")).toBe("nadie");
  expect(d.entries("comemos")[0].headword).toBe("comer");
});

test("a pack for a language with spaces: words by the browser's word breaks, statuses by lower case, lookups", async () => {
  const pack = createSpacedPack({ id: "es", name: "Spanish", bcp47: "es" }, async () => {
    const b = new TeiBuilder(); b.push(TEI); return SpacedDictionary.fromTsv(b.finish().tsv, "es");
  });
  await pack.load();
  const text = "Mi Casa, comiendo.";
  expect(pack.segment(text).filter((t) => t.key).map((t) => [text.slice(t.start, t.end), t.key])).toEqual([["Mi", "mi"], ["Casa", "casa"], ["comiendo", "comiendo"]]);
  expect(pack.normalize("CASA")).toBe("casa");
  expect(pack.lookup("Casa")[0].senses[0]).toBe("(noun) house, home");
  expect(pack.lookup("nada")).toEqual([]);
});

test("detection among installed languages: the page's own lang first, then scripts and common words", () => {
  const es = "Hola, ¿qué tal? No sé lo que es, pero me gusta la casa y el perro de mi hermano.";
  const pt = "Olá, tudo bem? Não sei o que é, mas eu gosto da casa e do cachorro do meu irmão.";
  const all = ["zh", "es", "pt", "ja", "ru", "sv"];
  expect(detectLanguage(es, all)).toBe("es");
  expect(detectLanguage(pt, all)).toBe("pt");
  expect(detectLanguage(es, ["zh"])).toBeNull();                       // Spanish not installed
  expect(detectLanguage("Jag vet inte vad det är, men du har det bra här.", all)).toBe("sv");
  expect(detectLanguage("Я не знаю, что это, но мне это нравится.", all)).toBe("ru");
  expect(detectLanguage("私はこれが何か分かりませんが、好きです。", all)).toBe("ja");
  expect(detectLanguage("我想你们在家里学习中文。今天天气很好。", all)).toBe("zh");
  expect(detectLanguage("The weather is nice today and I like it.", all)).toBeNull();   // English isn't learnt here
  expect(detectLanguage("Short text.", all, "es-MX")).toBe("es");                       // <html lang="es-MX">
  expect(detectLanguage(es, all, "en")).toBe("es");                                    // a wrong lang doesn't stop it
});
