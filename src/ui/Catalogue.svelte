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

  const dictionaries = $derived(items.filter((i): i is DictionaryItem => i.kind === "dictionary"));
  const groups = $derived.by(() => {
    const out = new Map<string, ListItem[]>();
    for (const i of items) if (i.kind === "list") out.set(i.group, [...(out.get(i.group) ?? []), i]);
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
  <div class="items" data-catalogue-dictionaries>
    {#each dictionaries as d (d.id)}
      {@const have = installed[d.lang]?.id === d.id}
      <article class="item" data-catalogue-item={d.id}>
        <div class="head">
          <strong>{d.name}</strong>
          {#if have}<span class="badge" data-installed>installed</span>{/if}
        </div>
        <p class="muted">{d.description}</p>
        <p class="muted small">From {#each d.sources as s, i (s.url)}{i ? " and " : ""}<a href={s.home} target="_blank" rel="noreferrer">{s.name}</a> ({s.licence}){/each}.
          Downloads {d.size}.</p>
        <div class="row">
          {#if busy[d.id]}
            <progress max="1" value={progress[d.id] ?? 0}></progress> <span class="muted small">Downloading and building…</span>
          {:else if have}
            <button data-update onclick={() => install(d)}>Update</button>
            <button data-remove onclick={() => remove(d)}>Remove</button>
          {:else}
            <button class="primary" data-install onclick={() => install(d)}>Download and install</button>
          {/if}
        </div>
        {#if note[d.id]}<p class="note" role="status" data-note>{note[d.id]}</p>{/if}
      </article>
    {/each}
  </div>
{/if}

{#if show !== "dictionaries"}
  <div class="items" data-catalogue-lists>
    {#each groups as [group, lists] (group)}
      {@const lang = lists[0].lang}
      <article class="item">
        <div class="head"><strong>{group}</strong> <span class="muted small">{langName(lang)} ·
          from <a href={lists[0].source.home} target="_blank" rel="noreferrer">{lists[0].source.name}</a> ({lists[0].source.licence})</span></div>
        {#if !installed[lang]}
          <p class="muted small">Install a {langName(lang)} dictionary first.</p>
        {:else}
          <p class="muted small">Each level holds only its own new words: mark every level you've finished.</p>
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
        {/if}
      </article>
    {/each}
  </div>
{/if}

<style>
  .items { display: flex; flex-direction: column; gap: 12px; }
  .item { padding: 12px 14px; border: 1px solid var(--wordfinch-surface1); border-radius: 10px; }
  .head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .badge { font-size: 12px; padding: 1px 8px; border-radius: 99px; background: var(--wordfinch-green); color: var(--wordfinch-base); }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .small { font-size: 13px; }
  .note { margin: 6px 0 0; }
  ul { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .name { min-width: 90px; }
  progress { width: 200px; }
  p { margin: 4px 0; }
</style>
