<script lang="ts">
  // AI explanations: who explains (Claude, a cloud provider through the OpenAI-compatible API, a model on this
  // computer, or another address), its model, and its API key (kept in the background, per provider).
  import Info from "./Info.svelte";
  import { onMount } from "svelte";
  import { PROVIDERS, provider as providerInfo, providerBase } from "../core/ai-providers";
  import { browserConsent, FOR_AI } from "../core/data-consent";
  import { send } from "../core/messages";
  import { keyLabel, type Settings } from "../core/settings";

  let { settings, locked, save }: {
    settings: Settings;
    locked: (path: string) => boolean;
    save: (path: string, value: unknown) => Promise<void>;
  } = $props();

  const p = $derived(providerInfo(settings.ai.provider));
  const base = $derived(providerBase(p.id, settings.ai.customBase));
  const needsKey = $derived(p.key || p.id === "custom");
  /** The provider's name in running text ("OpenRouter", not "OpenRouter (many models, one key)"). */
  const short = $derived(p.name.replace(/ \(.*\)$/, ""));
  let key = $state({ set: false, hint: "" });
  let entered = $state("");
  let note = $state("");
  let models = $state<string[]>([]);
  let modelsNote = $state("");

  const refresh = async () => { key = await send({ type: "aiKeyStatus", provider: settings.ai.provider }); };
  onMount(refresh);
  // another provider chosen: its key and its models
  let shownFor = "";
  $effect(() => {
    const id = settings.ai.provider;
    if (id === shownFor) return;
    shownFor = id;
    models = [];
    modelsNote = "";
    note = "";
    void refresh();
  });

  /** Access to the provider's address (asked while a click still counts as the person's own action). */
  async function allow(): Promise<boolean> {
    if (p.kind === "claude" || !/^https?:\/\//.test(base)) return true;
    const origins = [`${new URL(base).origin}/*`];
    if (await browser.permissions.contains({ origins }).catch(() => false)) return true;
    return browser.permissions.request({ origins }).catch(() => false);
  }

  async function saveKey(value: string) {
    await send({ type: "setAiKey", key: value, provider: settings.ai.provider });
    entered = "";
    note = value ? "Key saved." : "Key removed.";
    await refresh();
    if (value && p.kind !== "claude") void loadModels();
  }

  async function loadModels() {
    if (!(await allow())) { modelsNote = `Wordfinch needs access to ${base} to ask it.`; return; }
    modelsNote = "Asking for its models…";
    try {
      models = await send({ type: "aiModels", provider: settings.ai.provider });
      modelsNote = models.length ? `${models.length} models.` : "It listed no models; type the model's name.";
    } catch (e) {
      models = [];
      modelsNote = `Couldn't get its models (${e instanceof Error ? e.message : e}); type the model's name.`;
    }
  }

  async function chooseProvider(id: string) {
    await save("ai.provider", id);
    const next = providerInfo(id);
    if (next.kind !== "claude" && (next.local || next.id !== "custom")) void allow().then((ok) => { if (ok && next.local) void loadModels(); });
  }

  const CLAUDE_MODELS = [
    ["claude-opus-5-5", "Claude Opus 5.5 (best answers)"],
    ["claude-sonnet-5-5", "Claude Sonnet 5.5 (faster, cheaper)"],
    ["claude-haiku-5-5", "Claude Haiku 5.5 (fastest, cheapest)"],
  ] as const;
  const groups = [
    ["Claude", PROVIDERS.filter((x) => x.kind === "claude")],
    ["In the cloud, with your API key", PROVIDERS.filter((x) => x.kind === "compatible" && !x.local && x.id !== "custom")],
    ["On this computer (free, private)", PROVIDERS.filter((x) => x.local)],
    ["Other", PROVIDERS.filter((x) => x.id === "custom")],
  ] as const;
</script>

{#snippet lock(path: string)}
  {#if locked(path)}<span class="locked">set by your system configuration</span>{/if}
{/snippet}

<section id="ai">
  <div class="head"><h2>AI explanations</h2>
    <Info>An “Explain” button in the word popup (<kbd>{keyLabel(settings.keys.explain)}</kbd>) asks an AI what the word means in its sentence. Only the
      word, its sentence and the dictionary's entry are sent, to the provider you choose; with a model on this computer,
      nothing leaves it. Claude talks through its own API; the others through the OpenAI-compatible API most providers
      offer.</Info></div>
  <label class="row"><input type="checkbox" data-setting="ai.enabled" checked={settings.ai.enabled}
    disabled={locked("ai.enabled")} onchange={async (e) => {
      const box = e.currentTarget as HTMLInputElement;
      // Firefox asks whether page text may go to the AI provider; no means it stays off
      if (box.checked && !(await browserConsent().ask(FOR_AI))) { box.checked = false; return; }
      if (box.checked) await allow();
      await save("ai.enabled", box.checked);
    }} />
    Explain words with AI {@render lock("ai.enabled")}</label>

  <div class="grid">
    <label for="ai-provider">Provider</label>
    <span><select id="ai-provider" data-setting="ai.provider" value={settings.ai.provider} disabled={locked("ai.provider")}
      onchange={(e) => chooseProvider((e.currentTarget as HTMLSelectElement).value)}>
      {#each groups as [label, list] (label)}
        <optgroup {label}>{#each list as x (x.id)}<option value={x.id}>{x.name}</option>{/each}</optgroup>
      {/each}
    </select>{@render lock("ai.provider")}</span>

    {#if p.id === "custom"}
      <label for="ai-base">Address</label>
      <span><input id="ai-base" type="url" data-setting="ai.customBase" placeholder="https://… /v1" value={settings.ai.customBase}
        disabled={locked("ai.customBase")} onchange={async (e) => {
          const v = (e.currentTarget as HTMLInputElement).value.trim().replace(/\/+$/, "");
          await save("ai.customBase", v);
          if (v) await allow();
        }} />{@render lock("ai.customBase")}</span>
    {/if}

    <label for="ai-model">Model</label>
    {#if p.kind === "claude"}
      <span><select id="ai-model" data-setting="ai.model" value={settings.ai.model} disabled={locked("ai.model")}
        onchange={(e) => save("ai.model", (e.currentTarget as HTMLSelectElement).value)}>
        {#each CLAUDE_MODELS as [id, label] (id)}<option value={id}>{label}</option>{/each}
      </select>{@render lock("ai.model")}</span>
    {:else}
      <span class="model">
        <input id="ai-model" type="text" list="ai-models" data-setting="ai.models.{p.id}" spellcheck="false" autocomplete="off"
          placeholder={p.local ? "e.g. qwen3:8b" : "the model's name"} value={settings.ai.models[p.id] ?? ""} disabled={locked("ai.models")}
          onchange={(e) => save("ai.models", { [p.id]: (e.currentTarget as HTMLInputElement).value.trim() })} />
        <datalist id="ai-models">{#each models as m (m)}<option value={m}></option>{/each}</datalist>
        <button type="button" data-ai-models onclick={loadModels} disabled={needsKey && p.key && !key.set}>List its models</button>
        {#if modelsNote}<span class="muted small" role="status" data-ai-models-note>{modelsNote}</span>{/if}
      </span>
    {/if}
  </div>

  {#if p.local}
    <p class="muted small" data-ai-local>Runs on this computer: nothing is sent anywhere and it costs nothing, but small models explain
      less well than the big cloud ones. Install <a href={p.home} target="_blank" rel="noreferrer">{p.name}</a> and download a
      model in it.{#if p.id === "ollama"}{" "}Ollama only answers browser extensions when it's started with
      <code>OLLAMA_ORIGINS="chrome-extension://*,moz-extension://*"</code>.{/if}</p>
  {:else if needsKey}
    <div class="row">
      {#if key.set}
        <span data-ai-key-status>A key for {short} is saved ({key.hint}).</span>
        <button data-ai-key-remove onclick={() => saveKey("")}>Remove key</button>
      {:else}
        <span data-ai-key-status class="muted">{p.id === "custom" ? "No key saved (not every server needs one)." : `No key saved for ${short}.`}</span>
      {/if}
    </div>
    <form class="row" onsubmit={(e) => { e.preventDefault(); if (entered.trim()) void saveKey(entered); }}>
      <label>API key <input type="password" data-ai-key autocomplete="off" spellcheck="false"
        placeholder={p.kind === "claude" ? "sk-ant-…" : "your key"} bind:value={entered} /></label>
      <button type="submit" disabled={!entered.trim()}>Save key</button>
      {#if note}<span class="muted" role="status">{note}</span>{/if}
    </form>
    <p class="muted small">{#if p.home}Get a key at <a href={p.home} target="_blank" rel="noreferrer">{new URL(p.home).host}</a>.{" "}{/if}It
      stays in this browser's Wordfinch storage and is only sent to {p.id === "custom" ? "that address" : short};
      explanations are billed to it.</p>
  {/if}
</section>

<style>
  .head { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin: 0 0 10px; }
  .head h2 { margin: 0; }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
  .grid { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 8px 16px; align-items: center; margin: 12px 0; }
  .model { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .model input { width: 18em; }
  #ai-base { width: 24em; max-width: 100%; }
  input[type="password"] { min-width: 280px; }
  .small { font-size: 12.5px; }
  p { margin: 6px 0; }
</style>
