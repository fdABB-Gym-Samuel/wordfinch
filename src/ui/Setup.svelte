<script lang="ts">
  // The setup guide: opened on first install, and from the toolbar and settings. Each step can be
  // done here or skipped; everything can be changed later in the settings.
  import { onMount } from "svelte";
  import type { AnkiStatus } from "../core/anki-sync";
  import { send } from "../core/messages";
  import Catalogue from "./Catalogue.svelte";

  let installed = $state<string[]>([]);
  let anki = $state<AnkiStatus | null>(null);
  const firefox = navigator.userAgent.includes("Firefox");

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
      {#if anki && anki.state !== "noHelper" && anki.state !== "off"}<span class="done">helper found</span>{/if}</h2>
    <p>With Anki connected, your reviews decide which words count as known, and <strong>Save card</strong> (<kbd>s</kbd> in the
      popup) adds cards with the sentence, and on videos a screenshot and the line's audio. Wordfinch keeps its own copy of
      your collection, synced through AnkiWeb, through a small program you install once: <strong>wordfinch-helper</strong>.
      {firefox ? "Firefox" : "The browser"} can't install programs itself.</p>
    <details>
      <summary>Install wordfinch-helper (Linux, macOS)</summary>
      <ol>
        <li>Get Wordfinch's source (the repository this extension comes from) and, in it, run:
          <pre>python3 -m pip install --user anki
helper/install.sh</pre></li>
        <li>With Nix (Home Manager) instead, add the helper from Wordfinch's flake:
          <pre>{`programs.firefox.nativeMessagingHosts = [ inputs.wordfinch.packages.\${pkgs.system}.native-host ];`}</pre></li>
        <li>Restart the browser.</li>
      </ol>
    </details>
    <p>Then turn Anki on and log in to AnkiWeb in the <a href="#settings" onclick={openSettings}>settings</a> (only a sync key is
      kept, never your password).</p>
  </section>

  <section data-step="videos">
    <h2><span class="n">4</span> Videos</h2>
    <p>On YouTube, Bilibili and Netflix, a video with subtitles in your language gets Wordfinch's subtitles: words you can
      click, a translation line, a transcript, and keys (<kbd>a</kbd>/<kbd>d</kbd> previous/next line, <kbd>r</kbd> replay,
      <kbd>q</kbd> pause after each line). For video files on your computer, use
      <a href="/player.html" target="_blank">Watch a video file</a> (also in the toolbar). When a site has no translation,
      Wordfinch can translate in the browser (a model of about 75 MB is downloaded the first time).</p>
  </section>

  <section data-step="ai">
    <h2><span class="n">5</span> AI explanations <span class="optional">optional</span></h2>
    <p>With your own Anthropic API key, the popup can ask Claude what a word means in its sentence. Off until you add a key
      and turn it on in the <a href="#settings" onclick={openSettings}>settings</a>; billed to your key.</p>
  </section>

  <section data-step="try">
    <h2><span class="n">6</span> Try it</h2>
    {#if installed.length}
      <p>Open a page in the language you learn, for example <a href="https://zh.wikipedia.org/wiki/熊猫" target="_blank" rel="noreferrer">熊猫 on Wikipedia</a>,
        and click a word. The toolbar button shows how much of the page you understand.</p>
    {:else}
      <p class="muted">Add a dictionary (step 1) first.</p>
    {/if}
  </section>
</main>

<style>
  main { max-width: 760px; margin: 0 auto; padding: 28px 24px 60px; }
  .lead { font-size: 16px; }
  section { margin: 0 0 20px; padding: 16px 18px; border: 1px solid var(--wordfinch-surface0); border-radius: 12px; background: var(--wordfinch-mantle); }
  h2 { display: flex; align-items: center; gap: 10px; margin: 0 0 8px; font-size: 18px; }
  .n { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--wordfinch-blue); color: var(--wordfinch-base); font-size: 14px; }
  .optional { font-size: 12px; font-weight: normal; color: var(--wordfinch-subtext0); }
  .done { font-size: 12px; font-weight: normal; padding: 1px 8px; border-radius: 99px; background: var(--wordfinch-green); color: var(--wordfinch-base); }
  pre { padding: 8px 10px; border-radius: 6px; background: var(--wordfinch-crust); overflow-x: auto; }
  details summary { cursor: pointer; }
</style>
