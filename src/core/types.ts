/** A piece of a word with its reading, e.g. one character and its pinyin. */
export interface ReadingSegment {
  text: string;
  reading: string;
  /** 0 = no class; 1..5 = pack-defined class (e.g. tones), coloured by settings. */
  cls: number;
}

export type Status = "unknown" | "learning" | "known" | "tracked" | "ignored";
export const STATUSES: readonly Status[] = ["unknown", "learning", "known", "tracked", "ignored"];

/** A slice of text. key: the word's status key, or null when it isn't a word (space, punctuation, other script). */
export interface Token {
  start: number;
  end: number;
  key: string | null;
}

/** A dictionary entry as shown to the user. */
export interface Entry {
  headword: string;
  /** Other written forms (e.g. traditional). */
  variants: string[];
  reading: string;
  segments: ReadingSegment[];
  senses: string[];
  frequency?: number;
}

/** Everything language-specific. The core only talks to packs through this. */
export interface LanguagePack {
  id: string;
  name: string;
  /** BCP 47 tag, e.g. "zh". */
  bcp47: string;
  /** Load data. Idempotent. */
  load(): Promise<void>;
  /** Split text into tokens covering it completely, in order. */
  segment(text: string): Token[];
  /** The status key for a surface form. */
  normalize(surface: string): string;
  /** Entries for a surface form, best first; falls back to the longest dictionary prefix. */
  lookup(surface: string): Entry[];
  /** Preferred reading for a word, for ruby and reading colours. */
  readingOf?(key: string): ReadingSegment[] | null;
  /** The reading for the word as written on the page, when it differs from its key's (an inflected
   *  form: 食べました under 食べる). Segments cover the surface exactly. Preferred over readingOf. */
  readingOfSurface?(surface: string, key: string): ReadingSegment[] | null;
  /** Words ranked lo..hi by how common they are, in the dictionary's own ranking (for word lists). */
  ranked?(lo: number, hi: number): string[];
  /** Text as the translation engine should get it (e.g. one script where the language has two), and the
   *  engine's language code for it. */
  forTranslation?(text: string): string;
  translateAs?: string;
  /** Words the user studies (e.g. from Anki) that the segmenter should keep whole. */
  addWords?(words: string[]): void;
}
