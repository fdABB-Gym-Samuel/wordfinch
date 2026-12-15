<script lang="ts">
  import type { Settings } from "../core/settings";

  let { settings, locked, save }: {
    settings: Settings;
    locked: (path: string) => boolean;
    save: (path: string, value: unknown) => Promise<void>;
  } = $props();

  const value = (e: Event) => (e.currentTarget as HTMLInputElement | HTMLSelectElement).value;
  const checked = (e: Event) => (e.currentTarget as HTMLInputElement).checked;
</script>

{#snippet lock(path: string)}
  {#if locked(path)}<span class="locked">set by your system configuration</span>{/if}
{/snippet}

<section>
  <h2>YouTube</h2>
  <label class="row"><input type="checkbox" data-setting="youtube.enabled" checked={settings.youtube.enabled}
    disabled={locked("youtube.enabled")} onchange={(e) => save("youtube.enabled", checked(e))} />
    Wordfinch's subtitles on videos with Chinese subtitles {@render lock("youtube.enabled")}</label>
  <label class="row">Translation line
    <select data-setting="youtube.translation" value={settings.youtube.translation} disabled={locked("youtube.translation")}
      onchange={(e) => save("youtube.translation", value(e))}>
      <option value="">none</option><option value="en">English</option><option value="sv">Swedish</option>
      <option value="de">German</option><option value="fr">French</option><option value="es">Spanish</option>
      <option value="ja">Japanese</option><option value="ko">Korean</option>
    </select>
    {@render lock("youtube.translation")}
  </label>
  <label class="row"><input type="checkbox" data-setting="youtube.engine" checked={settings.youtube.engine}
    disabled={locked("youtube.engine")} onchange={(e) => save("youtube.engine", checked(e))} />
    When YouTube has no translation, translate in the browser
    <span class="muted">(Mozilla's engine, as in Firefox: about 75 MB downloaded once; nothing you watch leaves your computer)</span>
    {@render lock("youtube.engine")}</label>
  <label class="row">Show it
    <select data-setting="youtube.translationMode" value={settings.youtube.translationMode} disabled={locked("youtube.translationMode")}
      onchange={(e) => save("youtube.translationMode", value(e))}>
      <option value="shown">always</option><option value="blurred">blurred until you point at it</option><option value="hidden">never</option>
    </select>
    <span class="muted">(<kbd>e</kbd> on a video)</span>
    {@render lock("youtube.translationMode")}
  </label>
  <label class="row">Subtitles
    <select data-setting="youtube.showSubs" value={settings.youtube.showSubs} disabled={locked("youtube.showSubs")}
      onchange={(e) => save("youtube.showSubs", value(e))}>
      <option value="always">every line</option><option value="unknown">only lines with unknown words</option>
    </select>
    {@render lock("youtube.showSubs")}
  </label>
  <label class="row"><input type="checkbox" data-setting="youtube.autoPause" checked={settings.youtube.autoPause}
    disabled={locked("youtube.autoPause")} onchange={(e) => save("youtube.autoPause", checked(e))} />
    Pause after each line <span class="muted">(<kbd>q</kbd> on a video)</span> {@render lock("youtube.autoPause")}</label>
  <p class="muted">Keys on a video: <kbd>a</kbd> previous line, <kbd>d</kbd> next line, <kbd>r</kbd> replay the line,
    <kbd>s</kbd> in the popup saves a card with a screenshot and the line's audio.</p>
</section>

<style>
  section { margin: 0 0 22px; padding: 14px 16px; border: 1px solid var(--wordfinch-surface0); border-radius: 10px; background: var(--wordfinch-mantle); }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
</style>
