<script lang="ts">
  import { keyLabel } from "../core/settings";
  import type { Status } from "../core/types";
  import type { PopupState } from "./popup-state.svelte";

  let { popup }: { popup: PopupState } = $props();

  /** Each status button and the key action that sets it (its key is the one chosen in Settings → Keys). */
  const BUTTONS: { status: Status; label: string; action: string }[] = [
    { status: "unknown", label: "Unknown", action: "unknown" },
    { status: "learning", label: "Learning", action: "learning" },
    { status: "known", label: "Known", action: "known" },
    { status: "tracked", label: "Track", action: "track" },
    { status: "ignored", label: "Ignore", action: "ignore" },
  ];

  let el = $state<HTMLElement | null>(null);
  /** The content's natural height (before the popup is limited to the space it has). */
  let natural = $state(0);

  const first = $derived(popup.entries[0]);
  const band = $derived(
    first?.frequency === undefined ? "" : first.frequency >= 1000 ? "common" : first.frequency >= 50 ? "uncommon" : "rare",
  );
  // Below the word if it fits there, else on the side with more room; never past the window's edge
  // (a long entry scrolls inside the popup instead).
  const pos = $derived.by(() => {
    const width = Math.min(380, innerWidth - 16);
    const left = Math.max(8, Math.min(popup.anchor.left, innerWidth - width - 8));
    const margin = 8, gap = 6, frame = 26;   // the popup's padding and border
    const spaceBelow = innerHeight - popup.anchor.bottom - gap - margin;
    const spaceAbove = popup.anchor.top - gap - margin;
    const want = natural + frame;
    const below = want <= spaceBelow || spaceBelow >= spaceAbove;
    const maxHeight = Math.max(120, below ? spaceBelow : spaceAbove);
    const height = Math.min(want, maxHeight);
    const top = below ? Math.min(popup.anchor.bottom + gap, innerHeight - margin - height) : Math.max(margin, popup.anchor.top - gap - height);
    return { left, top, width, maxHeight };
  });
  const parts = $derived.by(() => {
    const i = popup.sentence.indexOf(popup.surface);
    return i < 0 ? null : [popup.sentence.slice(0, i), popup.surface, popup.sentence.slice(i + popup.surface.length)];
  });
</script>

{#snippet cross()}<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>{/snippet}

{#if popup.open}
  <div
    data-popup
    class="popup"
    bind:this={el}
    style="left: {pos.left}px; top: {pos.top}px; width: {pos.width}px; max-height: {pos.maxHeight}px"
    role="dialog"
    aria-label="Dictionary"
  ><div bind:clientHeight={natural}>
    {#if first}
      <div class="head">
        <span data-headword class="headword">
          {#each first.segments as s}<span style={popup.colors === "off" || !s.cls ? "" : `color: var(--wordfinch-class-${s.cls})`}>{s.text}</span>{/each}
        </span>
        {#if first.variants.length}<span class="variants">{first.variants.join(" ")}</span>{/if}
        <span class="reading">{first.reading}</span>
        <span class="right">
          {#if band}<span class="band">{band}</span>{/if}
          <button class="close" data-close title="Close (Esc)" aria-label="Close" onclick={() => popup.onClose()}>{@render cross()}</button>
        </span>
      </div>
      <div class="entries">
        {#each popup.entries as e, i}
          {#if i > 0}<div class="alt"><span class="reading">{e.reading}</span>{#if e.variants.length} <span class="variants">{e.variants.join(" ")}</span>{/if}</div>{/if}
          <ol>
            {#each e.senses as s}<li>{s}</li>{/each}
          </ol>
        {/each}
      </div>
    {:else}
      <div class="head"><span data-headword class="headword">{popup.surface}</span>
        <span class="right"><button class="close" data-close title="Close (Esc)" aria-label="Close" onclick={() => popup.onClose()}>{@render cross()}</button></span></div>
      <p class="none">Not in the dictionary.</p>
    {/if}
    {#if parts}
      <p class="sentence">{parts[0]}<mark>{parts[1]}</mark>{parts[2]}</p>
    {/if}
    {#if popup.explanation}<p class="explanation" data-explanation>{popup.explanation}</p>{/if}
    <div class="save">
      {#if popup.saved}<span data-saved>{popup.saved}</span>
      {:else}<button data-save onclick={(e) => e.isTrusted && popup.onSave()}>Save card <kbd>{keyLabel(popup.keys.save)}</kbd></button>{/if}
      {#if popup.ai && !popup.explanation}<button data-explain class="explain" onclick={(e) => e.isTrusted && popup.onExplain()}>Explain <kbd>{keyLabel(popup.keys.explain)}</kbd></button>{/if}
    </div>
    <div class="statuses">
      {#each BUTTONS as b}
        <button
          data-status={b.status}
          class:current={popup.status === b.status}
          style="--current: {popup.status === b.status ? 1 : 0}; --c: var(--wordfinch-status-{b.status})"
          onclick={(e) => e.isTrusted && popup.onStatus(b.status)}
        >{b.label} <kbd>{keyLabel(popup.keys[b.action])}</kbd></button>
      {/each}
    </div>
  </div></div>
{/if}

<style>
  .popup {
    position: fixed;
    z-index: 2147483647;
    box-sizing: border-box;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid var(--wordfinch-surface1);
    background: var(--wordfinch-base);
    color: var(--wordfinch-text);
    font-family: var(--wordfinch-font);
    font-size: 14px;
    line-height: 1.45;
    box-shadow: 0 14px 34px -10px rgb(0 0 0 / 0.55);
    text-align: left;
  }
  .head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
  .headword { font-size: 28px; line-height: 1.15; color: var(--wordfinch-text); font-weight: 650;
    font-variation-settings: "CASL" var(--wordfinch-heading-casual, 0); }
  .variants { color: var(--wordfinch-subtext0); font-size: 16px; }
  .reading { color: var(--wordfinch-accent); font-size: 16px; }
  .right { margin-left: auto; display: flex; align-items: baseline; gap: 8px; }
  .band { color: var(--wordfinch-subtext0); font-size: 12px; }
  .close { border: none; background: none; padding: 0 2px; font-size: 14px; color: var(--wordfinch-overlay1); }
  .close:hover { color: var(--wordfinch-text); background: none; }
  .alt { margin-top: 6px; }
  ol { margin: 4px 0 0; padding-left: 20px; }
  li { margin: 1px 0; }
  .none { color: var(--wordfinch-subtext0); margin: 6px 0; }
  .sentence { margin: 10px 0 0; padding-top: 8px; border-top: 1px solid var(--wordfinch-surface0); color: var(--wordfinch-subtext1); }
  mark { background: none; color: var(--wordfinch-text); font-weight: 600; text-decoration: underline; text-decoration-color: var(--wordfinch-subtext0); text-underline-offset: 3px; }
  .statuses { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 10px; }
  .statuses button { flex: 1 1 auto; padding: 3px 6px; white-space: nowrap; }
  button {
    font: inherit;
    font-size: 12px;
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid var(--wordfinch-surface1);
    background: var(--wordfinch-surface0);
    color: var(--wordfinch-text);
    cursor: pointer;
  }
  button:hover { background: var(--wordfinch-surface1); }
  button:focus-visible { outline: 2px solid var(--wordfinch-accent); outline-offset: 1px; }
  /* the word's status, circled in its colour (a pen circle in the Finch theme) */
  button.current { position: relative; border-color: transparent; color: var(--c); font-weight: 650;
    background: color-mix(in srgb, var(--c) 12%, var(--wordfinch-base)); }
  /* the oval around it (tilted); the label stays upright and the button keeps its size */
  button.current::before { content: ""; position: absolute; inset: -2px -3px; pointer-events: none;
    border: var(--wordfinch-pen-width, 1px) solid var(--c); border-radius: var(--wordfinch-pen-radius, 6px);
    transform: rotate(var(--wordfinch-pen-tilt, 0deg)); }
  kbd { font: inherit; color: var(--wordfinch-subtext0); }
  .save { display: flex; align-items: center; gap: 6px; margin-top: 10px; font-size: 12px; color: var(--wordfinch-green); }
  .save button { border-color: var(--wordfinch-green); }
  .save .explain { border-color: var(--wordfinch-accent); color: var(--wordfinch-accent); }
  .explanation { margin: 8px 0 0; padding: 6px 8px; border-radius: 6px; background: var(--wordfinch-surface0); font-size: 13px; line-height: 1.45; white-space: pre-line; }
</style>
