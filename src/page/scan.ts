// Finds the text nodes wordfinch may read: visible ones first, the rest when the
// page is idle, and new or changed ones as the page updates.

const SKIP = "input, textarea, select, script, style, noscript, template, svg, rt, rp, wordfinch-word, [contenteditable]:not([contenteditable='false']), [data-wordfinch-ui]";
const SKIP_CODE = ", code, pre, kbd, samp";
const CHUNK = 200;

export interface ScannerOptions {
  skipCode: boolean;
  /** Called with batches of eligible text nodes (possibly ones seen before, when their text changed). */
  onNodes(nodes: Text[]): void;
  /** Text nodes taken out of the page. */
  onRemoved(nodes: Text[]): void;
  /** Nodes to leave alone (wordfinch's own). */
  ignore(node: Node): boolean;
}

const idle: (cb: () => void) => void = typeof requestIdleCallback === "function"
  ? (cb) => requestIdleCallback(cb, { timeout: 500 })
  : (cb) => setTimeout(cb, 16);

export class Scanner {
  private selector: string;
  private pending = new Set<Text>();
  private visible = new Set<Text>();
  private byParent = new WeakMap<Element, Text[]>();
  private io: IntersectionObserver;
  private mo: MutationObserver;
  private scheduled = false;
  private stopped = false;

  constructor(private root: Node, private opts: ScannerOptions) {
    this.selector = SKIP + (opts.skipCode ? SKIP_CODE : "");
    this.io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        for (const t of this.byParent.get(e.target) ?? []) if (this.pending.has(t)) this.visible.add(t);
        this.io.unobserve(e.target);
      }
      this.schedule();
    }, { rootMargin: "200px" });
    this.mo = new MutationObserver((records) => {
      const removed: Text[] = [];
      for (const r of records) {
        if (r.type === "characterData") this.add(r.target);
        else {
          for (const n of r.addedNodes) this.collect(n);
          for (const n of r.removedNodes) if (n instanceof Text && !n.isConnected) removed.push(n);
        }
      }
      if (removed.length) this.opts.onRemoved(removed);
      this.schedule();
    });
  }

  /** Whether wordfinch may read this text node. */
  eligible(node: Text): boolean {
    const parent = node.parentElement;
    if (!parent || !node.isConnected || !/\S/.test(node.data) || this.opts.ignore(node)) return false;
    if (parent.isContentEditable) return false;
    return parent.closest(this.selector) === null;
  }

  start(): void {
    this.collect(this.root);
    this.mo.observe(this.root, { childList: true, subtree: true, characterData: true });
    this.schedule();
  }

  stop(): void {
    this.stopped = true;
    this.io.disconnect();
    this.mo.disconnect();
    this.pending.clear();
    this.visible.clear();
  }

  /** Queue a text node again (e.g. after its tokens went stale). */
  requeue(node: Text): void {
    this.add(node);
    this.schedule();
  }

  private collect(n: Node) {
    if (n.nodeType === Node.TEXT_NODE) { this.add(n); return; }
    if (n.nodeType !== Node.ELEMENT_NODE && n.nodeType !== Node.DOCUMENT_NODE && n.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
    if (n instanceof Element && n.closest(this.selector)) return;
    const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) this.add(t);
  }

  private add(n: Node) {
    if (n.nodeType !== Node.TEXT_NODE) return;
    const t = n as Text;
    if (this.pending.has(t) || !this.eligible(t)) return;
    this.pending.add(t);
    const parent = t.parentElement!;
    const list = this.byParent.get(parent);
    if (list) list.push(t);
    else { this.byParent.set(parent, [t]); this.io.observe(parent); }
  }

  private schedule() {
    if (this.scheduled || this.stopped || this.pending.size === 0) return;
    this.scheduled = true;
    // visible text promptly; the rest in idle time
    const run = () => { this.scheduled = false; this.flush(); };
    if (this.visible.size) setTimeout(run, 0);
    else idle(run);
  }

  private flush() {
    if (this.stopped) return;
    const batch: Text[] = [];
    for (const t of this.visible) {
      if (batch.length >= CHUNK) break;
      this.visible.delete(t);
      if (this.pending.delete(t) && t.isConnected) batch.push(t);
    }
    if (!batch.length) {
      for (const t of this.pending) {
        if (batch.length >= CHUNK) break;
        this.pending.delete(t);
        if (t.isConnected) batch.push(t);
      }
    }
    if (batch.length) this.opts.onNodes(batch);
    this.schedule();
  }
}
