<script lang="ts">
  import type { Status } from "../core/types";
  import type { PopupState } from "./popup-state.svelte";

  let { popup }: { popup: PopupState } = $props();

  const BUTTONS: { status: Status; label: string; key: string }[] = [
    { status: "unknown", label: "Unknown", key: "1" },
    { status: "learning", label: "Learning", key: "2" },
    { status: "known", label: "Known", key: "3" },
    { status: "tracked", label: "Track", key: "t" },
    { status: "ignored", label: "Ignore", key: "i" },
  ];

  let el = $state<HTMLElement | null>(null);
  let height = $state(0);

  const first = $derived(popup.entries[0]);
  const band = $derived(
    first?.frequency === undefined ? "" : first.frequency >= 1000 ? "common" : first.frequency >= 50 ? "uncommon" : "rare",
  );
  const pos = $derived.by(() => {
    const width = Math.min(380, innerWidth - 16);
    const left = Math.max(8, Math.min(popup.anchor.left, innerWidth - width - 8));
    const below = popup.anchor.bottom + 6;
    const top = below + height > innerHeight - 8 && popup.anchor.top - 6 - height > 8 ? popup.anchor.top - 6 - height : below;
    return { left, top, width };
  });
  const parts = $derived.by(() => {
    const i = popup.sentence.indexOf(popup.surface);
    return i < 0 ? null : [popup.sentence.slice(0, i), popup.surface, popup.sentence.slice(i + popup.surface.length)];
  });
</script>

{#if popup.open}
  <div
    data-popup
    class="popup"
    bind:this={el}
    bind:clientHeight={height}
    style="left: {pos.left}px; top: {pos.top}px; width: {pos.width}px"
    role="dialog"
    aria-label="Dictionary"
  >
    {#if first}
      <div class="head">
        <span data-headword class="headword">
          {#each first.segments as s}<span style={popup.colors === "off" || !s.cls ? "" : `color: var(--glean-class-${s.cls})`}>{s.text}</span>{/each}
        </span>
        {#if first.variants.length}<span class="variants">{first.variants.join(" ")}</span>{/if}
        <span class="reading">{first.reading}</span>
        {#if band}<span class="band">{band}</span>{/if}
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
      <div class="head"><span data-headword class="headword">{popup.surface}</span></div>
      <p class="none">Not in the dictionary.</p>
    {/if}
    {#if parts}
      <p class="sentence">{parts[0]}<mark>{parts[1]}</mark>{parts[2]}</p>
    {/if}
    <div class="save">
      {#if popup.saved}<span data-saved>{popup.saved}</span>
      {:else}<button data-save onclick={() => popup.onSave()}>Save card <kbd>s</kbd></button>{/if}
    </div>
    <div class="statuses">
      {#each BUTTONS as b}
        <button
          data-status={b.status}
          class:current={popup.status === b.status}
          style="--current: {popup.status === b.status ? 1 : 0}; --c: var(--glean-status-{b.status})"
          onclick={() => popup.onStatus(b.status)}
        >{b.label} <kbd>{b.key}</kbd></button>
      {/each}
    </div>
  </div>
{/if}

<style>
  .popup {
    position: fixed;
    z-index: 2147483647;
    box-sizing: border-box;
    max-height: 60vh;
    overflow-y: auto;
    padding: 12px 14px;
    border-radius: 10px;
    border: 1px solid var(--glean-surface1);
    background: var(--glean-base);
    color: var(--glean-text);
    font-family: var(--glean-font);
    font-size: 14px;
    line-height: 1.45;
    box-shadow: 0 8px 28px rgb(0 0 0 / 0.35);
    text-align: left;
  }
  .head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
  .headword { font-size: 28px; color: var(--glean-text); }
  .variants { color: var(--glean-subtext0); font-size: 16px; }
  .reading { color: var(--glean-subtext1); font-size: 16px; }
  .band { margin-left: auto; color: var(--glean-overlay1); font-size: 12px; }
  .alt { margin-top: 6px; }
  ol { margin: 4px 0 0; padding-left: 20px; }
  li { margin: 1px 0; }
  .none { color: var(--glean-subtext0); margin: 6px 0; }
  .sentence { margin: 10px 0 0; padding-top: 8px; border-top: 1px solid var(--glean-surface0); color: var(--glean-subtext1); }
  mark { background: none; color: var(--glean-text); font-weight: 600; }
  .statuses { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
  button {
    font: inherit;
    font-size: 12px;
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid var(--glean-surface1);
    background: var(--glean-surface0);
    color: var(--glean-text);
    cursor: pointer;
  }
  button.current { border-color: var(--c); box-shadow: inset 0 -2px 0 var(--c); }
  kbd { font: inherit; color: var(--glean-overlay1); }
  .save { margin-top: 10px; font-size: 12px; color: var(--glean-green); }
  .save button { border-color: var(--glean-green); }
</style>
