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
  onStatus: (status: Status) => void = () => {};
}
