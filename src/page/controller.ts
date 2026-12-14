import { send, type AnalyzedToken } from "../core/messages";
import { computeScore, type Score } from "../core/score";
import type { Settings } from "../core/settings";
import type { Status } from "../core/types";
import { HighlightLayer } from "./highlights";
import { hitTest } from "./hit";
import { RubyLayer } from "./ruby";
import { Scanner } from "./scan";

const MAX_NODES = 100;
const MAX_CHARS = 20_000;
const MAX_RETRIES = 5;

interface NodeState { text: string; tokens: AnalyzedToken[] }

/** Keeps a page's text analysed and painted. */
export class PageController {
  private scanner: Scanner;
  private layer: HighlightLayer;
  private ruby = new RubyLayer();
  private abort = new AbortController();
  private hoverFrame = 0;
  private state = new Map<Text, NodeState>();
  private queue: Text[] = [];
  private busy = false;
  private scoreTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private failures = 0;
  // Only text near the viewport is painted: highlight cost grows with every registered range.
  private near = new Set<Element>();
  private nodesOf = new Map<Element, Set<Text>>();
  private io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const nodes = this.nodesOf.get(e.target);
      if (e.isIntersecting) {
        this.near.add(e.target);
        for (const n of [...(nodes ?? [])]) this.paint(n);
      } else {
        this.near.delete(e.target);
        for (const n of nodes ?? []) this.layer.forget(n);
      }
    }
  }, { rootMargin: "100% 0px" });

  constructor(readonly lang: string, private settings: Settings) {
    this.layer = new HighlightLayer(settings);
    this.scanner = new Scanner(document.body ?? document.documentElement, {
      skipCode: settings.skipCode,
      onNodes: (nodes) => { this.queue.push(...nodes); this.pump(); },
    });
  }

  start(): void {
    document.documentElement.dataset.gleanLang = this.lang;
    this.scanner.start();
    addEventListener("pointermove", (e) => {
      if (this.settings.readings.colors !== "hover") return;
      cancelAnimationFrame(this.hoverFrame);
      const { clientX: x, clientY: y } = e;
      this.hoverFrame = requestAnimationFrame(() => {
        const hit = hitTest(x, y, (n) => this.tokensOf(n));
        this.layer.setHover(hit?.node ?? null, hit?.token ?? null);
      });
    }, { passive: true, signal: this.abort.signal });
  }

  stop(): void {
    this.stopped = true;
    this.abort.abort();
    this.ruby.restoreAll();
    this.scanner.stop();
    this.io.disconnect();
    this.layer.destroy();
    this.state.clear();
    delete document.documentElement.dataset.gleanLang;
  }

  updateSettings(settings: Settings): void {
    const old = this.settings;
    this.settings = settings;
    this.layer.restyle(settings);
    if (old.readings.colors !== settings.readings.colors) this.layer.setHover(null, null);
    if (old.readings.ruby !== settings.readings.ruby) this.ruby.restoreAll();   // restored text comes back through the scanner
    if (old.readings.colors !== settings.readings.colors || old.readings.ruby !== settings.readings.ruby) this.repaintAll();
  }

  private repaintAll() {
    for (const node of [...this.state.keys()]) this.paint(node);
  }

  tokensOf(node: Text): AnalyzedToken[] | undefined {
    const s = this.state.get(node);
    return s && s.text === node.data ? s.tokens : undefined;
  }

  /** Analysed text the user can see (not in hidden menus, closed dialogs, …), scrolled into view or not. */
  private *visibleState(): Iterable<[Text, NodeState]> {
    const seen = new Map<Element, boolean>();
    for (const [node, s] of this.state) {
      const parent = node.parentElement;
      if (!node.isConnected || !parent) continue;
      let visible = seen.get(parent);
      if (visible === undefined) {
        visible = typeof parent.checkVisibility === "function" ? parent.checkVisibility({ visibilityProperty: true }) : true;
        seen.set(parent, visible);
      }
      if (visible) yield [node, s];
    }
  }

  /** Keys of all visible words on the page (optionally only those with a status). */
  allKeys(status?: Status): string[] {
    const keys = new Set<string>();
    for (const [, s] of this.visibleState()) {
      for (const t of s.tokens) if (t.key !== null && (!status || t.status === status)) keys.add(t.key);
    }
    return [...keys];
  }

  /** A word's status as last seen on this page ("unknown" if it isn't on the page). */
  statusOf(key: string): Status {
    for (const s of this.state.values()) for (const t of s.tokens) if (t.key === key) return t.status;
    return "unknown";
  }

  applyChanges(changes: Record<string, Status>): void {
    const mode = this.settings.readings.ruby;
    if (mode !== "off") {
      // words that lose their ruby become plain text again; they keep their analysis, so no gap
      for (const { node, from } of this.ruby.update(changes, mode)) {
        const s = this.state.get(from);
        this.state.delete(from);
        this.layer.forget(from);
        if (s && s.text === node.data) {
          this.state.set(node, { text: s.text, tokens: s.tokens.map((t) => ({ ...t })) });
          this.track(node);
        }
      }
    }
    for (const [node, s] of this.state) {
      if (!node.isConnected) { this.state.delete(node); this.layer.forget(node); continue; }
      let changed = false;
      for (const t of s.tokens) {
        if (t.key !== null && t.key in changes && t.status !== changes[t.key]) { t.status = changes[t.key]; changed = true; }
      }
      if (changed) this.paint(node);
    }
    this.scheduleScore();
  }

  score(): Score {
    const tokens: AnalyzedToken[] = [];
    for (const [, s] of this.visibleState()) tokens.push(...s.tokens);
    return computeScore(tokens);
  }

  private async pump() {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      while (this.queue.length && !this.stopped) {
        const batch: Text[] = [];
        let chars = 0;
        while (this.queue.length && batch.length < MAX_NODES && chars < MAX_CHARS) {
          const n = this.queue.shift()!;
          if (!n.isConnected) continue;
          batch.push(n);
          chars += n.data.length;
        }
        if (!batch.length) break;
        const texts = batch.map((n) => n.data);
        let result: AnalyzedToken[][];
        try {
          result = await send({ type: "analyze", lang: this.lang, texts });
          this.failures = 0;
        } catch (e) {
          // e.g. the background was restarting: try the same text again, a bit later each time
          this.failures++;
          console.warn(`glean: analyse failed (attempt ${this.failures})`, e);
          if (this.failures > MAX_RETRIES) { this.failures = 0; continue; }
          this.queue.unshift(...batch);
          await new Promise((r) => setTimeout(r, 250 * 2 ** (this.failures - 1)));
          continue;
        }
        if (this.stopped) return;
        batch.forEach((node, i) => {
          if (!node.isConnected) return;
          if (node.data !== texts[i]) { this.scanner.requeue(node); return; }   // changed meanwhile
          this.state.set(node, { text: texts[i], tokens: result[i] });
          this.track(node);
          this.paint(node);
        });
        this.prune();
        this.scheduleScore();
        await new Promise((r) => setTimeout(r, 0));   // let the page breathe between batches
      }
    } finally {
      this.busy = false;
    }
  }

  private track(node: Text) {
    const parent = node.parentElement!;
    let set = this.nodesOf.get(parent);
    if (!set) { this.nodesOf.set(parent, (set = new Set())); this.io.observe(parent); }
    set.add(node);
  }

  private paint(node: Text) {
    const s = this.state.get(node);
    if (!s || !node.parentElement || !this.near.has(node.parentElement)) return;
    if (s.text !== node.data) {   // changed since it was analysed: old offsets don't fit
      this.layer.forget(node);
      this.scanner.requeue(node);
      return;
    }
    const mode = this.settings.readings.ruby;
    if (mode !== "off" && this.ruby.apply(node, s.tokens, mode)) {
      // replaced by ruby markup: its new text nodes arrive through the scanner
      this.state.delete(node);
      this.layer.forget(node);
      return;
    }
    this.layer.paint(node, s.tokens);
  }

  private prune() {
    for (const node of this.state.keys()) if (!node.isConnected) this.state.delete(node);
    for (const [el, nodes] of this.nodesOf) {
      for (const n of nodes) if (!n.isConnected || n.parentElement !== el) nodes.delete(n);
      if (!nodes.size) { this.nodesOf.delete(el); this.near.delete(el); this.io.unobserve(el); }
    }
    this.layer.prune();
  }

  private scheduleScore() {
    if (this.scoreTimer) return;
    this.scoreTimer = setTimeout(() => {
      this.scoreTimer = null;
      if (!this.stopped) send({ type: "score", score: this.score() }).catch(() => {});
    }, 1000);
  }
}
