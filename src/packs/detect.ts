// Detectors only: small enough for content scripts (no dictionaries).
import { detectZh } from "./zh/detect";

export interface LanguageInfo {
  id: string;
  name: string;
  /** For word breaks and lower case. */
  bcp47: string;
  /** What its dictionary's readings are called (shown above words), if it has any. */
  readings?: string;
  /** Its readings have classes worth colouring (tones). */
  tones?: string;
  /** Its most common words (from film subtitles, hermitdave/FrequencyWords, CC BY-SA 4.0): how pages are recognised. */
  words?: string[];
}

const w = (s: string) => s.split(" ");

/** Every language Wordfinch can read (each needs its dictionary installed). */
export const LANGUAGES: LanguageInfo[] = [
  { id: "zh", name: "Chinese", bcp47: "zh", readings: "pinyin", tones: "tones 1–4 and the neutral tone" },
  { id: "ja", name: "Japanese", bcp47: "ja", readings: "furigana" },
  { id: "bg", name: "Bulgarian", bcp47: "bg", words: w("да е не се и на си за ще че това ли в ти от ми с какво го съм но аз те трябва добре") },
  { id: "ca", name: "Catalan", bcp47: "ca", words: w("que no de la el a i és un per en una què ho ha els amb va això si com les em") },
  { id: "cs", name: "Czech", bcp47: "cs", words: w("to se je a že jsem na co v si tak ale ne s jsi já mi mě o do jak ty z jo jste") },
  { id: "da", name: "Danish", bcp47: "da", words: w("jeg det er du ikke at i en og har vi til på hvad med så for mig der han dig de den kan af") },
  { id: "de", name: "German", bcp47: "de", words: w("ich sie das ist du nicht die es und der wir was zu er ein in ja mir mit wie den mich auf dass aber") },
  { id: "el", name: "Greek", bcp47: "el", words: w("να το δεν είναι θα και μου με για την ο η τον τα που σου σε αυτό του τι ότι από στο της όχι") },
  { id: "et", name: "Estonian", bcp47: "et", words: w("on ma ei sa see et ja ta kui seda kas me mis mida pole jah aga oma siis nii olen ära oli oled mu") },
  { id: "fi", name: "Finnish", bcp47: "fi", words: w("on ei ja se hän en mitä että ole olen oli niin mutta sen vain minä jos tämä nyt voi sinä olet kun sitä kuin") },
  { id: "fr", name: "French", bcp47: "fr", words: w("de je est pas le que la vous tu un à et il a ne les en on ça une ce c'est j'ai qu'il") },
  { id: "it", name: "Italian", bcp47: "it", words: w("e non che di la il un a per è in una mi sono ho si ha ma lo cosa con no le ti") },
  { id: "nl", name: "Dutch", bcp47: "nl", words: w("ik je het de dat is een niet en van wat we in ze hij te zijn op maar er met voor die heb me") },
  { id: "no", name: "Norwegian", bcp47: "nb", words: w("jeg det er du ikke en og i har vi på å til deg med meg han for hva som at så kan de den") },
  { id: "pl", name: "Polish", bcp47: "pl", words: w("nie to się w na i że z co jest do tak o jak ale a mnie mi za ja tym tego go ci po") },
  { id: "pt", name: "Portuguese", bcp47: "pt", words: w("que a o não de é e um para eu uma está com se do por os ele mas em bem isso da como sim") },
  { id: "ru", name: "Russian", bcp47: "ru", words: w("я не что в и ты это на с он мы как вы да мне у нет меня так но а его все она тебя") },
  { id: "es", name: "Spanish", bcp47: "es", words: w("de que no a la el y es en lo un por qué me una los se te con para está mi pero sí si") },
  { id: "sv", name: "Swedish", bcp47: "sv", words: w("jag det är du att inte en och har vi på i för han med som om var vad mig här dig så den kan") },
  { id: "tr", name: "Turkish", bcp47: "tr", words: w("bir bu ne ve için mi de o ben çok ama evet var da mı değil şey hayır daha sen kadar bana gibi yok bunu") },
];

const KANA = /[぀-ヿ]/g;
const WORD = /[\p{L}\p{M}']+/gu;
const sets = new Map(LANGUAGES.filter((l) => l.words).map((l) => [l.id, new Set(l.words)]));

/** A page lang attribute ("es-MX", "nb", "zh-Hant") → a pack id. */
function fromPageLang(lang: string): string {
  const base = lang.toLowerCase().split(/[-_]/)[0];
  return base === "nb" || base === "nn" ? "no" : base;
}

/** Which installed language a text is in, or null. among: the installed ones (default: all);
 *  pageLang: the page's own lang attribute, trusted when it names one of them. */
export function detectLanguage(text: string, among?: string[], pageLang?: string): string | null {
  const ok = (id: string) => !among || among.includes(id);
  if (pageLang) {
    const id = fromPageLang(pageLang);
    if (LANGUAGES.some((l) => l.id === id) && ok(id)) return id;
  }
  const kana = (text.match(KANA) ?? []).length;
  if (kana >= 3) return ok("ja") ? "ja" : null;   // Japanese (never read as Chinese)
  if (ok("zh") && detectZh(text)) return "zh";
  // languages with spaces: by how many of the words are its most common ones
  const words = (text.slice(0, 20_000).toLowerCase().match(WORD) ?? []);
  if (words.length < 3) return null;
  let best: string | null = null, bestHits = 0, second = 0;
  for (const [id, set] of sets) {
    if (!ok(id)) continue;
    let hits = 0;
    for (const x of words) if (set.has(x)) hits++;
    if (hits > bestHits) { second = bestHits; bestHits = hits; best = id; } else if (hits > second) second = hits;
  }
  return best && bestHits >= 3 && bestHits / words.length >= 0.15 && bestHits >= second * 1.5 ? best : null;
}
