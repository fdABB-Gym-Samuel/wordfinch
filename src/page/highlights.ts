import type { AnalyzedToken } from "../core/messages";
import type { Settings } from "../core/settings";
import { STATUSES, type Status } from "../core/types";

const name = (s: Status) => `glean-${s}`;

/** Status underlines as CSS Custom Highlights: no changes to the page's DOM. */
export class HighlightLayer {
  private highlights = new Map<Status, Highlight>();
  private ranges = new Map<Text, { range: Range; status: Status }[]>();
  private style: HTMLStyleElement;
  readonly supported = typeof CSS !== "undefined" && "highlights" in CSS;

  constructor(private settings: Settings) {
    this.style = document.createElement("style");
    this.style.dataset.gleanUi = "";
    if (!this.supported) {
      console.warn("glean: this browser has no CSS Custom Highlight API; underlines are off");
      return;
    }
    for (const s of STATUSES) {
      const h = new Highlight();
      this.highlights.set(s, h);
      CSS.highlights.set(name(s), h);
    }
    this.restyle(settings);
    (document.head ?? document.documentElement).append(this.style);
  }

  restyle(settings: Settings): void {
    this.settings = settings;
    this.style.textContent = STATUSES.map((s) => {
      const c = settings.statusColors[s];
      return c ? `::highlight(${name(s)}) { text-decoration: underline 2px ${c}; text-underline-offset: 4px; text-decoration-skip-ink: none; }` : "";
    }).join("\n");
  }

  /** Replace the node's underlines with ones for these tokens. */
  paint(node: Text, tokens: AnalyzedToken[]): void {
    if (!this.supported) return;
    this.forget(node);
    const list: { range: Range; status: Status }[] = [];
    for (const t of tokens) {
      if (t.key === null) continue;
      const range = document.createRange();
      range.setStart(node, t.start);
      range.setEnd(node, t.end);
      this.highlights.get(t.status)!.add(range);
      list.push({ range, status: t.status });
    }
    this.ranges.set(node, list);
  }

  forget(node: Text): void {
    const list = this.ranges.get(node);
    if (!list) return;
    for (const { range, status } of list) this.highlights.get(status)!.delete(range);
    this.ranges.delete(node);
  }

  /** Drop the underlines of nodes no longer in the document. */
  prune(): void {
    for (const node of this.ranges.keys()) if (!node.isConnected) this.forget(node);
  }

  clear(): void {
    for (const h of this.highlights.values()) h.clear();
    this.ranges.clear();
  }

  destroy(): void {
    this.clear();
    for (const s of STATUSES) CSS.highlights?.delete(name(s));
    this.style.remove();
  }
}
