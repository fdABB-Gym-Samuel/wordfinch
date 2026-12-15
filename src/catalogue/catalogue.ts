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
  format: "complete-hsk";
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

export const CATALOGUE: CatalogueItem[] = [
  {
    kind: "dictionary", id: "zh-cedict", lang: "zh", name: "Chinese (CC-CEDICT)",
    description: "Chinese–English dictionary, simplified and traditional, with pinyin; jieba's word counts to split sentences into words.",
    size: "about 7 MB", sources: [CEDICT, JIEBA],
  },
  ...[1, 2, 3, 4, 5, 6].map((n) => hsk("2.0", n)),
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => hsk("3.0", n)),
];

/** The words of a downloaded list file. */
export function listWords(item: ListItem, text: string): string[] {
  let data: unknown;
  try { data = JSON.parse(text); } catch { data = null; }
  if (!Array.isArray(data)) throw new Error(`${item.group} ${item.name}: the file isn't the word list it should be`);
  return data.flatMap((e) => (typeof e?.simplified === "string" && e.simplified ? [e.simplified as string] : []));
}
