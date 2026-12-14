import type { AnalyzedToken } from "../core/messages";
import type { Settings } from "../core/settings";
import { STATUSES } from "../core/types";

const CLASSES = [1, 2, 3, 4, 5];
const NAMES = [...STATUSES.map((s) => `glean-${s}`), ...CLASSES.map((c) => `glean-class-${c}`)];

type Painted = { range: Range; name: string }[];

/** Status underlines and reading colours as CSS Custom Highlights: no changes to the page's DOM. */
export class HighlightLayer {
  private highlights = new Map<string, Highlight>();
  private painted = new Map<Text, Painted>();
  private hover: Painted = [];
  private style: HTMLStyleElement;
  readonly supported = typeof CSS !== "undefined" && "highlights" in CSS;

  constructor(private settings: Settings) {
    this.style = document.createElement("style");
    this.style.dataset.gleanUi = "";
    if (!this.supported) {
      console.warn("glean: this browser has no CSS Custom Highlight API; underlines are off");
      return;
    }
    for (const n of NAMES) {
      const h = new Highlight();
      this.highlights.set(n, h);
      CSS.highlights.set(n, h);
    }
    this.restyle(settings);
    (document.head ?? document.documentElement).append(this.style);
  }

  restyle(settings: Settings): void {
    this.settings = settings;
    const rules = STATUSES.map((s) => {
      const c = settings.statusColors[s];
      return c ? `::highlight(glean-${s}) { text-decoration: underline 2px ${c}; text-underline-offset: 4px; text-decoration-skip-ink: none; }` : "";
    });
    CLASSES.forEach((c) => rules.push(`::highlight(glean-class-${c}) { color: ${settings.readings.classColors[c - 1]}; }`));
    this.style.textContent = rules.join("\n");
  }

  /** Replace the node's highlights with ones for these tokens. */
  paint(node: Text, tokens: AnalyzedToken[]): void {
    if (!this.supported) return;
    this.forget(node);
    const list: Painted = [];
    const classes = this.settings.readings.colors === "always";
    for (const t of tokens) {
      if (t.key === null) continue;
      list.push(this.add(node, t.start, t.end, `glean-${t.status}`));
      if (classes) this.addClasses(node, t, list);
    }
    this.painted.set(node, list);
  }

  /** Reading colours for one hovered word (colours mode "hover"); null clears. */
  setHover(node: Text | null, token: AnalyzedToken | null): void {
    for (const p of this.hover) this.highlights.get(p.name)!.delete(p.range);
    this.hover = [];
    if (node && token && this.supported) this.addClasses(node, token, this.hover);
  }

  forget(node: Text): void {
    const list = this.painted.get(node);
    if (!list) return;
    for (const p of list) this.highlights.get(p.name)!.delete(p.range);
    this.painted.delete(node);
  }

  /** Drop the highlights of nodes no longer in the document. */
  prune(): void {
    for (const node of this.painted.keys()) if (!node.isConnected) this.forget(node);
  }

  clear(): void {
    for (const h of this.highlights.values()) h.clear();
    this.painted.clear();
    this.hover = [];
  }

  destroy(): void {
    this.clear();
    for (const n of NAMES) CSS.highlights?.delete(n);
    this.style.remove();
  }

  private add(node: Text, start: number, end: number, name: string) {
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    this.highlights.get(name)!.add(range);
    return { range, name };
  }

  private addClasses(node: Text, t: AnalyzedToken, into: Painted) {
    if (!t.segments) return;
    let at = t.start;
    for (const s of t.segments) {
      const end = Math.min(t.end, at + s.text.length);
      if (s.cls >= 1 && s.cls <= 5 && end > at) into.push(this.add(node, at, end, `glean-class-${s.cls}`));
      at = end;
    }
  }
}
