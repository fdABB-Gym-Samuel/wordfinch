import type { AnalyzedToken } from "../core/messages";

export interface Hit { node: Text; token: AnalyzedToken; rect: DOMRect }

function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  const d = document as Document & {
    caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?(x: number, y: number): Range | null;
  };
  if (d.caretPositionFromPoint) {
    const p = d.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  const r = d.caretRangeFromPoint?.(x, y);
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}

/** The word under a point, if it is one glean analysed. */
export function hitTest(x: number, y: number, tokensOf: (n: Text) => AnalyzedToken[] | undefined): Hit | null {
  const caret = caretAt(x, y);
  if (!caret || caret.node.nodeType !== Node.TEXT_NODE) return null;
  const node = caret.node as Text;
  const tokens = tokensOf(node);
  if (!tokens) return null;
  for (const token of tokens) {
    if (token.key === null || token.end < caret.offset - 1 || token.start > caret.offset) continue;
    const range = document.createRange();
    range.setStart(node, token.start);
    range.setEnd(node, token.end);
    for (const rect of range.getClientRects()) {
      if (x >= rect.left - 1 && x <= rect.right + 1 && y >= rect.top - 1 && y <= rect.bottom + 1) return { node, token, rect };
    }
  }
  return null;
}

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
