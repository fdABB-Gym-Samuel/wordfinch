/** A piece of a word with its reading, e.g. one character and its pinyin. */
export interface ReadingSegment {
  text: string;
  reading: string;
  /** 0 = no class; 1..5 = pack-defined class (e.g. tones), coloured by settings. */
  cls: number;
}
