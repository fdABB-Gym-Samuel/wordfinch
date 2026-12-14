import type { AnalyzedToken } from "../core/messages";

export const RUBY_ATTR = "data-glean-ruby";

interface Record { original: Text; inserted: Node[] }

/** Readings above words, as <ruby> markup that can be taken out again exactly. */
export class RubyLayer {
  private records: Record[] = [];

  get active(): boolean {
    return this.records.length > 0;
  }

  /** Replace node with ruby markup for the qualifying words. Returns whether the node was replaced. */
  apply(node: Text, tokens: AnalyzedToken[], mode: "unknown" | "all"): boolean {
    if (!node.isConnected || node.parentElement?.closest(`[${RUBY_ATTR}], ruby`)) return false;
    const wanted = tokens.filter((t) => t.key !== null && t.segments?.length && (mode === "all" || t.status === "unknown"));
    if (!wanted.length) return false;
    const frag = document.createDocumentFragment();
    let at = 0;
    for (const t of wanted) {
      if (t.start > at) frag.append(node.data.slice(at, t.start));
      const ruby = document.createElement("ruby");
      ruby.setAttribute(RUBY_ATTR, "");
      const rt = document.createElement("rt");
      rt.textContent = t.segments!.map((s) => s.reading).join("");
      ruby.append(node.data.slice(t.start, t.end), rt);
      frag.append(ruby);
      at = t.end;
    }
    if (at < node.data.length) frag.append(node.data.slice(at));
    const inserted = Array.from(frag.childNodes);
    node.replaceWith(frag);
    this.records.push({ original: node, inserted });
    return true;
  }

  /** Put every original text node back (newest first, so nested replacements unwind). */
  restoreAll(): void {
    for (let i = this.records.length - 1; i >= 0; i--) {
      const { original, inserted } = this.records[i];
      const first = inserted.find((n) => n.isConnected);
      if (!first || !inserted.every((n) => n.isConnected)) continue;   // the page replaced it meanwhile
      first.parentNode!.insertBefore(original, first);
      for (const n of inserted) (n as ChildNode).remove();
    }
    this.records = [];
  }
}
