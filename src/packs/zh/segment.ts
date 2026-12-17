import type { Token } from "../../core/types";
import type { ZhDictionary } from "./dictionary";

const HAN = /\p{Script=Han}/u;
const MAX_WORD = 16;

/**
 * jieba-style segmentation: within each run of Han characters, the split whose
 * dictionary words have the highest product of probabilities (ties: longer
 * words). Everything else becomes non-word tokens, one per run.
 *
 * A verb doubled with 一 or 了 between (说一说, 看了看: "have a little talk", "took a look") is one word, as
 * likely as the verb and keyed as it: the dictionary doesn't list these, and without them a word like 要说
 * would take the 说 away (我们要说一说 → 我们 / 要 / 说一说, not 我们 / 要说 / 一 / 说).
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
  /** Where a doubled verb starts: its key (the verb's simplified form). */
  const doubled = new Map<number, string>();
  for (let i = n - 1; i >= 0; i--) {
    let best = -Infinity, bestEnd = i + 1, bestDoubled: string | null = null;
    let word = "";
    for (let k = i; k < Math.min(n, i + maxLen); k++) {
      word += chars[from + k];
      const simp = k === i ? (dict.toSimp(word) ?? word) : dict.toSimp(word);
      if (simp === null) continue;
      const s = Math.log(Math.max(dict.freq(simp), 1)) - logTotal + score[k + 1];
      if (s >= best) { best = s; bestEnd = k + 1; bestDoubled = null; }
    }
    // A一A, A了A with A a dictionary word (not 一 or 了 itself)
    const a = chars[from + i];
    if (i + 2 < n && (chars[from + i + 1] === "一" || chars[from + i + 1] === "了") && chars[from + i + 2] === a && a !== "一" && a !== "了") {
      const simp = dict.toSimp(a);
      if (simp !== null) {
        const s = Math.log(Math.max(dict.freq(simp), 1)) - logTotal + score[i + 3];
        if (s >= best) { best = s; bestEnd = i + 3; bestDoubled = simp; }
      }
    }
    score[i] = best;
    next[i] = bestEnd;
    if (bestDoubled !== null) doubled.set(i, bestDoubled);
  }
  for (let i = 0; i < n; i = next[i]) {
    const word = chars.slice(from + i, from + next[i]).join("");
    out.push({ start: offs[from + i], end: offs[from + next[i]], key: doubled.get(i) ?? dict.toSimp(word) ?? word });
  }
}
