<script lang="ts">
  import type { Settings } from "../core/settings";
  import Info from "./Info.svelte";

  let { settings, locked, save }: {
    settings: Settings;
    locked: (path: string) => boolean;
    save: (path: string, value: unknown) => Promise<void>;
  } = $props();

  const value = (e: Event) => (e.currentTarget as HTMLInputElement | HTMLSelectElement).value;
  const checked = (e: Event) => (e.currentTarget as HTMLInputElement).checked;
  const SITES = [["youtube", "YouTube"], ["bilibili", "Bilibili"], ["netflix", "Netflix"], ["crunchyroll", "Crunchyroll"],
    ["iqiyi", "iQIYI"], ["wetv", "WeTV"], ["youku", "Youku"], ["viki", "Viki"]] as const;
</script>


{#snippet lock(path: string)}
  {#if locked(path)}<span class="locked">set by your system configuration</span>{/if}
{/snippet}

<section id="videos">
  <div class="head"><h2>Videos</h2>
    <Info>Keys on a video: <kbd>a</kbd> previous line, <kbd>d</kbd> next line, <kbd>r</kbd> replay the line (each starts a
      little before the line), <kbd>q</kbd> shadowing, <kbd>e</kbd> translation, <kbd>h</kbd> hide the subtitles.
      <kbd>s</kbd> in the popup saves a card with a screenshot and the line's audio.</Info></div>
  <label class="row"><input type="checkbox" data-setting="video.enabled" checked={settings.video.enabled}
    disabled={locked("video.enabled")} onchange={(e) => save("video.enabled", checked(e))} />
    Wordfinch's subtitles on videos with subtitles in a language you learn {@render lock("video.enabled")}</label>
  <div class="row sites">On
    {#each SITES as [id, label] (id)}
      <label><input type="checkbox" data-setting="video.sites.{id}" checked={settings.video.sites[id]}
        disabled={!settings.video.enabled || locked(`video.sites.${id}`)} onchange={(e) => save(`video.sites.${id}`, checked(e))} />
        {label}</label>
    {/each}
  </div>
  <label class="row">Translation line
    <select data-setting="video.translation" value={settings.video.translation} disabled={locked("video.translation")}
      onchange={(e) => save("video.translation", value(e))}>
      <option value="">none</option><option value="en">English</option><option value="sv">Swedish</option>
      <option value="de">German</option><option value="fr">French</option><option value="es">Spanish</option>
      <option value="ja">Japanese</option><option value="ko">Korean</option>
    </select>
    {@render lock("video.translation")}
  </label>
  <div class="row"><label class="row inline"><input type="checkbox" data-setting="video.engine" checked={settings.video.engine}
    disabled={locked("video.engine")} onchange={(e) => save("video.engine", checked(e))} />
    When the site has no translation, translate in the browser
    {@render lock("video.engine")}</label>
    <Info>Mozilla's engine, as in Firefox, comes with Wordfinch; each language pair's model, a few tens of MB, is downloaded
      once. Nothing you watch leaves your computer.</Info></div>
  <label class="row">Show it
    <select data-setting="video.translationMode" value={settings.video.translationMode} disabled={locked("video.translationMode")}
      onchange={(e) => save("video.translationMode", value(e))}>
      <option value="shown">always</option><option value="blurred">blurred until you point at it</option><option value="hidden">never</option>
    </select>
    <span class="muted">(<kbd>e</kbd> on a video)</span>
    {@render lock("video.translationMode")}
  </label>
  <label class="row">Subtitles
    <select data-setting="video.showSubs" value={settings.video.showSubs} disabled={locked("video.showSubs")}
      onchange={(e) => save("video.showSubs", value(e))}>
      <option value="always">every line</option><option value="unknown">only lines with unknown words</option>
    </select>
    {@render lock("video.showSubs")}
  </label>
  <label class="row"><input type="checkbox" data-setting="video.autoPause" checked={settings.video.autoPause}
    disabled={locked("video.autoPause")} onchange={(e) => save("video.autoPause", checked(e))} />
    Shadowing: pause after each line, to repeat it <span class="muted">(<kbd>q</kbd> on a video or Spotify's lyrics)</span> {@render lock("video.autoPause")}</label>
</section>

<section id="lyrics">
  <div class="head"><h2>Song lyrics</h2>
    <Info>Into the language of the translation line above, shown the same way, by Mozilla's engine in the browser.
      Clicking a word opens the dictionary instead of jumping to that line; click beside the words to jump.
      Shadowing and the keys (<kbd>a</kbd> <kbd>d</kbd> <kbd>r</kbd> <kbd>q</kbd> <kbd>e</kbd>) work on synced lyrics too.</Info></div>
  <label class="row"><input type="checkbox" data-setting="lyrics.spotify" checked={settings.lyrics.spotify}
    disabled={locked("lyrics.spotify")} onchange={(e) => save("lyrics.spotify", checked(e))} />
    Spotify's lyrics view, read in the song's language {@render lock("lyrics.spotify")}</label>
  <label class="row"><input type="checkbox" data-setting="lyrics.translate" checked={settings.lyrics.translate}
    disabled={!settings.lyrics.spotify || locked("lyrics.translate")} onchange={(e) => save("lyrics.translate", checked(e))} />
    A translation under each line {@render lock("lyrics.translate")}</label>
</section>

<style>
  .head { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin: 0 0 10px; }
  .head h2 { margin: 0; }
  .inline { margin: 0; }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
  .sites { gap: 14px; }
  .sites label { display: inline-flex; gap: 4px; align-items: center; }
</style>
