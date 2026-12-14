/** The sentence around [start, end) in text (at most ~120 characters). */
export function sentenceAround(text: string, start: number, end: number): string {
  const END = /[。！？!?\n]|\.(\s|$)/g;
  let from = 0;
  for (const m of text.slice(0, start).matchAll(END)) from = m.index! + m[0].length;
  END.lastIndex = 0;
  const m = END.exec(text.slice(end));
  const to = m ? end + m.index + (m[0].trim() ? m[0].trim().length : 0) : text.length;
  let s = text.slice(Math.max(from, start - 60), Math.min(to, end + 60)).trim();
  if (!s) s = text.slice(start, end);
  return s;
}
