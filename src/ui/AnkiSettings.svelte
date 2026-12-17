<script lang="ts">
  import { onMount } from "svelte";
  import type { AnkiStatus } from "../core/anki-sync";
  import { browserConsent, FOR_ANKIWEB } from "../core/data-consent";
  import { send } from "../core/messages";
  import { keyLabel, type Settings } from "../core/settings";
  import { LANGUAGES } from "../packs/detect";
  import HelperDownload from "./HelperDownload.svelte";
  import Info from "./Info.svelte";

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
  /** Installed languages: each can have its own deck. */
  let installed = $state<string[]>([]);
  const refreshLangs = async () => { installed = await send({ type: "installedLanguages" }).catch(() => []); };
  const setDeck = (lang: string, deck: string) => save("anki.decks", { ...settings.anki.decks, [lang]: deck.trim() });

  const STATE_TEXT: Record<string, string> = {
    off: "Anki is off.",
    noHelper: "wordfinch-helper isn't installed (or the browser can't find it).",
    oldHelper: "",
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
  const connect = $derived(settings.anki.via === "ankiconnect");
  const stateText = $derived(!status ? "" : [
    (connect && status.state === "ready" ? "Connected to Anki." : STATE_TEXT[status.state]) || status.message,
    status.state !== "fullSyncRequired" && status.message && status.message !== STATE_TEXT[status.state]
      && status.message !== "not logged in to AnkiWeb" && status.state !== "noHelper" ? status.message : "",
    status.lastSync && !connect ? `Last sync ${when(status.lastSync)}.` : "",
    status.queued ? `${status.queued} card${status.queued === 1 ? "" : "s"} waiting to be sent.` : "",
  ].filter(Boolean).join(" "));

  async function refresh() { status = await send({ type: "ankiStatus" }).catch(() => null); }
  async function loadTracked() {
    const out: typeof tracked = [];
    for (const l of LANGUAGES) for (const w of await send({ type: "listStatus", lang: l.id, status: "tracked" })) out.push({ lang: l.id, word: w });
    tracked = out;
  }
  onMount(() => {
    void refreshLangs();
    const onLangs = (m: unknown) => { if ((m as { type?: string })?.type === "languagesChanged") void refreshLangs(); };
    browser.runtime.onMessage.addListener(onLangs);
    refresh();
    loadTracked();
    const onChange = (c: Record<string, unknown>) => { if ("ankiStatus" in c) refresh(); };
    browser.storage.onChanged.addListener(onChange);
    return () => { browser.storage.onChanged.removeListener(onChange); browser.runtime.onMessage.removeListener(onLangs); };
  });

  async function act(fn: () => Promise<AnkiStatus>) {
    busy = true;
    try { status = await fn(); } finally { busy = false; }
  }
  const sync = () => act(() => send({ type: "ankiSync" }));
  const login = () => act(async () => {
    // Firefox asks whether the login and cards may go to AnkiWeb (asked right in the click)
    if (!(await browserConsent().ask(FOR_ANKIWEB))) return (await send({ type: "ankiStatus" }));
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

  function setNoteType(i: number, key: "noteType" | "field" | "lang", value: string) {
    const list = settings.anki.noteTypes.map((m) => ({ ...m }));
    list[i][key] = value;
    save("anki.noteTypes", list.filter((m) => m.noteType && m.field));
  }
  const addNoteType = () => save("anki.noteTypes", [...settings.anki.noteTypes, { noteType: "Note type", field: "Field", lang: "" }]);
  const removeNoteType = (i: number) => save("anki.noteTypes", settings.anki.noteTypes.filter((_, j) => j !== i));
</script>

<section id="anki">
  <h2>Anki</h2>
  <div class="row"><label class="row inline"><input type="checkbox" data-setting="anki.enabled" checked={settings.anki.enabled} disabled={locked("anki.enabled")}
    onchange={(e) => save("anki.enabled", (e.currentTarget as HTMLInputElement).checked)} />
    Take word statuses from my Anki reviews, and save words as cards</label>
    <Info>A word is known when one of its cards has an interval of {settings.anki.knownInterval} days or more, and
      learning once you've studied it. Words you save from the popup (<kbd>{keyLabel(settings.keys.save)}</kbd>) become cards in your deck.</Info></div>

  {#if settings.anki.enabled}
    <fieldset class="via" disabled={locked("anki.via")}>
      <label class="row"><input type="radio" name="via" value="ankiconnect" data-setting="anki.via-ankiconnect" checked={connect}
        onchange={() => save("anki.via", "ankiconnect")} />
        <span><strong>Desktop Anki</strong> (with the <a href="https://ankiweb.net/shared/info/2055492159" target="_blank" rel="noreferrer">AnkiConnect</a>
          add-on). Nothing else to install; Anki has to be open for statuses to update and cards to arrive.</span></label>
      <label class="row"><input type="radio" name="via" value="helper" data-setting="anki.via-helper" checked={!connect}
        onchange={() => save("anki.via", "helper")} />
        <span><strong>wordfinch-helper</strong>: Wordfinch keeps its own copy of your collection, synced with AnkiWeb like any
          other device, so desktop Anki needn't be running. Needs a small program, installed once.</span></label>
    </fieldset>

    <p data-anki-state class:warn={status && ["noHelper", "oldHelper", "error", "offline", "fullSyncRequired"].includes(status.state)}>{stateText}</p>

    {#if !connect && (status?.state === "noHelper" || status?.state === "oldHelper")}
      <HelperDownload old={status.state === "oldHelper"} onFound={(s) => { status = s; }} />
    {/if}
    {#if connect && status && status.state !== "ready" && status.state !== "syncing"}
      <p class="muted small">In Anki: <em>Tools → Add-ons → Get Add-ons…</em>, code <code>2055492159</code>, then restart Anki.
        The first time, Anki asks whether to allow Wordfinch.</p>
    {/if}

    {#if !connect && status?.state === "fullSyncRequired"}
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

    {#if connect}
      <div class="row"><button data-anki-sync disabled={busy || status?.state === "syncing"} onclick={sync}>Sync now</button></div>
    {:else if status?.state === "loggedOut"}
      <form class="row" onsubmit={(e) => { e.preventDefault(); login(); }}>
        <input data-anki-user type="text" autocomplete="username" placeholder="AnkiWeb email (or username)" bind:value={username} />
        <input data-anki-pass type="password" autocomplete="current-password" placeholder="password" bind:value={password} />
        <button class="primary" type="submit" disabled={busy || !username || !password}>Log in</button>
      </form>
      <details class="small"><summary>Own sync server</summary>
        <input data-anki-endpoint type="url" placeholder="https://sync.example.com/ (leave empty for AnkiWeb)" bind:value={endpoint} style="width: 100%" />
      </details>
      <p class="muted small">Only a sync key is stored (by wordfinch-helper, readable by you only), never the password.</p>
    {:else if status && status.state !== "noHelper" && status.state !== "oldHelper"}
      <div class="row">
        <button data-anki-sync disabled={busy || status.state === "syncing"} onclick={sync}>Sync now</button>
        <button disabled={busy} onclick={logout}>Log out of AnkiWeb</button>
      </div>
    {/if}

    <div class="grid">
      <label for="deck">Deck for new cards</label>
      <input id="deck" type="text" data-setting="anki.deck" value={settings.anki.deck} disabled={locked("anki.deck")}
        onchange={(e) => save("anki.deck", (e.currentTarget as HTMLInputElement).value.trim() || "wordfinch")} />
      {#each LANGUAGES.filter((l) => installed.includes(l.id)) as l (l.id)}
        <label class="per-lang" for="deck-{l.id}">{l.name} cards</label>
        <input id="deck-{l.id}" type="text" data-setting="anki.decks.{l.id}" value={settings.anki.decks[l.id] ?? ""}
          placeholder="{settings.anki.deck} (the deck above)" disabled={locked("anki.decks")}
          onchange={(e) => setDeck(l.id, (e.currentTarget as HTMLInputElement).value)} />
      {/each}
      <label for="known">Known from an interval of (days)</label>
      <input id="known" type="number" min="1" data-setting="anki.knownInterval" value={settings.anki.knownInterval} disabled={locked("anki.knownInterval")}
        onchange={(e) => save("anki.knownInterval", Math.max(1, Math.round(Number((e.currentTarget as HTMLInputElement).value))))} />
      {#if connect}
      <label for="acurl">AnkiConnect address</label>
      <input id="acurl" type="url" data-setting="anki.ankiConnectUrl" value={settings.anki.ankiConnectUrl} disabled={locked("anki.ankiConnectUrl")}
        onchange={(e) => save("anki.ankiConnectUrl", (e.currentTarget as HTMLInputElement).value.trim() || "http://127.0.0.1:8765")} />
      {:else}
      <label for="media">Sync media</label>
      <span><input id="media" type="checkbox" data-setting="anki.syncMedia" checked={settings.anki.syncMedia} disabled={locked("anki.syncMedia")}
        onchange={(e) => save("anki.syncMedia", (e.currentTarget as HTMLInputElement).checked)} />
        <span class="muted small">screenshots and audio in cards reach AnkiWeb; your decks' audio and images are downloaded too</span></span>
      {/if}
      <label for="clips">Video clips</label>
      <span><input id="clips" type="checkbox" data-setting="anki.videoClips" checked={settings.anki.videoClips} disabled={locked("anki.videoClips")}
        onchange={(e) => save("anki.videoClips", (e.currentTarget as HTMLInputElement).checked)} />
        <span class="muted small">cards from videos get a short clip of the line (a few hundred kB), shown where the screenshot is;
          not from copy-protected sites (Netflix, Crunchyroll)</span></span>
      <label for="every">{connect ? "Check Anki every (minutes)" : "Sync every (minutes)"}</label>
      <input id="every" type="number" min="1" data-setting="anki.syncMinutes" value={settings.anki.syncMinutes} disabled={locked("anki.syncMinutes")}
        onchange={(e) => save("anki.syncMinutes", Math.max(1, Math.round(Number((e.currentTarget as HTMLInputElement).value))))} />
    </div>

    <div class="head"><h2>Note types</h2>
      <Info>Wordfinch finds the word in a field named Word (or Hanzi or Simplified), and counts it for each of your
        languages whose dictionary has it. For other note types, name the field (and optionally the language) here.</Info></div>
    {#each settings.anki.noteTypes as m, i}
      <div class="row">
        <input type="text" aria-label="Note type" value={m.noteType} disabled={locked("anki.noteTypes")} onchange={(e) => setNoteType(i, "noteType", (e.currentTarget as HTMLInputElement).value)} />
        <input type="text" aria-label="Field" value={m.field} disabled={locked("anki.noteTypes")} onchange={(e) => setNoteType(i, "field", (e.currentTarget as HTMLInputElement).value)} />
        <select aria-label="Language" value={m.lang} disabled={locked("anki.noteTypes")} onchange={(e) => setNoteType(i, "lang", (e.currentTarget as HTMLSelectElement).value)}>
          <option value="">any language</option>
          {#each LANGUAGES as l}<option value={l.id}>{l.name}</option>{/each}
        </select>
        <button disabled={locked("anki.noteTypes")} onclick={() => removeNoteType(i)}>Remove</button>
      </div>
    {/each}
    <button disabled={locked("anki.noteTypes")} onclick={addNoteType}>Add a note type</button>
  {/if}
</section>

<section data-tracked>
  <h2>Tracked words</h2>
  {#if tracked.length === 0}
    <p class="muted">Words you track (press <kbd>{keyLabel(settings.keys.track)}</kbd> in the popup) are listed here, to save as cards later.</p>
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
  .head { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin: 0 0 10px; }
  .head h2 { margin: 0; }
  .inline { margin: 0; }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
  .grid { display: grid; grid-template-columns: max-content minmax(12em, 1fr); gap: 8px 18px; align-items: center; margin: 12px 0; }
  .grid input[type="text"], .grid input[type="number"], .grid input[type="url"] { width: 14em; }
  /* a language's own deck: under the general one, a step in */
  .per-lang { padding-left: 14px; color: var(--wordfinch-subtext0); font-size: 13px; }
  .grid input::placeholder { font-size: 12.5px; }
  .warn { color: var(--wordfinch-peach); }
  .via { border: 0; padding: 0; margin: 8px 0; }
  .via .row { align-items: flex-start; flex-wrap: nowrap; gap: 10px; padding: 8px 10px; margin: 0 0 6px; border-radius: var(--wf-radius);
    border: 1px solid var(--wordfinch-surface0); cursor: pointer; }
  .via .row:has(input:checked) { border-color: var(--wordfinch-accent); background: color-mix(in srgb, var(--wordfinch-accent) 7%, transparent); }
  .via .row input { margin-top: 3px; flex: none; }
  .choice { padding: 8px 10px; border: 1px solid var(--wordfinch-peach); border-radius: 8px; margin: 8px 0; }
  .choice p { margin: 6px 0; }
  .danger { border-color: var(--wordfinch-red); color: var(--wordfinch-red); }
  .small { font-size: 12px; }
  ul { list-style: none; padding: 0; margin: 0; }
  .word { font-size: 18px; min-width: 5em; }
</style>
