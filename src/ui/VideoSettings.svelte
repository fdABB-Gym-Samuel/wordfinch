<script lang="ts">
  import type { Settings } from "../core/settings";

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

<section>
  <h2>Videos</h2>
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
  <label class="row"><input type="checkbox" data-setting="video.engine" checked={settings.video.engine}
    disabled={locked("video.engine")} onchange={(e) => save("video.engine", checked(e))} />
    When YouTube has no translation, translate in the browser
    <span class="muted">(Mozilla's engine, as in Firefox: about 75 MB downloaded once; nothing you watch leaves your computer)</span>
    {@render lock("video.engine")}</label>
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
    Pause after each line <span class="muted">(<kbd>q</kbd> on a video)</span> {@render lock("video.autoPause")}</label>
  <p class="muted">Keys on a video: <kbd>a</kbd> previous line, <kbd>d</kbd> next line, <kbd>r</kbd> replay the line,
    <kbd>s</kbd> in the popup saves a card with a screenshot and the line's audio.</p>
</section>

<style>
  section { margin: 0 0 22px; padding: 14px 16px; border: 1px solid var(--wordfinch-surface0); border-radius: 10px; background: var(--wordfinch-mantle); }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
  .sites { gap: 14px; }
  .sites label { display: inline-flex; gap: 4px; align-items: center; }
</style>
