<script lang="ts">
  // A small (i) button next to a setting: shows its explanation below the row when pressed, so the settings
  // stay short. Inside a flex row that wraps, the explanation takes a line of its own.
  import type { Snippet } from "svelte";

  let { children, label = "What's this?" }: { children: Snippet; label?: string } = $props();
  let open = $state(false);
  const id = `info-${Math.random().toString(36).slice(2, 9)}`;
</script>

<button type="button" class="info" class:open aria-label={label} title={label} aria-expanded={open} aria-controls={id}
  data-info onclick={() => { open = !open; }}>i</button>
<!-- keep it out of <label>s: a click on the explanation would toggle the label's control -->
<span class="box" {id} role="note" hidden={!open} data-info-box>{@render children()}</span>

<style>
  .info {
    display: inline-grid; place-items: center; width: 18px; height: 18px; padding: 0; flex: none;
    border-radius: 50%; border: 1px solid var(--wordfinch-surface2, var(--wordfinch-surface1)); background: transparent;
    color: var(--wordfinch-subtext0); font: italic 600 11px/1 Georgia, serif; cursor: pointer; vertical-align: middle;
  }
  .info:hover, .info.open { color: var(--wordfinch-text); border-color: var(--wordfinch-accent); background: var(--wordfinch-surface0); }
  .box {
    display: block; flex-basis: 100%; margin: 2px 0 4px; padding: 8px 10px; border-radius: 8px;
    background: var(--wordfinch-mantle); border: 1px solid var(--wordfinch-surface0);
    color: var(--wordfinch-subtext1); font-size: 13px; font-weight: 400; line-height: 1.5; text-wrap: pretty;
  }
  .box[hidden] { display: none; }
</style>
