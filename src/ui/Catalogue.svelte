<script lang="ts">
  // The catalogue: dictionaries to install and word lists to add, downloaded from their sources.
  // Used on the settings page and in the setup guide.
  import { onMount } from "svelte";
  import type { CatalogueItem, DictionaryItem, ListItem } from "../catalogue/catalogue";
  import { DictionaryStore, type Installed } from "../catalogue/store";
  import { send } from "../core/messages";
  import { LANGUAGES } from "../packs/detect";

  let { show = "all" }: { show?: "all" | "dictionaries" | "lists" } = $props();

  let items = $state<CatalogueItem[]>([]);
  let installed = $state<Record<string, Installed>>({});
  /** Per item: download progress (0–1) while installing. */
  let progress = $state<Record<string, number>>({});
  /** Per item: what happened, shown next to it. */
  let note = $state<Record<string, string>>({});
  let busy = $state<Record<string, boolean>>({});
  /** Per dictionary: the "your own copy" panel is open, and the link typed in it. */
  let ownOpen = $state<Record<string, boolean>>({});
  let ownLink = $state<Record<string, string>>({});

  const dictionaries = $derived(items.filter((i): i is DictionaryItem => i.kind === "dictionary")
    .sort((a, b) => a.name.localeCompare(b.name, "en")));
  /** Word lists of the installed languages only, by group. */
  const groups = $derived.by(() => {
    const out = new Map<string, ListItem[]>();
    for (const i of items) if (i.kind === "list" && installed[i.lang]) out.set(i.group, [...(out.get(i.group) ?? []), i]);
    return [...out];
  });
  const langName = (id: string) => LANGUAGES.find((l) => l.id === id)?.name ?? id;
  let filter = $state("");
  // One row per language: its installed dictionary, or (not installed) the catalogue's first for it. Other
  // dictionaries for the same language are offered in the row's "your own copy" panel.
  const mine = $derived(dictionaries.filter((d) => installed[d.lang]?.id === d.id));
  const others = $derived(dictionaries.filter((d) => !installed[d.lang] && items.find((i) => i.kind === "dictionary" && i.lang === d.lang) === d));
  const alternatives = (d: DictionaryItem) => dictionaries.filter((o) => o.lang === d.lang && o.id !== d.id);
  /** WikDict's dictionaries all say the same: a short line each, their credits once below the list. */
  const brief = (d: DictionaryItem) => d.sources[0]?.name === "WikDict";
  const credits = $derived.by(() => {
    const seen = new Map<string, DictionaryItem["sources"][number]>();
    for (const d of others) if (brief(d)) for (const s of d.sources) seen.set(s.name, s);
    return [...seen.values()];
  });
  const shown = $derived(others.filter((d) => !filter.trim() || d.name.toLowerCase().includes(filter.trim().toLowerCase())));

  async function refresh() {
    const c = await send({ type: "catalogue" });
    items = c.items;
    installed = c.installed;
  }
  onMount(() => {
    void refresh();
    const listener = (m: unknown) => {
      const msg = m as { type?: string; id?: string; done?: number };
      if (msg?.type === "catalogueProgress" && msg.id) progress = { ...progress, [msg.id]: msg.done ?? 0 };
      if (msg?.type === "languagesChanged") void refresh();
    };
    browser.runtime.onMessage.addListener(listener);
    return () => browser.runtime.onMessage.removeListener(listener);
  });

  /** Access to the sites a dictionary is downloaded from (one of them doesn't allow downloads from other sites).
   *  Asked while a click still counts as the person's own action; not asked when it's already there. */
  async function allow(d: DictionaryItem, urls: string[]): Promise<boolean> {
    const origins = [...new Set(urls.map((u) => `${new URL(u).origin}/*`))];
    if (!origins.length || await browser.permissions.contains({ origins }).catch(() => false)) return true;
    if (await browser.permissions.request({ origins }).catch(() => false)) return true;
    note = { ...note, [d.id]: `Wordfinch needs access to ${origins.map((o) => new URL(o.replace("/*", "")).host).join(" and ")} to download it.` };
    return false;
  }

  /** Install a dictionary from its sources, or with the user's own copy of the first one (a link or a file). */
  async function install(d: DictionaryItem, own?: { url?: string; file?: File }) {
    const urls = own?.url ? [own.url, ...d.sources.slice(1).map((s) => s.url)]
      : own?.file ? d.sources.slice(1).map((s) => s.url) : d.sources.map((s) => s.url);
    if (own?.url && !/^https?:\/\/[^/]/.test(own.url)) { note = { ...note, [d.id]: "The link has to start with http:// or https://." }; return; }
    if (!(await allow(d, urls))) return;
    busy = { ...busy, [d.id]: true };
    note = { ...note, [d.id]: "" };
    progress = { ...progress, [d.id]: 0 };
    try {
      // a file goes to the background through the browser's storage (it can be large)
      const upload = own?.file ? await new DictionaryStore().putUpload(await own.file.arrayBuffer()) : undefined;
      const r = await send({ type: "installDictionary", id: d.id, url: own?.url, upload, name: own?.file?.name ?? own?.url });
      ownOpen = { ...ownOpen, [d.id]: false };
      note = { ...note, [d.id]: `Installed: ${r.entries.toLocaleString("en")} entries.` };
    } catch (e) {
      note = { ...note, [d.id]: `Couldn't install it: ${e instanceof Error ? e.message : e}` };
    } finally {
      busy = { ...busy, [d.id]: false };
      await refresh();
    }
  }

  const ownFile = (d: DictionaryItem) => (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) void install(d, { file });
  };

  async function remove(d: DictionaryItem) {
    await send({ type: "removeDictionary", id: d.id });
    note = { ...note, [d.id]: "Removed. Your word statuses stay." };
    await refresh();
  }

  async function addList(l: ListItem, status: "known" | "tracked") {
    busy = { ...busy, [l.id]: true };
    try {
      const n = await send({ type: "addList", id: l.id, status });
      note = { ...note, [l.id]: `${n.toLocaleString("en")} words marked ${status === "known" ? "known" : "to learn"}.` };
    } catch (e) {
      note = { ...note, [l.id]: `Couldn't add it: ${e instanceof Error ? e.message : e}` };
    } finally {
      busy = { ...busy, [l.id]: false };
    }
  }
</script>

{#snippet dictionary(d: DictionaryItem, have: boolean)}
  <li data-catalogue-item={d.id} class:have>
    <div class="what">
      <span class="name">{d.name}</span>
      {#if have && installed[d.lang]?.own}
        <span class="desc" data-own-installed>Your own copy: {installed[d.lang].own}{d.sources.length > 1 ? `, with ${d.sources.slice(1).map((s) => s.name).join(" and ")}` : ""}.</span>
      {:else if brief(d) && !have}
        <span class="desc">From Wiktionary{d.sources.length > 1 ? " · inflected forms looked up as their dictionary form" : ""}</span>
      {:else}
        <span class="desc">{d.description} From {#each d.sources as s, i (s.url)}{i ? " and " : ""}<a href={s.home} target="_blank" rel="noreferrer">{s.name}</a> ({s.licence}){/each}.</span>
      {/if}
      {#if note[d.id]}<span class="note" role="status" data-note>{note[d.id]}</span>{/if}
    </div>
    <span class="size">{have && installed[d.lang] ? `${installed[d.lang].entries.toLocaleString("en")} entries` : d.size}</span>
    <span class="actions">
      {#if busy[d.id]}
        <progress max="1" value={progress[d.id] ?? 0} aria-label="Downloading {d.name}"></progress>
      {:else if have}
        <span class="badge" data-installed>installed</span>
        {#if !installed[d.lang]?.own || installed[d.lang]?.ownUrl}
          <button data-update onclick={() => install(d, installed[d.lang]?.ownUrl ? { url: installed[d.lang].ownUrl } : undefined)}>Update</button>
        {/if}
        <button data-remove onclick={() => remove(d)}>Remove</button>
      {:else}
        <button class="primary" data-install onclick={() => install(d)}>Install</button>
      {/if}
      {#if !busy[d.id]}
        <button class="more" data-own-toggle aria-expanded={!!ownOpen[d.id]} aria-label="Other ways to get the {langName(d.lang)} dictionary"
          title={alternatives(d).length ? "Other dictionaries, or your own copy" : "Your own copy (a file or link)"}
          onclick={() => { ownOpen = { ...ownOpen, [d.id]: !ownOpen[d.id] }; }}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </button>
      {/if}
    </span>
    {#if !busy[d.id] && ownOpen[d.id]}
      <div class="own">
          <div class="own-panel" data-own-panel>
            {#each alternatives(d) as o (o.id)}
              <div class="row alt" data-alternative={o.id}><span><strong>{o.name}</strong> · {o.size}</span>
                <button onclick={() => install(o)}>Use this instead</button></div>
            {/each}
            <p>Instead of downloading {d.sources[0].name} from its site: a file on your computer, or a link to one. It has to be
              {d.format}.{#if d.sources.length > 1}{" "}Wordfinch still downloads {d.sources.slice(1).map((s) => s.name).join(" and ")} from {d.sources.length > 2 ? "their sites" : "its site"}.{/if}</p>
            <label class="row">File <input type="file" data-own-file onchange={ownFile(d)} /></label>
            <form class="row" onsubmit={(e) => { e.preventDefault(); void install(d, { url: (ownLink[d.id] ?? "").trim() }); }}>
              <label class="row grow">Link <input type="url" data-own-url placeholder="https://…" value={ownLink[d.id] ?? ""}
                oninput={(e) => { ownLink = { ...ownLink, [d.id]: (e.currentTarget as HTMLInputElement).value }; }} /></label>
              <button type="submit" data-own-url-use disabled={!(ownLink[d.id] ?? "").trim()}>Use this link</button>
            </form>
          </div>
      </div>
    {/if}
  </li>
{/snippet}

{#if show !== "lists"}
  <div data-catalogue-dictionaries>
    {#if mine.length}
      <h3>Installed</h3>
      <ul class="dicts">
        {#each mine as d (d.id)}{@render dictionary(d, true)}{/each}
      </ul>
    {/if}
    <div class="add-head">
      <h3>{mine.length ? "Add another language" : "Add a language"}</h3>
      {#if others.length > 8}
        <input type="search" class="find" placeholder="Find a language" aria-label="Find a language" bind:value={filter} data-catalogue-search />
      {/if}
    </div>
    <ul class="dicts">
      {#each shown as d (d.id)}{@render dictionary(d, false)}{/each}
      {#if !shown.length}<li class="none muted">No language matches “{filter}”.</li>{/if}
    </ul>
    {#if credits.length}
      <p class="credits">Wiktionary dictionaries from {#each credits as s, i (s.name)}{i ? (i === credits.length - 1 ? " and inflected forms from " : ", ") : ""}<a href={s.home} target="_blank" rel="noreferrer">{s.name}</a> ({s.licence}){/each}.</p>
    {/if}
  </div>
{/if}

{#if show !== "dictionaries"}
  <div class="items" data-catalogue-lists>
    {#if !groups.length}
      <p class="muted small" data-lists-empty>Install a dictionary first: its language's word lists show here.</p>
    {/if}
    {#each groups as [group, lists] (group)}
      <article class="item">
        <div class="head"><strong>{group}</strong> <span class="muted small">from
          <a href={lists[0].source.home} target="_blank" rel="noreferrer">{lists[0].source.name}</a> ({lists[0].source.licence})</span></div>
        <p class="muted small">{lists[0].format === "complete-hsk"
          ? "Each level holds only its own new words: mark every level you've finished."
          : "Ranges of the most common words: mark the ones you know."}</p>
        <ul class="lists">
          {#each lists as l (l.id)}
            <li data-catalogue-item={l.id}>
              <span class="name">{l.name}</span>
              <span class="actions">
                <button data-known disabled={busy[l.id]} onclick={() => addList(l, "known")}>I know these</button>
                <button data-learn disabled={busy[l.id]} onclick={() => addList(l, "tracked")}>Learn these</button>
              </span>
              {#if note[l.id]}<span class="note small" role="status" data-note>{note[l.id]}</span>{/if}
            </li>
          {/each}
        </ul>
      </article>
    {/each}
  </div>
{/if}

<style>
  h3 { margin: 14px 0 8px; font-size: 13px; font-weight: 600; color: var(--wordfinch-subtext1); }
  h3:first-child { margin-top: 0; }
  .add-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin: 14px 0 8px; }
  .add-head h3 { margin: 0; }
  .add-head:first-child { margin-top: 0; }
  .find { width: min(220px, 100%); }
  .dicts { list-style: none; margin: 0; padding: 0; border: 1px solid var(--wordfinch-surface0); border-radius: 10px; background: var(--wordfinch-base); overflow: hidden; }
  .dicts > li {
    display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 4px 14px;
    padding: 9px 12px; border-top: 1px solid var(--wordfinch-surface0);
  }
  .dicts > li:first-child { border-top: none; }
  .dicts > li.have { background: color-mix(in srgb, var(--wordfinch-green) 6%, var(--wordfinch-base)); }
  .dicts > li.none { display: block; font-size: 13px; }
  .what { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .name { font-weight: 600; }
  .desc { font-size: 12.5px; line-height: 1.45; color: var(--wordfinch-subtext0); }
  .size { font-size: 12.5px; color: var(--wordfinch-subtext0); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .actions { display: flex; align-items: center; gap: 6px; justify-content: flex-end; }
  .badge { font-size: 11.5px; padding: 1px 8px; border-radius: 99px; color: var(--wordfinch-green);
    border: 1px solid color-mix(in srgb, var(--wordfinch-green) 55%, transparent); }
  .note { font-size: 12.5px; color: var(--wordfinch-text); }
  .own { grid-column: 1 / -1; }
  .more { display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; color: var(--wordfinch-subtext0); }
  .more svg { transition: transform 150ms var(--wf-ease, ease); }
  .more[aria-expanded="true"] svg { transform: rotate(180deg); }
  .more:hover:not(:disabled) { color: var(--wordfinch-text); }
  .own-panel { margin-top: 6px; padding: 10px 12px; border-radius: 8px; background: var(--wordfinch-mantle); border: 1px solid var(--wordfinch-surface0);
    font-size: 13px; }
  .own-panel p { margin: 0 0 8px; color: var(--wordfinch-subtext1); }
  .own-panel .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
  .own-panel .grow { flex: 1; }
  .own-panel input[type="url"] { flex: 1; min-width: 200px; }
  .credits { margin: 8px 2px 0; font-size: 12px; color: var(--wordfinch-subtext0); }
  progress { width: 140px; accent-color: var(--wordfinch-accent); }
  @media (max-width: 560px) {
    .dicts > li { grid-template-columns: minmax(0, 1fr) auto; }
    .size { grid-column: 1; grid-row: 2; }
    .actions { grid-column: 2; grid-row: 1 / span 2; }
    /* installed: three controls, on their own line below */
    .dicts > li.have { grid-template-columns: minmax(0, 1fr); }
    .have .size, .have .actions { grid-column: 1; grid-row: auto; justify-content: flex-start; }
  }

  .items { display: flex; flex-direction: column; gap: 12px; }
  .item { padding: 12px 14px; border: 1px solid var(--wordfinch-surface0); border-radius: 10px; background: var(--wordfinch-base); }
  .head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .small { font-size: 12.5px; }
  .lists { list-style: none; margin: 8px 0 0; padding: 0; display: grid; grid-template-columns: max-content 1fr; gap: 6px 14px; align-items: center; }
  .lists li { display: contents; }
  .lists .name { font-weight: 500; }
  .lists .actions { justify-content: flex-start; }
  .lists .note { grid-column: 1 / -1; margin: -2px 0 2px; color: var(--wordfinch-subtext1); }
  p { margin: 4px 0; }
</style>
