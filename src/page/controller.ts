import { send, type AnalyzedToken } from "../core/messages";
import { computeScore, type Score } from "../core/score";
import type { Settings } from "../core/settings";
import type { Status } from "../core/types";
import { Scanner } from "./scan";
import { WordLayer, WORD_TAG, type WordInfo } from "./words";

const MAX_NODES = 100;
const MAX_CHARS = 20_000;
const MAX_RETRIES = 5;

interface NodeState { text: string; tokens: AnalyzedToken[] }

/** Keeps a page's text analysed and its words marked. */
export class PageController {
  private scanner: Scanner;
  private words: WordLayer;
  /** Analysed page text nodes (the page's own nodes; emptied once wordfinch's word elements stand in for them). */
  private state = new Map<Text, NodeState>();
  private queue: Text[] = [];
  private busy = false;
  private scoreTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private failures = 0;
  // Words are only marked near the viewport: a whole novel chapter as elements would be heavy.
  private near = new Set<Element>();
  private nodesOf = new Map<Element, Set<Text>>();
  private io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) { this.near.delete(e.target); continue; }
      this.near.add(e.target);
      for (const n of [...(this.nodesOf.get(e.target) ?? [])]) this.paint(n);
    }
  }, { rootMargin: "100% 0px" });

  constructor(readonly lang: string, private settings: Settings) {
    this.words = new WordLayer(settings);
    this.scanner = new Scanner(document.body ?? document.documentElement, {
      skipCode: settings.skipCode,
      ignore: (n) => this.words.ours.has(n),
      onNodes: (nodes) => this.onNodes(nodes),
      onRemoved: (nodes) => { for (const n of nodes) this.words.unwrap(n, false); },
    });
  }

  start(): void {
    document.documentElement.dataset.wordfinchLang = this.lang;
    this.scanner.start();
  }

  stop(): void {
    this.stopped = true;
    this.scanner.stop();
    this.io.disconnect();
    this.words.destroy();
    this.state.clear();
    delete document.documentElement.dataset.wordfinchLang;
  }

  updateSettings(settings: Settings): void {
    this.settings = settings;
    this.words.restyle(settings);
  }

  /** The word under an event target, if wordfinch marked it. */
  wordAt(target: EventTarget | null): { el: HTMLElement; info: WordInfo } | null {
    return this.words.wordAt(target);
  }

  /** Use tokens analysed elsewhere for a text node (e.g. a subtitle line analysed ahead of time), so its
   *  words show at once instead of after a round trip. Ignored if the text doesn't match. */
  preset(node: Text, tokens: AnalyzedToken[]): void {
    if (this.stopped || !node.isConnected || this.words.isWrapped(node)) return;
    const end = tokens.length ? tokens[tokens.length - 1].end : 0;
    if (end !== node.data.length) return;
    this.state.set(node, { text: node.data, tokens: tokens.map((t) => ({ ...t })) });
    this.track(node);
    this.words.wrap(node, this.state.get(node)!.tokens);   // now: it's on screen (a subtitle line), no need to wait to see
  }

  /** Whether a text node is part of text wordfinch has read (for selections). */
  owns(node: Node): boolean {
    return (node instanceof Text && (this.state.has(node) || this.words.ours.has(node))) || !!node.parentElement?.closest(WORD_TAG);
  }

  /** A word's status as last seen on this page ("unknown" if it isn't on the page). */
  statusOf(key: string): Status {
    for (const s of this.state.values()) for (const t of s.tokens) if (t.key === key) return t.status;
    return "unknown";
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

  applyChanges(changes: Record<string, Status>): void {
    for (const [node, s] of this.state) {
      if (!node.isConnected) { this.state.delete(node); continue; }
      if (this.words.isWrapped(node)) continue;   // its tokens are shared with the word elements
      for (const t of s.tokens) if (t.key !== null && t.key in changes) t.status = changes[t.key];
    }
    this.words.setStatus(changes);
    this.scheduleScore();
  }

  score(): Score {
    const tokens: AnalyzedToken[] = [];
    for (const [, s] of this.visibleState()) tokens.push(...s.tokens);
    return computeScore(tokens);
  }

  private onNodes(nodes: Text[]) {
    for (const n of nodes) {
      // the page put new text into a node wordfinch had stood in for: drop wordfinch's copy, read it again
      if (this.words.isWrapped(n)) this.words.unwrap(n, false);
      this.state.delete(n);
    }
    this.queue.push(...nodes);
    this.pump();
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
          if (!n.isConnected || this.words.isWrapped(n)) continue;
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
          console.warn(`wordfinch: analyse failed (attempt ${this.failures})`, e);
          if (this.failures > MAX_RETRIES) { this.failures = 0; continue; }
          this.queue.unshift(...batch);
          await new Promise((r) => setTimeout(r, 250 * 2 ** (this.failures - 1)));
          continue;
        }
        if (this.stopped) return;
        batch.forEach((node, i) => {
          if (!node.isConnected || this.words.isWrapped(node)) return;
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
    if (!s || this.words.isWrapped(node) || !node.parentElement || !this.near.has(node.parentElement)) return;
    if (s.text !== node.data) { this.scanner.requeue(node); return; }   // changed since it was analysed
    this.words.wrap(node, s.tokens);
  }

  private prune() {
    for (const node of this.state.keys()) if (!node.isConnected) this.state.delete(node);
    for (const [el, nodes] of this.nodesOf) {
      for (const n of nodes) if (!n.isConnected || n.parentElement !== el) nodes.delete(n);
      if (!nodes.size) { this.nodesOf.delete(el); this.near.delete(el); this.io.unobserve(el); }
    }
    this.words.prune();
  }

  private scheduleScore() {
    if (this.scoreTimer) return;
    this.scoreTimer = setTimeout(() => {
      this.scoreTimer = null;
      if (!this.stopped) send({ type: "score", score: this.score() }).catch(() => {});
    }, 1000);
  }
}
