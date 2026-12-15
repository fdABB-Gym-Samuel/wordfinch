<script lang="ts">
  import { onMount } from "svelte";
  import { send, sendToTab } from "../core/messages";
  import type { Score } from "../core/score";
  import { loadSettings, saveSettings, type Settings } from "../core/settings";
  import type { Status } from "../core/types";
  import type { AnkiStatus } from "../core/anki-sync";

  interface Bulk { tabId: number; lang: string; previous: Record<string, Status> }

  let tabId = $state<number | null>(null);
  let host = $state("");
  let score = $state<Score | null>(null);
  let settings = $state<Settings | null>(null);
  let bulk = $state<Bulk | null>(null);
  let message = $state("");
  let loaded = $state(false);
  let anki = $state<AnkiStatus | null>(null);
  let video = $state<{ state: string | null } | null>(null);
  /** Languages with a dictionary installed (none: point to the setup guide). */
  let installed = $state<string[] | null>(null);
  const ANKI_TEXT: Record<string, string> = {
    noHelper: "helper not installed", loggedOut: "not logged in", syncing: "syncing…", offline: "offline",
    fullSyncRequired: "needs a choice (see settings)", error: "error (see settings)",
  };
  const ago = (iso: string | null) => {
    if (!iso) return "";
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    return m < 1 ? "synced just now" : m < 60 ? `synced ${m} min ago` : `synced ${Math.round(m / 60)} h ago`;
  };
  const ankiText = $derived(!anki ? "" : ANKI_TEXT[anki.state] ?? (ago(anki.lastSync) || "ready"));
  async function syncAnki() { anki = { ...anki!, state: "syncing" }; anki = await send({ type: "ankiSync" }).catch(() => anki); }

  const enabled = $derived(!!settings && !settings.disabledSites.includes(host));

  onMount(async () => {
    void send({ type: "installedLanguages" }).then((l) => { installed = l; }, () => {});
    const q = new URLSearchParams(location.search).get("tab");
    tabId = q ? Number(q) : ((await browser.tabs.query({ active: true, currentWindow: true }))[0]?.id ?? null);
    settings = await loadSettings();
    if (settings.anki.enabled) anki = await send({ type: "ankiStatus" }).catch(() => null);
    if (tabId !== null) {
      try { host = new URL((await browser.tabs.get(tabId)).url ?? "").hostname; } catch { host = ""; }
      score = await sendToTab(tabId, { type: "getScore" }).catch(() => null);
      video = await sendToTab(tabId, { type: "getVideo" }).catch(() => null);
      const { lastBulk } = await browser.storage.session.get("lastBulk");
      bulk = (lastBulk as Bulk | undefined)?.tabId === tabId ? (lastBulk as Bulk) : null;
    }
    loaded = true;
  });

  async function markKnown() {
    if (tabId === null) return;
    const found = await sendToTab(tabId, { type: "collectUnknown" }).catch(() => null);
    if (!found || !found.keys.length) { message = "No unknown words on this page."; return; }
    const previous = await send({ type: "setStatus", lang: found.lang, changes: Object.fromEntries(found.keys.map((k) => [k, "known" as Status])) });
    bulk = { tabId, lang: found.lang, previous };
    await browser.storage.session.set({ lastBulk: $state.snapshot(bulk) });
    message = `Marked ${found.keys.length} words known.`;
    score = await sendToTab(tabId, { type: "getScore" }).catch(() => score);
  }

  async function undo() {
    if (!bulk) return;
    await send({ type: "setStatus", lang: bulk.lang, changes: $state.snapshot(bulk.previous) });
    await browser.storage.session.remove("lastBulk");
    message = "Undone.";
    bulk = null;
  }

  async function toggleSite() {
    if (!settings || !host) return;
    const sites = enabled ? [...settings.disabledSites, host] : settings.disabledSites.filter((h) => h !== host);
    await saveSettings({ disabledSites: sites });
    settings = await loadSettings();
    if (settings.anki.enabled) anki = await send({ type: "ankiStatus" }).catch(() => null);
    message = "Reload the page to apply.";
  }
</script>

<main data-loaded={loaded ? "" : undefined}>
  {#if installed && !installed.length}
    <p class="setup" data-setup-note>Wordfinch has no dictionary yet, so it can't read any language.
      <a href="/setup.html" target="_blank" data-open-setup>Set up Wordfinch</a></p>
  {/if}
  <div class="score" data-score>
    <span class="big">{score && score.percent !== null ? `${score.percent}%` : "—"}</span>
    <span class="muted">understood</span>
  </div>
  {#if video?.state === "none"}
    <p class="muted" data-video-note>This video has no subtitles in a language you learn, so Wordfinch leaves it alone.</p>
  {:else if video?.state === "noDictionary"}
    <p class="muted" data-video-note>This video's subtitles are in a language whose dictionary isn't installed.
      <a href="/setup.html" target="_blank">Add it</a></p>
  {/if}
  <p data-unknown class="muted">
    {#if score && score.total}{score.unknownUnique} unknown words on this page{:else}No text in a supported language here.{/if}
  </p>

  <div class="actions">
    <button class="primary" data-bulk-known onclick={markKnown} disabled={!score?.unknownUnique}>Mark remaining unknown as known</button>
    {#if bulk}<button data-undo onclick={undo}>Undo</button>{/if}
  </div>
  {#if message}<p class="muted msg">{message}</p>{/if}

  {#if host}
    <label class="site">
      <input type="checkbox" data-site-toggle checked={enabled} onchange={toggleSite} />
      Enabled on {host}
    </label>
  {/if}
  {#if anki}
    <p class="anki muted" data-anki-line>Anki: {ankiText}
      <button class="mini" title="Sync with Anki now" disabled={anki.state === "syncing" || anki.state === "noHelper"} onclick={syncAnki}>↻</button></p>
  {/if}
  <p><a href="#options" onclick={(e) => { e.preventDefault(); browser.runtime.openOptionsPage(); }}>Settings</a>
    · <a href="/player.html" target="_blank" data-open-player>Watch a video file</a>
    · <a href="/setup.html" target="_blank">Setup guide</a></p>
</main>

<style>
  main { width: 300px; padding: 14px 16px; }
  .setup { margin: 0 0 10px; padding: 8px 10px; border-radius: 8px; background: var(--wordfinch-surface0); }
  .score { display: flex; align-items: baseline; gap: 8px; }
  .big { font-size: 34px; font-weight: 600; }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; margin: 10px 0; }
  .msg { margin: 0 0 8px; }
  .site { display: flex; align-items: center; gap: 6px; margin: 10px 0 4px; }
  p { margin: 4px 0; }
  .anki { display: flex; align-items: center; gap: 6px; }
  .mini { padding: 0 6px; }
</style>
