import type { AnalyzedToken } from "../core/messages";
import type { Status } from "../core/types";

export const RUBY_ATTR = "data-glean-ruby";

interface Record { original: Text; inserted: Node[] }

/** Readings above words, as <ruby> markup that can be taken out again exactly. */
export class RubyLayer {
  private records: Record[] = [];
  private rubies = new Map<HTMLElement, { record: Record; key: string }>();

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
    const made: [HTMLElement, string][] = [];
    for (const t of wanted) {
      if (t.start > at) frag.append(node.data.slice(at, t.start));
      const ruby = document.createElement("ruby");
      ruby.setAttribute(RUBY_ATTR, "");
      const rt = document.createElement("rt");
      rt.textContent = t.segments!.map((s) => s.reading).join("");
      ruby.append(node.data.slice(t.start, t.end), rt);
      frag.append(ruby);
      made.push([ruby, t.key!]);
      at = t.end;
    }
    if (at < node.data.length) frag.append(node.data.slice(at));
    const inserted = Array.from(frag.childNodes);
    node.replaceWith(frag);
    const record = { original: node, inserted };
    this.records.push(record);
    for (const [ruby, key] of made) this.rubies.set(ruby, { record, key });
    return true;
  }

  /**
   * Take the ruby off words whose new status no longer gets it. Everything else stays as it is.
   * Returns each unwrapped word's new text node and the ruby's old base text node.
   */
  update(changes: { [key: string]: Status }, mode: "unknown" | "all"): { node: Text; from: Text }[] {
    const out: { node: Text; from: Text }[] = [];
    for (const [ruby, { record, key }] of this.rubies) {
      if (!(key in changes) || mode === "all" || changes[key] === "unknown") continue;
      this.rubies.delete(ruby);
      const base = ruby.firstChild;
      if (!ruby.isConnected || !(base instanceof Text)) continue;
      const node = document.createTextNode(base.data);
      ruby.replaceWith(node);
      const i = record.inserted.indexOf(ruby);
      if (i >= 0) record.inserted[i] = node;   // so restoreAll can still put the original back
      out.push({ node, from: base });
    }
    return out;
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
    this.rubies.clear();
  }
}
