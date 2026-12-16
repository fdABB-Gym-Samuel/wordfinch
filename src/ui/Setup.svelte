<script lang="ts">
  // The setup guide: opened on first install, and from the toolbar and settings. Each step can be
  // done here or skipped; everything can be changed later in the settings.
  import { onMount } from "svelte";
  import type { AnkiStatus } from "../core/anki-sync";
  import { send } from "../core/messages";
  import { saveSettings } from "../core/settings";
  import { LANGUAGES } from "../packs/detect";
  import Catalogue from "./Catalogue.svelte";
  import HelperDownload from "./HelperDownload.svelte";

  let installed = $state<string[]>([]);
  let anki = $state<AnkiStatus | null>(null);
  let via = $state<"ankiconnect" | "helper" | null>(null);
  let checking = $state(false);

  /** Turn Anki on the chosen way and try it right away. */
  async function useAnki(how: "ankiconnect" | "helper") {
    via = how;
    checking = true;
    try {
      await saveSettings({ anki: { enabled: true, via: how } });
      anki = await send({ type: "ankiSync" });
    } finally { checking = false; }
  }
  const ANKI_OK = ["ready", "loggedOut", "syncing", "fullSyncRequired"];
  const tryLang = $derived(LANGUAGES.find((l) => l.id === installed[0]));

  const refresh = async () => { installed = await send({ type: "installedLanguages" }).catch(() => []); };
  onMount(() => {
    void refresh();
    void send({ type: "ankiStatus" }).then((s) => { anki = s; }).catch(() => {});
    const l = (m: unknown) => { if ((m as { type?: string })?.type === "languagesChanged") void refresh(); };
    browser.runtime.onMessage.addListener(l);
    return () => browser.runtime.onMessage.removeListener(l);
  });
  const openSettings = (e: Event) => { e.preventDefault(); void browser.runtime.openOptionsPage(); };
</script>

<main>
  <h1>Set up Wordfinch</h1>
  <p class="lead">Wordfinch underlines every word in the language you're learning, by how well you know it, on any page and in
    videos. Click a word for its dictionary entry. A few steps get it ready; only the first is needed.</p>

  <section data-step="dictionary">
    <h2><span class="n">1</span> Add a dictionary {#if installed.length}<span class="done" data-step-done>done</span>{/if}</h2>
    <p>Wordfinch reads a language only once its dictionary is installed. It's downloaded once from its sources and kept in
      your browser; after that everything works offline.</p>
    <Catalogue show="dictionaries" />
  </section>

  <section data-step="lists">
    <h2><span class="n">2</span> Mark the words you already know <span class="optional">optional</span></h2>
    <p>So the words you know aren't underlined: mark whole levels of a list as known, or as words to learn. You can also
      mark words one by one as you read (<kbd>3</kbd> in the popup is “known”), or import your own list in the
      <a href="#settings" onclick={openSettings}>settings</a>.</p>
    <Catalogue show="lists" />
  </section>

  <section data-step="anki">
    <h2><span class="n">3</span> Connect Anki <span class="optional">optional</span>
      {#if anki && ANKI_OK.includes(anki.state)}<span class="done" data-step-done>connected</span>{/if}</h2>
    <p>With Anki connected, your reviews decide which words count as known, and <strong>Save card</strong> (<kbd>s</kbd> in the
      popup) adds cards with the sentence, and on videos a screenshot and the line's audio. Two ways:</p>
    <div class="ways">
      <div class="way" class:chosen={via === "ankiconnect"}>
        <h3>Desktop Anki</h3>
        <p>If you use Anki on this computer: install the <a href="https://ankiweb.net/shared/info/2055492159" target="_blank" rel="noreferrer">AnkiConnect</a>
          add-on in Anki (<em>Tools → Add-ons → Get Add-ons…</em>, code <code>2055492159</code>) and restart Anki. Anki has to be
          open for Wordfinch to see your reviews; cards you save wait until it is.</p>
        <button data-use-ankiconnect disabled={checking} onclick={() => useAnki("ankiconnect")}>Use desktop Anki</button>
      </div>
      <div class="way" class:chosen={via === "helper"}>
        <h3>wordfinch-helper</h3>
        <p>Wordfinch keeps its own copy of your collection, synced with AnkiWeb like your phone, so desktop Anki needn't be
          running. It needs a small free program, installed once (the browser can't install programs itself).</p>
        <button data-use-helper disabled={checking} onclick={() => useAnki("helper")}>Use wordfinch-helper</button>
      </div>
    </div>
    {#if anki && via && !(via === "helper" && !checking && (anki.state === "noHelper" || anki.state === "oldHelper"))}
      <p data-setup-anki-state>
        {#if checking}Checking…
        {:else if anki.state === "ready" || anki.state === "syncing"}Connected. {via === "ankiconnect" ? "" : "Your collection syncs in the background."}
        {:else if anki.state === "loggedOut"}wordfinch-helper is installed. Log in to AnkiWeb in the <a href="#settings" onclick={openSettings}>settings</a>
          (only a sync key is kept, never your password).
        {:else}{anki.message || "Not connected yet."}{/if}
      </p>
    {/if}
    {#if anki && via === "helper" && (anki.state === "noHelper" || anki.state === "oldHelper")}
      <HelperDownload old={anki.state === "oldHelper"} onFound={(s) => { anki = s; }} />
    {/if}
  </section>

  <section data-step="videos">
    <h2><span class="n">4</span> Videos</h2>
    <p>On YouTube, Bilibili, Netflix and Crunchyroll, a video with subtitles in your language gets Wordfinch's subtitles: words you can
      click, a translation line, a transcript, and keys (<kbd>a</kbd>/<kbd>d</kbd> previous/next line, <kbd>r</kbd> replay,
      <kbd>q</kbd> shadowing: pause after each line). For video files on your computer, use
      <a href="/player.html" target="_blank">Watch a video file</a> (also in the toolbar). When a site has no translation,
      Wordfinch can translate in the browser (a model of a few tens of MB is downloaded the first time).</p>
  </section>

  <section data-step="ai">
    <h2><span class="n">5</span> AI explanations <span class="optional">optional</span></h2>
    <p>With your own Anthropic API key, the popup can ask Claude what a word means in its sentence. Off until you add a key
      and turn it on in the <a href="#settings" onclick={openSettings}>settings</a>; billed to your key.</p>
  </section>

  <section data-step="try">
    <h2><span class="n">6</span> Try it</h2>
    {#if installed.length}
      <p>Open a page in the language you learn, for example <a href="https://{tryLang?.id ?? installed[0]}.wikipedia.org/wiki/Special:Random" target="_blank" rel="noreferrer">a random
        {tryLang?.name ?? ""} Wikipedia article</a>, and click a word. The toolbar button shows how much of the page you understand.</p>
    {:else}
      <p class="muted">Add a dictionary (step 1) first.</p>
    {/if}
  </section>
</main>

<style>
  main { max-width: 760px; margin: 0 auto; padding: 28px 24px 60px; }
  .lead { font-size: 16px; }
  section { margin: 0 0 20px; padding: 16px 18px; border: 1px solid var(--wordfinch-surface0); border-radius: 12px; background: var(--wordfinch-mantle);
    background-image: var(--wordfinch-panel-image, none); background-size: var(--wordfinch-panel-image-size, auto); background-position: 9px 9px; }
  h2 { display: flex; align-items: center; gap: 10px; margin: 0 0 8px; font-size: 18px; }
  .n { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--wordfinch-accent); color: var(--wordfinch-on-accent); font-size: 14px; }
  .optional { font-size: 12px; font-weight: normal; color: var(--wordfinch-subtext0); }
  .done { font-size: 12px; font-weight: normal; padding: 1px 8px; border-radius: 99px; background: var(--wordfinch-green); color: var(--wordfinch-base); }
  .ways { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 10px 0; }
  .way { padding: 10px 12px; border: 1px solid var(--wordfinch-surface0); border-radius: 10px; }
  .way.chosen { border-color: var(--wordfinch-accent); }
  .way h3 { margin: 0 0 4px; font-size: 15px; }
  .way p { margin: 0 0 8px; }
  @media (max-width: 600px) { .ways { grid-template-columns: 1fr; } }
</style>
