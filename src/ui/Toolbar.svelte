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
  }
  /** Wordfinch on or off everywhere: open pages follow at once. */
  const on = $derived(settings?.enabled ?? true);
  async function toggleAll() {
    await saveSettings({ enabled: !on });
    settings = await loadSettings();
  }
</script>

<main data-loaded={loaded ? "" : undefined}>
  <header>
    <img src="/icon/32.png" alt="" width="22" height="22" />
    <strong>Wordfinch</strong>
    <button class="switch" role="switch" aria-checked={on} data-enabled-toggle onclick={toggleAll}
      title={on ? "Turn Wordfinch off everywhere" : "Turn Wordfinch on"}>
      <span class="track" aria-hidden="true"><span class="knob"></span></span>{on ? "On" : "Off"}
    </button>
  </header>
  {#if !on}
    <p class="off" data-off-note>Wordfinch is off: no page is read, nothing is underlined. Turn it on to read again.</p>
  {/if}

  {#if installed && !installed.length}
    <p class="setup" data-setup-note>Wordfinch has no dictionary yet, so it can't read any language.
      <a href="/setup.html" target="_blank" data-open-setup>Set up Wordfinch</a></p>
  {/if}

  {#if on}
  <section class="score" data-score aria-live="polite">
    {#if score && score.percent !== null}
      <div class="figure"><span class="big">{score.percent}%</span><span class="muted">understood</span></div>
      <div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow={score.percent} aria-label="Share of words you know">
        <span style="width: {score.percent}%"></span>
      </div>
    {:else}
      <div class="figure"><span class="big dim">–</span><span class="muted">understood</span></div>
    {/if}
    <p data-unknown class="muted">
      {#if score && score.total}{score.unknownUnique} unknown word{score.unknownUnique === 1 ? "" : "s"} on this page{:else}No text in a language you've installed here.{/if}
    </p>
  </section>

  {#if video?.state === "none"}
    <p class="note" data-video-note>This video has no subtitles in a language you learn, so Wordfinch leaves it alone.</p>
  {:else if video?.state === "noDictionary"}
    <p class="note" data-video-note>This video's subtitles are in a language whose dictionary isn't installed.
      <a href="/setup.html" target="_blank">Add it</a></p>
  {/if}

  <div class="actions">
    <button class="primary" data-bulk-known onclick={markKnown} disabled={!score?.unknownUnique}>Mark the rest as known</button>
    {#if bulk}<button data-undo onclick={undo}>Undo</button>{/if}
  </div>
  {#if message}<p class="msg" role="status">{message}</p>{/if}
  {/if}

  {#if host}
    <label class="site">
      <input type="checkbox" data-site-toggle checked={enabled} disabled={!on} onchange={toggleSite} />
      <span>Read words on <span class="site-host" title={host}>{host}</span></span>
    </label>
  {/if}
  {#if anki}
    <p class="anki" data-anki-line data-state={anki.state}>
      <span class="dot" aria-hidden="true"></span>
      <span>Anki: {ankiText}</span>
      <button class="mini" title="Sync with Anki now" aria-label="Sync with Anki now"
        disabled={anki.state === "syncing" || anki.state === "noHelper"} onclick={syncAnki}>↻</button>
    </p>
  {/if}
  <nav>
    <a href="#options" onclick={(e) => { e.preventDefault(); browser.runtime.openOptionsPage(); }}>Settings</a>
    <a href="/player.html" target="_blank" data-open-player>Watch a video file</a>
    <a href="/setup.html" target="_blank">Setup guide</a>
  </nav>
</main>

<style>
  main { width: 320px; padding: 14px 16px 12px; display: flex; flex-direction: column; gap: 12px; }
  header { display: flex; align-items: center; gap: 8px; }
  header strong { font-size: 15px; }
  /* the main switch: Wordfinch on or off everywhere */
  .switch { margin-left: auto; display: inline-flex; align-items: center; gap: 7px; padding: 3px 8px 3px 4px; border-radius: 999px;
    font-size: 12.5px; font-weight: 600; background: var(--wordfinch-surface0); }
  .switch .track { width: 28px; height: 16px; border-radius: 999px; background: var(--wordfinch-surface2, var(--wordfinch-surface1));
    position: relative; transition: background-color 150ms var(--wf-ease, ease); }
  .switch .knob { position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--wordfinch-text);
    transition: transform 150ms var(--wf-ease, ease); }
  .switch[aria-checked="true"] .track { background: var(--wordfinch-accent); }
  .switch[aria-checked="true"] .knob { transform: translateX(12px); background: var(--wordfinch-on-accent); }
  .off { margin: 10px 0 0; padding: 8px 10px; border-radius: 8px; font-size: 13px; color: var(--wordfinch-subtext1);
    background: var(--wordfinch-mantle); border: 1px solid var(--wordfinch-surface0); }
  .site-host { font-weight: 600; overflow-wrap: anywhere; }
  @media (prefers-reduced-motion: reduce) { .switch .track, .switch .knob { transition: none; } }
  .setup { margin: 0; padding: 10px 12px; border-radius: var(--wf-radius); background: var(--wordfinch-surface0); }
  .score { padding: 12px 14px; border-radius: var(--wf-radius-lg); background: var(--wordfinch-mantle); border: 1px solid var(--wordfinch-surface0); }
  .figure { display: flex; align-items: baseline; gap: 8px; }
  .big { font-size: 36px; font-weight: 650; line-height: 1.1; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
  .big.dim { color: var(--wordfinch-overlay1); }
  .meter { height: 6px; margin: 10px 0 8px; border-radius: 99px; background: color-mix(in srgb, var(--wordfinch-red) 30%, var(--wordfinch-surface0)); overflow: hidden; }
  .meter span { display: block; height: 100%; border-radius: inherit; background: var(--wordfinch-green); transition: width 400ms var(--wf-ease); }
  .score p { margin: 6px 0 0; font-size: 13px; }
  .note { margin: 0; font-size: 13px; color: var(--wordfinch-subtext1); }
  .actions { display: flex; gap: 8px; }
  .actions .primary { flex: 1; padding: 7px 10px; }
  .msg { margin: -4px 0 0; font-size: 13px; color: var(--wordfinch-subtext1); }
  .site { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }
  .anki { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 13px; color: var(--wordfinch-subtext1); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--wordfinch-green); flex: none; }
  .anki[data-state="syncing"] .dot { background: var(--wordfinch-blue); }
  .anki[data-state="offline"] .dot, .anki[data-state="loggedOut"] .dot, .anki[data-state="fullSyncRequired"] .dot { background: var(--wordfinch-peach); }
  .anki[data-state="noHelper"] .dot, .anki[data-state="oldHelper"] .dot, .anki[data-state="error"] .dot { background: var(--wordfinch-red); }
  .mini { margin-left: auto; padding: 0 7px; line-height: 22px; }
  nav { display: flex; gap: 14px; padding-top: 10px; border-top: 1px solid var(--wordfinch-surface0); font-size: 13px; }
  nav a { color: var(--wordfinch-subtext1); text-decoration: none; }
  nav a:hover { color: var(--wordfinch-accent); text-decoration: underline; }
</style>
