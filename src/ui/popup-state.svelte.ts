import type { Entry, Status } from "../core/types";

/** What the word popup shows. Mutated by the page; rendered by WordPopup.svelte. */
export class PopupState {
  open = $state(false);
  /** The word as written on the page. */
  surface = $state("");
  key = $state("");
  status = $state<Status>("unknown");
  entries = $state<Entry[]>([]);
  sentence = $state("");
  /** Anchor: the word's rectangle in viewport coordinates. */
  anchor = $state({ left: 0, top: 0, bottom: 0 });
  colors = $state<"off" | "hover" | "always">("off");
  /** After "Save card": what happened (shown in the popup). */
  saved = $state("");
  /** AI explanations are on (the Explain button shows). */
  ai = $state(false);
  /** The keys for the popup's actions, as shown on its buttons (Settings → Keys). */
  keys = $state<Record<string, string>>({ save: "s", explain: "x", unknown: "1", learning: "2", known: "3", track: "t", ignore: "i" });
  /** The AI's explanation of the word here, "Asking Claude…" meanwhile, or why it failed. */
  explanation = $state("");
  onExplain: () => void = () => {};
  onStatus: (status: Status) => void = () => {};
  onSave: () => void = () => {};
  onClose: () => void = () => {};
}
