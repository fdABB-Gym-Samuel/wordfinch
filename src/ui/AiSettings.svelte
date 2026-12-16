<script lang="ts">
  import Info from "./Info.svelte";
  import { onMount } from "svelte";
  import { browserConsent, FOR_AI } from "../core/data-consent";
  import { send } from "../core/messages";
  import type { Settings } from "../core/settings";

  let { settings, locked, save }: {
    settings: Settings;
    locked: (path: string) => boolean;
    save: (path: string, value: unknown) => Promise<void>;
  } = $props();

  let key = $state({ set: false, hint: "" });
  let entered = $state("");
  let note = $state("");

  const refresh = async () => { key = await send({ type: "aiKeyStatus" }); };
  onMount(refresh);

  async function saveKey(value: string) {
    await send({ type: "setAiKey", key: value });
    entered = "";
    note = value ? "Key saved." : "Key removed.";
    await refresh();
  }

  const MODELS = [
    ["claude-opus-5-5", "Claude Opus 5.5 (best answers)"],
    ["claude-sonnet-5-5", "Claude Sonnet 5.5 (faster, cheaper)"],
    ["claude-haiku-5-5", "Claude Haiku 5.5 (fastest, cheapest)"],
  ] as const;
</script>

{#snippet lock(path: string)}
  {#if locked(path)}<span class="locked">set by your system configuration</span>{/if}
{/snippet}

<section id="ai">
  <div class="head"><h2>AI explanations</h2>
    <Info>An “Explain” button in the word popup (<kbd>x</kbd>) asks Claude what the word means in its sentence.
      Only the word, its sentence and the dictionary's entry are sent, to Anthropic.</Info></div>
  <p class="muted">Uses your own Anthropic API key, and is billed to it.</p>
  <label class="row"><input type="checkbox" data-setting="ai.enabled" checked={settings.ai.enabled}
    disabled={locked("ai.enabled")} onchange={async (e) => {
      const box = e.currentTarget as HTMLInputElement;
      // Firefox asks whether page text may go to Anthropic; no means it stays off
      if (box.checked && !(await browserConsent().ask(FOR_AI))) { box.checked = false; return; }
      await save("ai.enabled", box.checked);
    }} />
    Explain words with Claude {@render lock("ai.enabled")}</label>
  <label class="row">Model
    <select data-setting="ai.model" value={settings.ai.model} disabled={locked("ai.model")}
      onchange={(e) => save("ai.model", (e.currentTarget as HTMLSelectElement).value)}>
      {#each MODELS as [id, label] (id)}<option value={id}>{label}</option>{/each}
    </select>
    {@render lock("ai.model")}
  </label>
  <div class="row">
    {#if key.set}
      <span data-ai-key-status>A key is saved ({key.hint}).</span>
      <button data-ai-key-remove onclick={() => saveKey("")}>Remove key</button>
    {:else}
      <span data-ai-key-status class="muted">No key saved.</span>
    {/if}
  </div>
  <form class="row" onsubmit={(e) => { e.preventDefault(); if (entered.trim()) void saveKey(entered); }}>
    <label>API key <input type="password" data-ai-key autocomplete="off" spellcheck="false" placeholder="sk-ant-…" bind:value={entered} /></label>
    <button type="submit" disabled={!entered.trim()}>Save key</button>
    {#if note}<span class="muted" role="status">{note}</span>{/if}
  </form>
  <p class="muted small">Get a key at console.anthropic.com. It stays in this browser's Wordfinch storage and is only sent to Anthropic.</p>
</section>

<style>
  .head { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin: 0 0 10px; }
  .head h2 { margin: 0; }
  .small { font-size: 12.5px; }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
  input[type="password"] { min-width: 280px; }
</style>
