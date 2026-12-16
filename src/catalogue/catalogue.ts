// What can be added from inside Wordfinch: dictionaries (needed to read a language: they split text
// into words and fill the popup) and word lists (to mark words known or to learn). Everything is
// downloaded from its original source when the user asks; nothing ships with the extension.

export interface Source { name: string; url: string; licence: string; home: string }

export interface DictionaryItem {
  kind: "dictionary";
  id: string;
  /** The language pack it's for. */
  lang: string;
  name: string;
  description: string;
  /** Roughly how much is downloaded. */
  size: string;
  /** The first source can be the user's own copy (a file or link): what it has to be. */
  format: string;
  sources: Source[];
}

export interface ListItem {
  kind: "list";
  id: string;
  lang: string;
  /** Lists shown together (e.g. "HSK 2.0 (2012)"). */
  group: string;
  name: string;
  url: string;
  /** complete-hsk: JSON entries; frequency: "word count" lines, most common first (range: which ranks);
   *  dictionary-rank: the installed dictionary's own frequency ranks (range: ranks, nothing downloaded). */
  format: "complete-hsk" | "frequency" | "dictionary-rank";
  range?: [number, number];
  source: Source;
}

export type CatalogueItem = DictionaryItem | ListItem;

const CEDICT: Source = {
  name: "CC-CEDICT", url: "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz",
  licence: "CC BY-SA 4.0", home: "https://cc-cedict.org/",
};
const JIEBA: Source = {
  name: "jieba word counts", url: "https://raw.githubusercontent.com/fxsjy/jieba/master/jieba/dict.txt",
  licence: "MIT", home: "https://github.com/fxsjy/jieba",
};
const HSK = (path: string): Source => ({
  name: "complete-hsk-vocabulary", url: `https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/wordlists/exclusive/${path}.json`,
  licence: "MIT", home: "https://github.com/drkameleon/complete-hsk-vocabulary",
});

const hsk = (version: "2.0" | "3.0", level: number): ListItem => {
  const source = HSK(`${version === "2.0" ? "old" : "new"}/${level}`);
  return {
    kind: "list", id: `hsk${version[0]}-${level}`, lang: "zh",
    group: version === "2.0" ? "HSK 2.0 (2012, levels 1–6)" : "HSK 3.0 (2021, levels 1–9)",
    name: version === "3.0" && level === 7 ? "Levels 7–9" : `Level ${level}`,
    url: source.url, format: "complete-hsk", source,
  };
};

/** WikDict (Wiktionary, via DBnary): bilingual TEI dictionaries to English. Sizes in MB. */
const WIKDICT: [string, string, number][] = [
  ["bg", "bul", 2], ["ca", "cat", 20], ["cs", "ces", 8], ["da", "dan", 2], ["de", "deu", 111], ["el", "ell", 13], ["et", "est", 4],
  ["fi", "fin", 19], ["fr", "fra", 57], ["it", "ita", 11], ["nl", "nld", 15], ["no", "nor", 3], ["pl", "pol", 22],
  ["pt", "por", 4], ["ru", "rus", 15], ["es", "spa", 8], ["sv", "swe", 22], ["tr", "tur", 4],
];
/** The languages, for names (kept here so this file needs nothing from the packs). */
const NAMES: Record<string, string> = {
  bg: "Bulgarian", ca: "Catalan", cs: "Czech", da: "Danish", de: "German", el: "Greek", et: "Estonian", fi: "Finnish",
  fr: "French", it: "Italian", ja: "Japanese", nl: "Dutch", no: "Norwegian", pl: "Polish", pt: "Portuguese",
  ru: "Russian", es: "Spanish", sv: "Swedish", tr: "Turkish",
};
/** Tables of inflected forms (lemmatization-lists, ODbL), where there is one; sizes in MB. */
const FORMS: Record<string, number> = { bg: 1, ca: 13, cs: 1, de: 9, es: 11, et: 1, fr: 4, it: 7, pt: 19, ru: 21, sv: 16 };
const wikdict = ([lang, code, mb]: [string, string, number]): DictionaryItem => ({
  kind: "dictionary", id: `${lang}-wikdict`, lang, name: `${NAMES[lang]} (WikDict)`,
  format: "a TEI dictionary, like WikDict's (.tei, or gzipped)",
  description: `${NAMES[lang]}–English, from Wiktionary.${FORMS[lang] ? " Inflected forms are looked up as their dictionary form." : ""}`,
  size: `about ${mb + (FORMS[lang] ?? 0)} MB`,
  sources: [
    { name: "WikDict", url: `https://download.wikdict.com/dictionaries/tei/recommended/${code}-eng.tei`,
      licence: "CC BY-SA 4.0", home: "https://www.wikdict.com/" },
    ...(FORMS[lang] ? [{ name: "lemmatization-lists", url: `https://raw.githubusercontent.com/michmech/lemmatization-lists/master/lemmatization-${lang}.txt`,
      licence: "ODbL", home: "https://github.com/michmech/lemmatization-lists" }] : []),
  ],
});

/** The most common words in film and TV subtitles (OpenSubtitles 2018), in ranges. */
const RANGES: [string, number, number][] = [["Top 1000", 1, 1000], ["1001–2000", 1001, 2000], ["2001–5000", 2001, 5000], ["5001–10 000", 5001, 10_000]];
const frequency = (lang: string): ListItem[] => {
  const code = lang;
  const source: Source = {
    name: "FrequencyWords", url: `https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/${code}/${code}_50k.txt`,
    licence: "CC BY-SA 4.0", home: "https://github.com/hermitdave/FrequencyWords",
  };
  return RANGES.map(([name, from, to], i) => ({
    kind: "list", id: `${lang}-freq-${i + 1}`, lang, group: `${NAMES[lang]}: most common words (films and TV)`, name,
    url: source.url, format: "frequency", range: [from, to], source,
  }));
};

/** Japanese: JMdict (EDRDG). Its priority tags rank words (nfXX: the XXth 500 most common, from newspaper text). */
const JMDICT: Source = {
  name: "JMdict", url: "https://www.edrdg.org/pub/Nihongo/JMdict_e.gz",
  licence: "CC BY-SA 4.0", home: "https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project",
};
const JA_RANGES: [string, number, number][] = [["Top 1000", 1, 2], ["1001–2000", 3, 4], ["2001–5000", 5, 10], ["5001–10 000", 11, 20]];

export const CATALOGUE: CatalogueItem[] = [
  {
    kind: "dictionary", id: "zh-cedict", lang: "zh", name: "Chinese (CC-CEDICT)",
    description: "Chinese–English dictionary, simplified and traditional, with pinyin; jieba's word counts to split sentences into words.",
    size: "about 7 MB", sources: [CEDICT, JIEBA],
    format: "CC-CEDICT's text file (cedict_1_0_ts_utf-8_mdbg.txt, or gzipped)",
  },
  ...[1, 2, 3, 4, 5, 6].map((n) => hsk("2.0", n)),
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => hsk("3.0", n)),
  {
    kind: "dictionary", id: "ja-jmdict", lang: "ja", name: "Japanese (JMdict)",
    description: "Japanese–English, with readings (furigana); conjugated verbs and adjectives are looked up as their dictionary form.",
    size: "about 11 MB", sources: [JMDICT],
    format: "JMdict's XML file (JMdict_e or JMdict, or gzipped)",
  },
  ...JA_RANGES.map(([name, lo, hi], i): ListItem => ({
    kind: "list", id: `ja-common-${i + 1}`, lang: "ja", group: "Japanese: most common words (JMdict's ranking)", name,
    url: "", format: "dictionary-rank", range: [lo, hi], source: JMDICT,
  })),
  ...WIKDICT.map(wikdict),
  ...WIKDICT.map(([lang]) => lang).flatMap(frequency),
];

/** The words of a downloaded list file. */
export function listWords(item: ListItem, text: string): string[] {
  if (item.format === "frequency") {
    const [from, to] = item.range ?? [1, Infinity];
    const words = text.split("\n").map((l) => l.split(" ")[0]?.trim()).filter(Boolean);
    if (words.length < from) throw new Error(`${item.group} ${item.name}: the file isn't the word list it should be`);
    return words.slice(from - 1, to);
  }
  let data: unknown;
  try { data = JSON.parse(text); } catch { data = null; }
  if (!Array.isArray(data)) throw new Error(`${item.group} ${item.name}: the file isn't the word list it should be`);
  return data.flatMap((e) => (typeof e?.simplified === "string" && e.simplified ? [e.simplified as string] : []));
}
