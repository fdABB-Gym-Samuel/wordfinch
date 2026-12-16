// Words on the page as elements: <wordfinch-word data-wordfinch-key data-wordfinch-status>.
//
// Each word gets its own underline (like Migaku), and per-character readings
// and tone colours can live inside it. The page's own text node is kept where
// it was, just emptied, with wordfinch's copy inserted before it. So a page that
// later changes that node (frameworks update text in place) or removes it
// still works: wordfinch sees the change and rebuilds or removes its copy.
import type { AnalyzedToken } from "../core/messages";
import { fontFaces, themeCss, userCss } from "../ui/theme";
import type { Settings } from "../core/settings";
import { STATUSES, type Status } from "../core/types";

export const WORD_TAG = "wordfinch-word";
const CHAR_TAG = "wordfinch-c";

interface Wrapped { original: Text; text: string; tokens: AnalyzedToken[]; inserted: Node[] }
export interface WordInfo { original: Text; text: string; token: AnalyzedToken }

export class WordLayer {
  private wrapped = new Map<Text, Wrapped>();
  private byKey = new Map<string, Set<HTMLElement>>();
  private info = new WeakMap<HTMLElement, WordInfo>();
  /** Text pieces wordfinch inserted between words (the scanner leaves them alone). */
  readonly ours = new WeakSet<Node>();
  private style: HTMLStyleElement;
  /** The person's own CSS: its own element, kept last (keepUserCssLast). */
  private userStyle: HTMLStyleElement;

  constructor(private settings: Settings) {
    this.style = document.createElement("style");
    this.style.dataset.wordfinchUi = "";
    this.userStyle = document.createElement("style");
    this.userStyle.dataset.wordfinchUi = "";
    this.userStyle.dataset.wordfinchUserCss = "";
    this.restyle(settings);
    (document.head ?? document.documentElement).append(this.style, this.userStyle);
  }

  restyle(settings: Settings): void {
    const old = this.settings;
    this.settings = settings;
    // the theme's variables (subtitles use them too), its font, then the underlines, then the person's own CSS
    const rules = [fontFaces((p) => browser.runtime.getURL(p as "/")), themeCss(settings), `${WORD_TAG} { display: inline; }`];
    for (const s of STATUSES) {
      const c = settings.statusColors[s];
      // A 2px line inset by 1px at each end: neighbouring words get separate underlines, and nothing moves.
      // Its colour and width are variables, for custom CSS.
      if (c) rules.push(`${WORD_TAG}[data-wordfinch-status="${s}"] { --wordfinch-underline: ${c}; background: linear-gradient(var(--wordfinch-underline), var(--wordfinch-underline)) no-repeat 1px 100% / calc(100% - 2px) var(--wordfinch-underline-width, 2px); }`);
    }
    const scope = settings.readings.colors === "hover" ? `${WORD_TAG}:hover ` : "";
    if (settings.readings.colors !== "off") {
      settings.readings.classColors.forEach((c, i) => rules.push(`${scope}${CHAR_TAG}[data-c="${i + 1}"] { color: ${c}; }`));
    }
    this.style.textContent = rules.join("\n");
    this.userStyle.textContent = userCss(settings);
    if (old !== settings && (old.readings.ruby !== settings.readings.ruby || old.readings.colors !== settings.readings.colors)) {
      for (const [el, info] of this.allWords()) this.fill(el, info.token);
    }
  }

  isWrapped(node: Text): boolean {
    return this.wrapped.has(node);
  }

  /** Put word elements in place of the node's text. The node must hold exactly `text`. */
  wrap(node: Text, tokens: AnalyzedToken[]): void {
    if (this.wrapped.has(node) || !tokens.some((t) => t.key !== null)) return;
    const text = node.data;
    const frag = document.createDocumentFragment();
    for (const t of tokens) {
      const piece = text.slice(t.start, t.end);
      if (t.key === null) {
        const n = document.createTextNode(piece);
        this.ours.add(n);
        frag.append(n);
        continue;
      }
      const el = document.createElement(WORD_TAG);
      el.dataset.wordfinchKey = t.key;
      el.dataset.wordfinchStatus = t.status;
      this.info.set(el, { original: node, text, token: t });
      this.fill(el, t);
      let set = this.byKey.get(t.key);
      if (!set) this.byKey.set(t.key, (set = new Set()));
      set.add(el);
      frag.append(el);
    }
    const inserted = Array.from(frag.childNodes);
    node.before(frag);
    node.data = "";
    this.wrapped.set(node, { original: node, text, tokens, inserted });
  }

  /** Take wordfinch's copy out again. restoreText puts the text back in the page's node. */
  unwrap(node: Text, restoreText: boolean): void {
    const w = this.wrapped.get(node);
    if (!w) return;
    this.wrapped.delete(node);
    for (const n of w.inserted) {
      if (n instanceof HTMLElement) this.forgetWord(n);
      (n as ChildNode).remove();
    }
    if (restoreText && node.data === "") node.data = w.text;
  }

  /** Apply status changes to the words on the page. */
  setStatus(changes: Record<string, Status>): void {
    for (const [key, status] of Object.entries(changes)) {
      for (const el of this.byKey.get(key) ?? []) {
        const info = this.info.get(el);
        if (!info || info.token.status === status) continue;
        info.token.status = status;
        el.dataset.wordfinchStatus = status;
        if (this.settings.readings.ruby === "unknown") this.fill(el, info.token);
      }
    }
  }

  /** The word element an event target belongs to. */
  wordAt(target: EventTarget | null): { el: HTMLElement; info: WordInfo } | null {
    const el = target instanceof Element ? target.closest<HTMLElement>(WORD_TAG) : null;
    const info = el ? this.info.get(el) : undefined;
    return el && info ? { el, info } : null;
  }

  /** Drop wordfinch's copies of page nodes that are gone. */
  prune(): void {
    for (const node of this.wrapped.keys()) if (!node.isConnected) this.unwrap(node, false);
  }

  destroy(): void {
    for (const node of [...this.wrapped.keys()]) this.unwrap(node, true);
    this.style.remove();
    this.userStyle.remove();
  }

  private *allWords(): Iterable<[HTMLElement, WordInfo]> {
    for (const set of this.byKey.values()) for (const el of set) yield [el, this.info.get(el)!];
  }

  private forgetWord(el: HTMLElement) {
    const info = this.info.get(el);
    if (info?.token.key) this.byKey.get(info.token.key)?.delete(el);
  }

  /** The word's contents: plain text, or characters with tone classes, with readings above if ruby applies. */
  private fill(el: HTMLElement, t: AnalyzedToken) {
    const info = this.info.get(el)!;
    const text = info.text.slice(t.start, t.end);
    const segs = t.segments ?? [];
    const mode = this.settings.readings.ruby;
    const ruby = segs.length > 0 && (mode === "all" || (mode === "unknown" && t.status === "unknown"));
    const colors = this.settings.readings.colors !== "off" && segs.some((s) => s.cls > 0);
    if (!ruby && !colors) { el.replaceChildren(text); return; }
    // the page's own characters (e.g. traditional), not the dictionary form the readings came with: one
    // reading per character (Chinese), or per run when the pieces spell the word (Japanese: 食|べました)
    const chars = Array.from(text);
    const pieces = segs.map((x) => x.text).join("") === text ? segs.map((x) => x.text) : segs.length === chars.length ? chars : [text];
    const parts: Node[] = [];
    segs.slice(0, pieces.length).forEach((s, i) => {
      let base: Node = document.createTextNode(pieces.length === 1 ? text : pieces[i]);
      if (colors && s.cls > 0) {
        const c = document.createElement(CHAR_TAG);
        c.dataset.c = String(s.cls);
        c.append(base);
        base = c;
      }
      parts.push(base);
      if (ruby) {
        const rt = document.createElement("rt");   // empty over kana (Japanese): nothing to read there
        // lower case above the characters (CC-CEDICT capitalises names: Zhōngwén → zhōngwén)
        rt.textContent = (pieces.length === 1 ? segs.map((x) => x.reading).join("") : s.reading).toLowerCase();
        parts.push(rt);
      }
    });
    if (ruby) {
      const r = document.createElement("ruby");
      r.append(...parts);
      el.replaceChildren(r);
    } else el.replaceChildren(...parts);
  }
}
