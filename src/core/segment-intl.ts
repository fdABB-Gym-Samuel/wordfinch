import type { Token } from "./types";

const segmenters = new Map<string, Intl.Segmenter>();

/** Default segmenter for any language: Intl.Segmenter word boundaries; runs of non-words are merged. */
export function intlSegment(bcp47: string, text: string): Token[] {
  let seg = segmenters.get(bcp47);
  if (!seg) segmenters.set(bcp47, (seg = new Intl.Segmenter(bcp47, { granularity: "word" })));
  const out: Token[] = [];
  for (const s of seg.segment(text)) {
    const start = s.index, end = s.index + s.segment.length;
    if (s.isWordLike) out.push({ start, end, key: s.segment.toLocaleLowerCase(bcp47) });
    else if (out.length && out[out.length - 1].key === null) out[out.length - 1].end = end;
    else out.push({ start, end, key: null });
  }
  return out;
}
