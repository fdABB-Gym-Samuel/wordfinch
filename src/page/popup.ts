import { mount, unmount } from "svelte";
import type { ContentScriptContext } from "wxt/utils/content-script-context";
import { createShadowRootUi, type ShadowRootContentScriptUi } from "wxt/utils/content-script-ui/shadow-root";
import { send } from "../core/messages";
import { actionOf, POPUP_KEYS, type KeyAction, type Settings } from "../core/settings";
import type { Entry, Status } from "../core/types";
import { PopupState } from "../ui/popup-state.svelte";
import { themeCss, userCss } from "../ui/theme";
import WordPopup from "../ui/WordPopup.svelte";
import type { PageController } from "./controller";
import { sentenceAround } from "./sentence";

const INTERACTIVE = "a, button, label, select, summary, [role=button], [role=link], [onclick]";
/** Status actions (Settings → Keys) → the status they set. */
const STATUS_OF: Partial<Record<KeyAction, Status>> = { unknown: "unknown", learning: "learning", known: "known", track: "tracked", ignore: "ignored" };
const MAX_SELECTION = 20;

/** Whether a key event goes to an editor (input, textarea, select, contenteditable), looking into shadow roots. */
function typingIn(e: Event): boolean {
  const t = e.composedPath()[0];
  return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

/** The dictionary popup and the input that opens it. */
export class PopupController {
  private state = new PopupState();
  private ui: ShadowRootContentScriptUi<ReturnType<typeof mount>> | null = null;
  private themeStyle: HTMLStyleElement | null = null;
  private userStyle: HTMLStyleElement | null = null;
  private last = { x: -1, y: -1 };
  private frame = 0;
  private abort = new AbortController();
  private requestId = 0;
  private lastEl: Element | null = null;
  /** Called when the popup opens on a word element (null for a selection) and when it closes. */
  onOpen: (el: Element | null) => void = () => {};
  onClose: () => void = () => {};
  /** Whether a click that opened the popup on this element is Wordfinch's alone (the page would act on it, e.g.
   *  a lyric line that jumps the song there). */
  swallowClick: (target: EventTarget | null) => boolean = () => false;
  /** Extra card content for the word the popup is on (e.g. a video's line, screenshot and audio). */
  cardExtras: (el: Element | null) => Promise<{ sentence: string; translation: string; url: string; title: string;
    media: { field: string; name: string; data: string }[] } | null> = async () => null;

  constructor(private ctx: ContentScriptContext, private page: PageController, private settings: Settings) {
    this.state.onStatus = (s) => this.setStatus(s);
    this.state.onSave = () => this.saveCard();
    this.state.onExplain = () => this.explain();
    this.state.onClose = () => this.close();
  }

  async start(): Promise<void> {
    this.ui = await createShadowRootUi(this.ctx, {
      name: "wordfinch-ui",
      position: "overlay",
      anchor: "html",
      append: "last",
      onMount: (container, shadow, host) => {
        host.dataset.wordfinchUi = "";
        this.themeStyle = document.createElement("style");
        shadow.prepend(this.themeStyle);
        this.userStyle = document.createElement("style");
        this.userStyle.dataset.wordfinchUserCss = "";
        shadow.append(this.userStyle);
        return mount(WordPopup, { target: container, props: { popup: this.state } });
      },
      onRemove: (app) => { if (app) unmount(app); },
    });
    this.ui.mount();
    this.updateSettings(this.settings);

    const opts = { signal: this.abort.signal, capture: true };
    // Only real input counts: a page script must not be able to set statuses by faking events.
    addEventListener("pointermove", (e) => e.isTrusted && this.onMove(e), { ...opts, passive: true });
    addEventListener("keydown", (e) => e.isTrusted && this.onKey(e), opts);
    addEventListener("click", (e) => e.isTrusted && this.onClick(e), opts);
    addEventListener("mouseup", (e) => e.isTrusted && setTimeout(() => this.onSelection(), 0), opts);
    // the page scrolling moves the word away; a list scrolling inside the page (e.g. the transcript) doesn't
    addEventListener("scroll", (e) => { if (e.target === document) this.close(); }, { ...opts, passive: true });
    // in fullscreen only the fullscreen element is drawn: the popup moves in there, and back out after
    document.addEventListener("fullscreenchange", () => {
      const host = this.ui?.shadowHost;
      if (host) (document.fullscreenElement ?? document.documentElement).append(host);
    }, { signal: this.abort.signal });
  }

  destroy(): void {
    this.abort.abort();
    this.ui?.remove();
  }

  updateSettings(settings: Settings): void {
    this.settings = settings;
    this.state.colors = settings.readings.colors;
    this.state.ai = settings.ai.enabled;
    this.state.keys = { ...settings.keys };
    // the theme, then the person's own CSS (after the popup's own styles, so it wins)
    if (this.themeStyle) this.themeStyle.textContent = themeCss(settings);
    if (this.userStyle) this.userStyle.textContent = userCss(settings);
  }

  /** Status changes from anywhere (another tab, the toolbar popup). */
  onChanges(changes: Record<string, Status>): void {
    if (this.state.open && this.state.key in changes) this.state.status = changes[this.state.key];
  }

  close(): void {
    const wasOpen = this.state.open;
    this.state.open = false;
    this.requestId++;
    if (wasOpen) this.onClose();
  }

  private isOwn(target: EventTarget | null): boolean {
    return target instanceof Node && !!this.ui && (this.ui.shadowHost === target || this.ui.shadowHost.contains(target));
  }

  private modifierHeld(e: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean }): boolean {
    switch (this.settings.popup.hoverModifier) {
      case "Shift": return e.shiftKey;
      case "Alt": return e.altKey;
      case "Control": return e.ctrlKey;
      case "none": return true;
      case "off": return false;
    }
  }

  private onMove(e: PointerEvent) {
    this.last = { x: e.clientX, y: e.clientY };
    if (!this.modifierHeld(e) || this.isOwn(e.target)) return;
    cancelAnimationFrame(this.frame);
    const target = e.target;
    this.frame = requestAnimationFrame(() => this.openAt(this.last.x, this.last.y, target, false));
  }

  private onKey(e: KeyboardEvent) {
    // Keys typed into an editor are the user's, wherever it is (also inside a page's shadow DOM).
    if (typingIn(e)) return;
    if (e.key === this.settings.popup.hoverModifier && this.last.x >= 0) {
      this.openAt(this.last.x, this.last.y, document.elementFromPoint(this.last.x, this.last.y), false);
      return;
    }
    if (!this.state.open || e.ctrlKey || e.metaKey || e.altKey) return;
    const action = actionOf(this.settings, e.key, POPUP_KEYS);
    if (e.key === "Escape") this.close();
    else if (action === "save") this.saveCard();
    else if (action === "explain" && this.state.ai) this.explain();
    else if (action && STATUS_OF[action]) this.setStatus(STATUS_OF[action]!);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  private onClick(e: MouseEvent) {
    if (this.isOwn(e.target)) return;
    const wasOpen = this.state.open;
    const sel = getSelection();
    if (sel && !sel.isCollapsed) return;   // a selection: handled on mouseup
    const interactive = e.target instanceof Element && e.target.closest(INTERACTIVE);
    // the word whose popup is open, clicked again: close it (and the click is still Wordfinch's alone)
    const hit = wasOpen && !interactive && this.settings.popup.click ? this.page.wordAt(e.target) : null;
    if (hit && (hit.el === this.lastEl || this.isShownWord(hit))) {
      this.close();
      if (this.swallowClick(e.target)) { e.preventDefault(); e.stopPropagation(); }
      return;
    }
    if (!interactive && this.settings.popup.click && this.openAt(e.clientX, e.clientY, e.target, true)) {
      if (this.swallowClick(e.target)) { e.preventDefault(); e.stopPropagation(); }
      return;
    }
    this.close();
    // On a video, a click that closes the popup is only for that (the player would pause or play).
    if (wasOpen && e.target instanceof Element && e.target.closest("#movie_player, video")) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  /** The word the popup is for, also when its element was redrawn (a status change redraws a subtitle line):
   *  the same word at the same place. */
  private isShownWord(hit: { el: Element; info: { token: { key: string | null } } }): boolean {
    if (hit.info.token.key !== this.state.key) return false;
    const { left, top } = this.state.anchor;
    return Array.from(hit.el.getClientRects()).some((r) => Math.abs(r.left - left) < 2 && Math.abs(r.top - top) < 2);
  }

  private onSelection() {
    const sel = getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const text = sel.toString().trim();
    const node = sel.anchorNode;
    if (!text || Array.from(text).length > MAX_SELECTION || !node || node.nodeType !== Node.TEXT_NODE) return;
    if (!this.page.owns(node)) return;
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    this.lastEl = node.parentElement;
    const source = this.page.wordAt(node.parentElement)?.info.text ?? (node as Text).data;
    const start = Math.max(0, source.indexOf(text));
    const sentence = sentenceAround(source, start, start + text.length);
    const id = ++this.requestId;
    send({ type: "lookup", lang: this.page.lang, text }).then((entries) => {
      if (id !== this.requestId) return;
      const key = entries[0]?.headword ?? text;
      const surface = entries[0] ? Array.from(text).slice(0, Array.from(entries[0].headword).length).join("") : text;
      this.show(surface, key, this.page.statusOf(key), entries, sentence, rect);
    }).catch(() => {});
  }

  /** Open the popup for the word at a point (target: the element there). Returns whether there was one. */
  private openAt(x: number, y: number, target: EventTarget | null, fromClick: boolean): boolean {
    const hit = this.page.wordAt(target);
    if (!hit) return false;
    const rects = Array.from(hit.el.getClientRects());
    const rect = rects.find((r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1) ?? rects[0] ?? hit.el.getBoundingClientRect();
    const { token, text } = hit.info;
    if (!fromClick && this.state.open && this.state.key === token.key && this.state.anchor.top === rect.top) return true;
    const surface = text.slice(token.start, token.end);
    this.lastEl = hit.el;
    const id = ++this.requestId;
    send({ type: "lookup", lang: this.page.lang, text: surface }).then((entries) => {
      if (id !== this.requestId) return;
      this.show(surface, token.key!, token.status, entries, sentenceAround(text, token.start, token.end), rect);
    }).catch(() => {});
    return true;
  }

  private show(surface: string, key: string, status: Status, entries: Entry[], sentence: string, rect: DOMRect) {
    Object.assign(this.state, {
      surface, key, status, entries, sentence, saved: "", explanation: "",
      anchor: { left: rect.left, top: rect.top, bottom: rect.bottom },
      open: true,
    });
    this.onOpen(this.lastEl);
  }

  private async saveCard() {
    if (!this.state.open || this.state.saved) return;
    // the word as it is now: another word may be opened while the line is recorded
    const word = this.state.surface, key = this.state.key, sentence = this.state.sentence, lang = this.page.lang, el = this.lastEl;
    const here = () => this.state.key === key && this.state.surface === word;
    this.state.saved = "Saving…";
    try {
      const extras = await this.cardExtras(el).catch(() => null);
      await send({
        type: "saveCard", lang, word,
        sentence: extras?.sentence ?? sentence, translation: extras?.translation,
        url: extras?.url ?? location.href, title: extras?.title ?? document.title, media: extras?.media,
      });
      if (here()) {
        this.state.saved = "Saved. It goes to Anki with the next sync.";
        this.state.status = "learning";
      }
    } catch (e) {
      if (here()) this.state.saved = `Couldn't save: ${e instanceof Error ? e.message : e}`;
    }
  }

  /** Ask Claude what the word means in this sentence (the background has the key). */
  private async explain() {
    if (!this.state.open || this.state.explanation) return;
    const key = this.state.key, sentence = this.state.sentence;
    const here = () => this.state.open && this.state.key === key && this.state.sentence === sentence;
    const first = this.state.entries[0];
    this.state.explanation = "Asking Claude…";
    try {
      const text = await send({
        type: "explain", lang: this.page.lang, word: this.state.surface, sentence: this.state.sentence,
        reading: first?.reading || undefined, meanings: first?.senses.slice(0, 8),
      });
      if (here()) this.state.explanation = text;
    } catch (e) {
      if (here()) this.state.explanation = e instanceof Error ? e.message : String(e);
    }
  }

  private setStatus(status: Status) {
    if (!this.state.open) return;
    this.state.status = status;
    send({ type: "setStatus", lang: this.page.lang, changes: { [this.state.key]: status } }).catch(() => {});
  }
}
