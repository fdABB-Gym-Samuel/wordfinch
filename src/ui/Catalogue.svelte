<script lang="ts">
  // The catalogue: dictionaries to install and word lists to add, downloaded from their sources.
  // Used on the settings page and in the setup guide.
  import { onMount } from "svelte";
  import type { CatalogueItem, DictionaryItem, ListItem } from "../catalogue/catalogue";
  import type { Installed } from "../catalogue/store";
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

  const dictionaries = $derived(items.filter((i): i is DictionaryItem => i.kind === "dictionary")
    .sort((a, b) => a.name.localeCompare(b.name, "en")));
  /** Word lists of the installed languages only, by group. */
  const groups = $derived.by(() => {
    const out = new Map<string, ListItem[]>();
    for (const i of items) if (i.kind === "list" && installed[i.lang]) out.set(i.group, [...(out.get(i.group) ?? []), i]);
    return [...out];
  });
  const langName = (id: string) => LANGUAGES.find((l) => l.id === id)?.name ?? id;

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

  async function install(d: DictionaryItem) {
    // access to the sources' sites (one of them doesn't allow downloads from other sites): asked now, while
    // the click still counts as the person's own action
    const origins = [...new Set(d.sources.map((s) => `${new URL(s.url).origin}/*`))];
    const allowed = await browser.permissions.request({ origins }).catch(() => false);
    if (!allowed) { note = { ...note, [d.id]: `Wordfinch needs access to ${origins.map((o) => new URL(o.replace("/*", "")).host).join(" and ")} to download it.` }; return; }
    busy = { ...busy, [d.id]: true };
    note = { ...note, [d.id]: "" };
    progress = { ...progress, [d.id]: 0 };
    try {
      const r = await send({ type: "installDictionary", id: d.id });
      note = { ...note, [d.id]: `Installed: ${r.entries.toLocaleString("en")} entries.` };
    } catch (e) {
      note = { ...note, [d.id]: `Couldn't install it: ${e instanceof Error ? e.message : e}` };
    } finally {
      busy = { ...busy, [d.id]: false };
      await refresh();
    }
  }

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

{#if show !== "lists"}
  <ul class="dicts" data-catalogue-dictionaries>
    {#each dictionaries as d (d.id)}
      {@const have = installed[d.lang]?.id === d.id}
      <li data-catalogue-item={d.id}>
        <div class="row">
          <strong class="name">{d.name}</strong>
          <span class="muted small">{d.size}</span>
          {#if have}<span class="badge" data-installed>installed</span>{/if}
          <span class="spacer"></span>
          {#if busy[d.id]}
            <progress max="1" value={progress[d.id] ?? 0}></progress>
          {:else if have}
            <button data-update onclick={() => install(d)}>Update</button>
            <button data-remove onclick={() => remove(d)}>Remove</button>
          {:else}
            <button class="primary" data-install onclick={() => install(d)}>Install</button>
          {/if}
        </div>
        <p class="muted small">{d.description} From {#each d.sources as s, i (s.url)}{i ? " and " : ""}<a href={s.home} target="_blank" rel="noreferrer">{s.name}</a> ({s.licence}){/each}.</p>
        {#if note[d.id]}<p class="note small" role="status" data-note>{note[d.id]}</p>{/if}
      </li>
    {/each}
  </ul>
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
        <p class="muted small">{lists[0].format === "frequency"
          ? "Ranges of the most common words: mark the ones you know."
          : "Each level holds only its own new words: mark every level you've finished."}</p>
        <ul>
          {#each lists as l (l.id)}
            <li data-catalogue-item={l.id}>
              <span class="name">{l.name}</span>
              <button data-known disabled={busy[l.id]} onclick={() => addList(l, "known")}>I know these</button>
              <button data-learn disabled={busy[l.id]} onclick={() => addList(l, "tracked")}>Learn these</button>
              {#if note[l.id]}<span class="note small" role="status" data-note>{note[l.id]}</span>{/if}
            </li>
          {/each}
        </ul>
      </article>
    {/each}
  </div>
{/if}

<style>
  .items { display: flex; flex-direction: column; gap: 12px; }
  .dicts { list-style: none; margin: 0; padding: 0; border: 1px solid var(--wordfinch-surface1); border-radius: 10px; }
  .dicts > li { padding: 8px 12px; border-top: 1px solid var(--wordfinch-surface0); }
  .dicts > li:first-child { border-top: none; }
  .dicts .name { min-width: 170px; }
  .spacer { flex: 1; }
  .item { padding: 12px 14px; border: 1px solid var(--wordfinch-surface1); border-radius: 10px; }
  .head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .badge { font-size: 12px; padding: 1px 8px; border-radius: 99px; background: var(--wordfinch-green); color: var(--wordfinch-base); }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .small { font-size: 13px; }
  .note { margin: 6px 0 0; }
  ul { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .name { min-width: 90px; }
  progress { width: 160px; }
  p { margin: 4px 0; }
</style>
