<script lang="ts">
  // Videos and lyrics: the general settings in three groups (translation, subtitles, shadowing), then one row
  // per site, each following the general settings or keeping its own.
  import { keyLabel, MEDIA_SITES, type MediaSite, type Settings, type SiteVideo } from "../core/settings";
  import Info from "./Info.svelte";

  let { settings, locked, save }: {
    settings: Settings;
    locked: (path: string) => boolean;
    save: (path: string, value: unknown) => Promise<void>;
  } = $props();

  const value = (e: Event) => (e.currentTarget as HTMLInputElement | HTMLSelectElement).value;
  const checked = (e: Event) => (e.currentTarget as HTMLInputElement).checked;
  const LANGS = [["en", "English"], ["sv", "Swedish"], ["de", "German"], ["fr", "French"], ["es", "Spanish"], ["ja", "Japanese"], ["ko", "Korean"]] as const;
  const langName = (code: string) => code === "" ? "none" : LANGS.find(([c]) => c === code)?.[1] ?? code;
  const MODES = { shown: "shown", blurred: "blurred", hidden: "hidden" } as const;
  const SUBS = { always: "every line", unknown: "unknown words" } as const;

  /** Whether a site's subtitles are on (Spotify: its lyrics). */
  const siteOn = (id: MediaSite) => id === "local" ? true : id === "spotify" ? settings.lyrics.spotify : settings.video.sites[id];
  const onPath = (id: MediaSite) => id === "spotify" ? "lyrics.spotify" : `video.sites.${id}`;
  /** Spotify's translation: its own setting, or none when lyrics translations were turned off before there were per-site settings. */
  const siteValue = (id: MediaSite, k: keyof SiteVideo) =>
    id === "spotify" && k === "translation" && !settings.lyrics.translate ? "" : settings.video.perSite[id][k];
  async function setSite(id: MediaSite, k: keyof SiteVideo, v: string) {
    if (id === "spotify" && k === "translation" && !settings.lyrics.translate) await save("lyrics.translate", true);
    await save(`video.perSite.${id}.${k}`, v);
  }
  const own = (id: MediaSite) => (Object.keys(settings.video.perSite[id]) as (keyof SiteVideo)[]).some((k) => siteValue(id, k) !== "default");
</script>

{#snippet lock(path: string)}
  {#if locked(path)}<span class="locked">set by your system configuration</span>{/if}
{/snippet}

<section id="videos">
  <div class="head"><h2>Videos and lyrics</h2>
    <Info>Wordfinch shows its own subtitles on videos whose subtitles are in a language you learn, and reads Spotify's lyrics.
      Keys there: <kbd>{keyLabel(settings.keys.prev)}</kbd> previous line, <kbd>{keyLabel(settings.keys.next)}</kbd> next line, <kbd>{keyLabel(settings.keys.replay)}</kbd> replay the line (each starts a little before
      the line), <kbd>{keyLabel(settings.keys.shadow)}</kbd> shadowing, <kbd>{keyLabel(settings.keys.translation)}</kbd> translation, <kbd>{keyLabel(settings.keys.hide)}</kbd> hide the subtitles. <kbd>{keyLabel(settings.keys.save)}</kbd> in the popup saves a
      card with the line (and on videos without copy protection, a screenshot and the line's audio).</Info></div>
  <label class="row"><input type="checkbox" data-setting="video.enabled" checked={settings.video.enabled}
    disabled={locked("video.enabled")} onchange={(e) => save("video.enabled", checked(e))} />
    Wordfinch's subtitles on videos {@render lock("video.enabled")}</label>

  <div class="groups">
    <fieldset>
      <legend>Translation</legend>
      <label class="field">Language
        <select data-setting="video.translation" value={settings.video.translation} disabled={locked("video.translation")}
          onchange={(e) => save("video.translation", value(e))}>
          <option value="">none</option>{#each LANGS as [c, n] (c)}<option value={c}>{n}</option>{/each}
        </select>{@render lock("video.translation")}</label>
      <label class="field"><span>Show it <kbd>{keyLabel(settings.keys.translation)}</kbd></span>
        <select data-setting="video.translationMode" value={settings.video.translationMode} disabled={locked("video.translationMode")}
          onchange={(e) => save("video.translationMode", value(e))}>
          <option value="shown">always</option><option value="blurred">blurred, shown on hover</option><option value="hidden">never</option>
        </select>{@render lock("video.translationMode")}</label>
      <div class="check"><label class="inline"><input type="checkbox" data-setting="video.engine" checked={settings.video.engine}
        disabled={locked("video.engine")} onchange={(e) => save("video.engine", checked(e))} />
        <span>Translate in the browser when the site has none</span></label>
        <Info>Mozilla's engine, as in Firefox, comes with Wordfinch; each language pair's model, a few tens of MB, is downloaded
          once. Nothing you watch leaves your computer. Spotify's lyrics are always translated this way.</Info>{@render lock("video.engine")}</div>
    </fieldset>
    <fieldset>
      <legend>Subtitles</legend>
      <label class="field">Show
        <select data-setting="video.showSubs" value={settings.video.showSubs} disabled={locked("video.showSubs")}
          onchange={(e) => save("video.showSubs", value(e))}>
          <option value="always">every line</option><option value="unknown">only lines with unknown words</option>
        </select>{@render lock("video.showSubs")}</label>
    </fieldset>
    <fieldset>
      <legend>Shadowing</legend>
      <div class="check"><label class="inline"><input type="checkbox" data-setting="video.autoPause" checked={settings.video.autoPause}
        disabled={locked("video.autoPause")} onchange={(e) => save("video.autoPause", checked(e))} />
        <span>Pause after each line <kbd>{keyLabel(settings.keys.shadow)}</kbd></span></label>
        {@render lock("video.autoPause")}</div>
      <p class="hint">To repeat each line out loud. <kbd>{keyLabel(settings.keys.replay)}</kbd> plays it again; play on with the player's button.</p>
    </fieldset>
  </div>

  <div class="head per-site"><h3>Per site</h3>
    <Info>Each site follows the settings above, unless you pick something else in its row. Pressing <kbd>{keyLabel(settings.keys.shadow)}</kbd> or <kbd>{keyLabel(settings.keys.translation)}</kbd>
      on a site changes that site's own setting when it has one, and the general one otherwise.</Info></div>
  <div class="table-wrap">
    <table class="sites" data-sites>
      <thead><tr><th scope="col">Site</th><th scope="col">On</th>
        <th scope="col">Translation <span class="gen">{langName(settings.video.translation)}</span></th>
        <th scope="col">Show it <span class="gen">{MODES[settings.video.translationMode]}</span></th>
        <th scope="col">Subtitles <span class="gen">{SUBS[settings.video.showSubs]}</span></th>
        <th scope="col">Shadowing <span class="gen">{settings.video.autoPause ? "on" : "off"}</span></th></tr></thead>
      <tbody>
        {#each MEDIA_SITES as [id, name] (id)}
          {@const off = id === "spotify" ? false : !settings.video.enabled}
          <tr data-site={id} class:own={own(id)} class:off={!siteOn(id) || off}>
            <th scope="row">{name}</th>
            <td>{#if id === "local"}<span class="muted" title="Turned on by opening a file in Wordfinch's player">always</span>
              {:else}<input type="checkbox" aria-label="{name}: on" data-setting={onPath(id)} checked={siteOn(id)}
                disabled={off || locked(onPath(id))} onchange={(e) => save(onPath(id), checked(e))} />{/if}</td>
            <td><select aria-label="{name}: translation language" data-site-setting="translation" value={siteValue(id, "translation")}
              class:set={siteValue(id, "translation") !== "default"} disabled={locked(`video.perSite.${id}.translation`)}
              onchange={(e) => setSite(id, "translation", value(e))}>
              <option value="default">as above</option>
              <option value="">none</option>{#each LANGS as [c, n] (c)}<option value={c}>{n}</option>{/each}
            </select></td>
            <td><select aria-label="{name}: show the translation" data-site-setting="translationMode" value={siteValue(id, "translationMode")}
              class:set={siteValue(id, "translationMode") !== "default"} disabled={locked(`video.perSite.${id}.translationMode`)}
              onchange={(e) => setSite(id, "translationMode", value(e))}>
              <option value="default">as above</option>
              <option value="shown">shown</option><option value="blurred">blurred</option><option value="hidden">hidden</option>
            </select></td>
            <td>{#if id === "spotify"}<span class="muted" title="Lyrics show as Spotify shows them">–</span>
              {:else}<select aria-label="{name}: which subtitles" data-site-setting="showSubs" value={siteValue(id, "showSubs")}
              class:set={siteValue(id, "showSubs") !== "default"} disabled={locked(`video.perSite.${id}.showSubs`)}
              onchange={(e) => setSite(id, "showSubs", value(e))}>
              <option value="default">as above</option>
              <option value="always">every line</option><option value="unknown">unknown words</option>
            </select>{/if}</td>
            <td><select aria-label="{name}: shadowing" data-site-setting="autoPause" value={siteValue(id, "autoPause")}
              class:set={siteValue(id, "autoPause") !== "default"} disabled={locked(`video.perSite.${id}.autoPause`)}
              onchange={(e) => setSite(id, "autoPause", value(e))}>
              <option value="default">as above</option>
              <option value="on">on</option><option value="off">off</option>
            </select></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  .head { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin: 0 0 10px; }
  .head h2, .head h3 { margin: 0; }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 6px 0; }
  .inline { display: inline-flex; align-items: center; gap: 8px; margin: 0; }

  .groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin: 14px 0 22px; align-items: start; }
  fieldset { margin: 0; padding: 12px 14px 14px; border: 1px solid var(--wordfinch-surface0); border-radius: 10px;
    background: var(--wordfinch-base); display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  legend { padding: 0 6px; margin-left: -6px; font-weight: 650; font-size: 13.5px; color: var(--wordfinch-subtext1);
    font-variation-settings: "CASL" var(--wordfinch-heading-casual, 0); }
  .field { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--wordfinch-subtext0); }
  .field select { width: 100%; color: var(--wordfinch-text); }
  .check { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 13.5px; }
  .field kbd, .check kbd, .hint kbd { font-size: 11px; margin-left: 2px; }
  .check .inline { align-items: flex-start; }
  .check input { margin-top: 3px; }
  .hint { margin: 0; font-size: 12.5px; color: var(--wordfinch-subtext0); }
  .gen { display: block; font-weight: 400; color: var(--wordfinch-subtext1); }

  .per-site h3 { font-size: 15px; font-variation-settings: "CASL" var(--wordfinch-heading-casual, 0); }
  .table-wrap { overflow-x: auto; border: 1px solid var(--wordfinch-surface0); border-radius: 10px; background: var(--wordfinch-base); }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { padding: 6px 10px; text-align: left; white-space: nowrap; }
  thead th { font-weight: 600; font-size: 12px; color: var(--wordfinch-subtext0); border-bottom: 1px solid var(--wordfinch-surface0); }
  tbody tr + tr > * { border-top: 1px solid var(--wordfinch-surface0); }
  tbody th { font-weight: 600; color: var(--wordfinch-text); }
  tbody tr.off th, tbody tr.off select { opacity: 0.55; }
  td select { padding: 3px 6px; font-size: 12.5px; max-width: 130px; color: var(--wordfinch-subtext0); background: transparent;
    border-color: transparent; }
  td select:hover:not(:disabled) { border-color: var(--wordfinch-surface1); }
  /* a site's own setting stands out from the ones that follow the general settings */
  td select.set { color: var(--wordfinch-text); border-color: color-mix(in srgb, var(--wordfinch-accent) 55%, transparent);
    background: color-mix(in srgb, var(--wordfinch-accent) 8%, transparent); }
  td select option { color: var(--wordfinch-text); background: var(--wordfinch-crust); }
</style>
