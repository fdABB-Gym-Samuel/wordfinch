<script lang="ts">
  import { onMount } from "svelte";
  import type { AnkiStatus } from "../core/anki-sync";
  import { send } from "../core/messages";
  import type { Settings } from "../core/settings";
  import { LANGUAGES } from "../packs/detect";

  let { settings, locked, save }: {
    settings: Settings;
    locked: (path: string) => boolean;
    save: (path: string, value: unknown) => Promise<void>;
  } = $props();

  let status = $state<AnkiStatus | null>(null);
  let username = $state("");
  let password = $state("");
  let endpoint = $state("");
  let busy = $state(false);
  let tracked = $state<{ lang: string; word: string; saved?: string }[]>([]);

  const STATE_TEXT: Record<string, string> = {
    off: "Anki is off.",
    noHelper: "wordfinch-helper isn't installed (or the browser can't find it). See “Anki” in the README to install it.",
    loggedOut: "Not logged in to AnkiWeb. Log in below to sync; words already in Wordfinch's collection still count.",
    syncing: "Syncing…",
    ready: "Synced.",
    offline: "Couldn't reach AnkiWeb; using the last synced reviews.",
    fullSyncRequired: "",
    error: "Something went wrong.",
  };
  const when = (iso: string | null) => {
    if (!iso) return "";
    const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
    return min < 1 ? "just now" : min < 60 ? `${min} min ago` : `${Math.round(min / 60)} h ago`;
  };
  const stateText = $derived(!status ? "" : [
    STATE_TEXT[status.state] || status.message,
    status.state !== "fullSyncRequired" && status.message && status.message !== STATE_TEXT[status.state]
      && status.message !== "not logged in to AnkiWeb" ? status.message : "",
    status.lastSync ? `Last sync ${when(status.lastSync)}.` : "",
    status.queued ? `${status.queued} card${status.queued === 1 ? "" : "s"} waiting to be sent.` : "",
  ].filter(Boolean).join(" "));

  async function refresh() { status = await send({ type: "ankiStatus" }).catch(() => null); }
  async function loadTracked() {
    const out: typeof tracked = [];
    for (const l of LANGUAGES) for (const w of await send({ type: "listStatus", lang: l.id, status: "tracked" })) out.push({ lang: l.id, word: w });
    tracked = out;
  }
  onMount(() => {
    refresh();
    loadTracked();
    const onChange = (c: Record<string, unknown>) => { if ("ankiStatus" in c) refresh(); };
    browser.storage.onChanged.addListener(onChange);
    return () => browser.storage.onChanged.removeListener(onChange);
  });

  async function act(fn: () => Promise<AnkiStatus>) {
    busy = true;
    try { status = await fn(); } finally { busy = false; }
  }
  const sync = () => act(() => send({ type: "ankiSync" }));
  const login = () => act(async () => {
    const s = await send({ type: "ankiLogin", username, password, endpoint: endpoint.trim() || undefined });
    if (s.state !== "loggedOut") password = "";   // keep it after a failed attempt, to fix a typo
    return s;
  });
  const logout = () => act(() => send({ type: "ankiLogout" }));
  const resolve = (direction: "upload" | "download") => act(async () => {
    const s = await send({ type: "ankiResolve", direction });
    return s.state === "ready" ? send({ type: "ankiSync" }) : s;   // then send any saved cards
  });

  async function saveTracked(item: (typeof tracked)[number]) {
    await send({ type: "saveCard", lang: item.lang, word: item.word, sentence: "", url: "" });
    item.saved = "saved; it goes to Anki with the next sync";
    tracked = [...tracked];
  }

  function setNoteType(i: number, key: "noteType" | "field", value: string) {
    const list = settings.anki.noteTypes.map((m) => ({ ...m }));
    list[i][key] = value;
    save("anki.noteTypes", list.filter((m) => m.noteType && m.field));
  }
  const addNoteType = () => save("anki.noteTypes", [...settings.anki.noteTypes, { noteType: "Note type", field: "Field", lang: "zh" }]);
  const removeNoteType = (i: number) => save("anki.noteTypes", settings.anki.noteTypes.filter((_, j) => j !== i));
</script>

<section>
  <h2>Anki</h2>
  <label class="row"><input type="checkbox" data-setting="anki.enabled" checked={settings.anki.enabled} disabled={locked("anki.enabled")}
    onchange={(e) => save("anki.enabled", (e.currentTarget as HTMLInputElement).checked)} />
    Take word statuses from my Anki reviews, and save words as cards</label>
  <p class="muted">Wordfinch keeps its own copy of your Anki collection (synced with AnkiWeb like any other device). A word is
    known when one of its cards has an interval of {settings.anki.knownInterval} days or more, and learning once you've studied it.</p>

  {#if settings.anki.enabled}
    <p data-anki-state class:warn={status && ["noHelper", "error", "offline", "fullSyncRequired"].includes(status.state)}>{stateText}</p>

    {#if status?.state === "fullSyncRequired"}
      <div class="choice">
        <p>{status.message}</p>
        {#if status.fullSync === "both"}
          <p><button data-anki-download disabled={busy} onclick={() => resolve("download")}>Keep AnkiWeb's collection</button>
            Replaces Wordfinch's copy with AnkiWeb's. Usually the right choice: AnkiWeb has what your other devices synced.
            Cards saved in Wordfinch that hadn't reached AnkiWeb yet are sent again afterwards.</p>
        {/if}
        <p><button data-anki-upload class="danger" disabled={busy} onclick={() => resolve("upload")}>Replace AnkiWeb with Wordfinch's copy</button>
          {status.fullSync === "both" ? "Overwrites your collection on AnkiWeb, and on every device the next time it syncs." : "AnkiWeb is empty; this puts Wordfinch's copy there."}
          {#if status.localCards !== undefined}Wordfinch's copy has {status.localCards} card{status.localCards === 1 ? "" : "s"}.{/if}</p>
      </div>
    {/if}

    {#if status?.state === "loggedOut"}
      <form class="row" onsubmit={(e) => { e.preventDefault(); login(); }}>
        <input data-anki-user type="text" autocomplete="username" placeholder="AnkiWeb email (or username)" bind:value={username} />
        <input data-anki-pass type="password" autocomplete="current-password" placeholder="password" bind:value={password} />
        <button class="primary" type="submit" disabled={busy || !username || !password}>Log in</button>
      </form>
      <details class="small"><summary>Own sync server</summary>
        <input data-anki-endpoint type="url" placeholder="https://sync.example.com/ (leave empty for AnkiWeb)" bind:value={endpoint} style="width: 100%" />
      </details>
      <p class="muted small">Only a sync key is stored (by wordfinch-helper, readable by you only), never the password.</p>
    {:else if status && status.state !== "noHelper"}
      <div class="row">
        <button data-anki-sync disabled={busy || status.state === "syncing"} onclick={sync}>Sync now</button>
        <button disabled={busy} onclick={logout}>Log out of AnkiWeb</button>
      </div>
    {/if}

    <div class="grid">
      <label for="deck">Deck for new cards</label>
      <input id="deck" type="text" data-setting="anki.deck" value={settings.anki.deck} disabled={locked("anki.deck")}
        onchange={(e) => save("anki.deck", (e.currentTarget as HTMLInputElement).value.trim() || "wordfinch")} />
      <label for="known">Known from an interval of (days)</label>
      <input id="known" type="number" min="1" data-setting="anki.knownInterval" value={settings.anki.knownInterval} disabled={locked("anki.knownInterval")}
        onchange={(e) => save("anki.knownInterval", Math.max(1, Math.round(Number((e.currentTarget as HTMLInputElement).value))))} />
      <label for="media">Sync media</label>
      <span><input id="media" type="checkbox" data-setting="anki.syncMedia" checked={settings.anki.syncMedia} disabled={locked("anki.syncMedia")}
        onchange={(e) => save("anki.syncMedia", (e.currentTarget as HTMLInputElement).checked)} />
        <span class="muted small">screenshots and audio in cards reach AnkiWeb; your decks' audio and images are downloaded too</span></span>
      <label for="every">Sync every (minutes)</label>
      <input id="every" type="number" min="1" data-setting="anki.syncMinutes" value={settings.anki.syncMinutes} disabled={locked("anki.syncMinutes")}
        onchange={(e) => save("anki.syncMinutes", Math.max(1, Math.round(Number((e.currentTarget as HTMLInputElement).value))))} />
    </div>

    <h2>Note types</h2>
    <p class="muted">Wordfinch finds the word in fields named Word, Hanzi or Simplified. For other note types, name the field here.</p>
    {#each settings.anki.noteTypes as m, i}
      <div class="row">
        <input type="text" aria-label="Note type" value={m.noteType} disabled={locked("anki.noteTypes")} onchange={(e) => setNoteType(i, "noteType", (e.currentTarget as HTMLInputElement).value)} />
        <input type="text" aria-label="Field" value={m.field} disabled={locked("anki.noteTypes")} onchange={(e) => setNoteType(i, "field", (e.currentTarget as HTMLInputElement).value)} />
        <button disabled={locked("anki.noteTypes")} onclick={() => removeNoteType(i)}>Remove</button>
      </div>
    {/each}
    <button disabled={locked("anki.noteTypes")} onclick={addNoteType}>Add a note type</button>
  {/if}
</section>

<section data-tracked>
  <h2>Tracked words</h2>
  {#if tracked.length === 0}
    <p class="muted">Words you track (press <kbd>t</kbd> in the popup) are listed here, to save as cards later.</p>
  {:else}
    <ul>
      {#each tracked as item}
        <li class="row">
          <span class="word">{item.word}</span>
          {#if item.saved}<span class="muted">{item.saved}</span>
          {:else}<button data-save-tracked={item.word} onclick={() => saveTracked(item)}>Save card</button>{/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  section { margin: 0 0 22px; padding: 14px 16px; border: 1px solid var(--wordfinch-surface0); border-radius: 10px; background: var(--wordfinch-mantle); }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
  .grid { display: grid; grid-template-columns: max-content 12em; gap: 6px 16px; align-items: center; margin: 10px 0; }
  .warn { color: var(--wordfinch-peach); }
  .choice { padding: 8px 10px; border: 1px solid var(--wordfinch-peach); border-radius: 8px; margin: 8px 0; }
  .choice p { margin: 6px 0; }
  .danger { border-color: var(--wordfinch-red); color: var(--wordfinch-red); }
  .small { font-size: 12px; }
  ul { list-style: none; padding: 0; margin: 0; }
  .word { font-size: 18px; min-width: 5em; }
</style>
