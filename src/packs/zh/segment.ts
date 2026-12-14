import type { Token } from "../../core/types";
import type { ZhDictionary } from "./dictionary";

const HAN = /\p{Script=Han}/u;
const MAX_WORD = 16;

/**
 * jieba-style segmentation: within each run of Han characters, the split whose
 * dictionary words have the highest product of probabilities (ties: longer
 * words). Everything else becomes non-word tokens, one per run.
 */
export function segmentZh(dict: ZhDictionary, text: string): Token[] {
  const out: Token[] = [];
  const chars = Array.from(text);
  // UTF-16 offset of each code point
  const offs: number[] = new Array(chars.length + 1);
  offs[0] = 0;
  for (let i = 0; i < chars.length; i++) offs[i + 1] = offs[i] + chars[i].length;

  let i = 0;
  while (i < chars.length) {
    const han = HAN.test(chars[i]);
    let j = i + 1;
    while (j < chars.length && HAN.test(chars[j]) === han) j++;
    if (han) segmentRun(dict, chars, i, j, offs, out);
    else out.push({ start: offs[i], end: offs[j], key: null });
    i = j;
  }
  return out;
}

function segmentRun(dict: ZhDictionary, chars: string[], from: number, to: number, offs: number[], out: Token[]) {
  const n = to - from;
  const logTotal = Math.log(dict.total);
  const maxLen = Math.min(dict.maxLen, MAX_WORD);
  const score = new Float64Array(n + 1);
  const next = new Int32Array(n + 1);
  for (let i = n - 1; i >= 0; i--) {
    let best = -Infinity, bestEnd = i + 1;
    let word = "";
    for (let k = i; k < Math.min(n, i + maxLen); k++) {
      word += chars[from + k];
      const simp = k === i ? (dict.toSimp(word) ?? word) : dict.toSimp(word);
      if (simp === null) continue;
      const s = Math.log(Math.max(dict.freq(simp), 1)) - logTotal + score[k + 1];
      if (s >= best) { best = s; bestEnd = k + 1; }
    }
    score[i] = best;
    next[i] = bestEnd;
  }
  for (let i = 0; i < n; i = next[i]) {
    const word = chars.slice(from + i, from + next[i]).join("");
    out.push({ start: offs[from + i], end: offs[from + next[i]], key: dict.toSimp(word) ?? word });
  }
}
