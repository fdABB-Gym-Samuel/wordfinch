<script lang="ts">
  // Keys: one row per keyboard action (videos and lyrics; the word popup). Click a key, then press the new one.
  import { KEY_ACTIONS, keyLabel, POPUP_KEYS, VIDEO_KEYS, type KeyAction, type Settings } from "../core/settings";
  import Info from "./Info.svelte";

  let { settings, locked, save }: {
    settings: Settings;
    locked: (path: string) => boolean;
    save: (path: string, value: unknown) => Promise<void>;
  } = $props();

  /** The action whose new key is being waited for. */
  let waiting = $state<KeyAction | null>(null);
  const NOT_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab", "Enter", " ", "Escape", "Dead"]);

  function listen(action: KeyAction) {
    waiting = action;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") { stop(); return; }
      if (NOT_KEYS.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;   // keep waiting for a plain key
      void save(`keys.${action}`, e.key.length === 1 ? e.key.toLowerCase() : e.key);
      stop();
    };
    const stop = () => { removeEventListener("keydown", onKey, true); waiting = null; };
    addEventListener("keydown", onKey, true);
  }

  const same = (a: string, b: string) => (a.length === 1 ? a.toLowerCase() : a) === (b.length === 1 ? b.toLowerCase() : b);
  /** Other actions with the same key (any group: on a video the popup and the subtitles both listen). */
  const clash = (action: KeyAction) => (Object.keys(KEY_ACTIONS) as KeyAction[])
    .filter((o) => o !== action && same(settings.keys[o], settings.keys[action])).map((o) => KEY_ACTIONS[o][0]);
  const GROUPS: [string, KeyAction[]][] = [["On videos and Spotify's lyrics", VIDEO_KEYS], ["In the word popup", POPUP_KEYS]];
</script>

<section id="keys">
  <div class="head"><h2>Keys</h2>
    <Info>Click a key and press the one you want instead (Esc to keep it). Letters work in either case; arrow keys and
      function keys work too. Keys typed into a text field are never taken. The popup opens on hover with the key set
      under Dictionary popup.</Info></div>
  <div class="groups">
    {#each GROUPS as [title, actions] (title)}
      <fieldset>
        <legend>{title}</legend>
        {#each actions as a (a)}
          {@const others = clash(a)}
          <div class="key-row" data-key-action={a}>
            <span class="what">{KEY_ACTIONS[a][0]}</span>
            <button type="button" class="key" class:waiting={waiting === a} data-key-set={a}
              aria-label="{KEY_ACTIONS[a][0]}: {keyLabel(settings.keys[a])}. Click to change"
              disabled={locked(`keys.${a}`)} onclick={() => listen(a)}>
              {#if waiting === a}press a key…{:else}<kbd>{keyLabel(settings.keys[a])}</kbd>{/if}
            </button>
            {#if !same(settings.keys[a], KEY_ACTIONS[a][1]) && !locked(`keys.${a}`)}
              <button type="button" class="reset" data-key-reset={a} onclick={() => save(`keys.${a}`, KEY_ACTIONS[a][1])}>
                reset to {keyLabel(KEY_ACTIONS[a][1])}</button>
            {/if}
            {#if others.length}<span class="clash" role="status">same key as {others.join(", ")}</span>{/if}
          </div>
        {/each}
      </fieldset>
    {/each}
  </div>
</section>

<style>
  .head { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin: 0 0 10px; }
  .head h2 { margin: 0; }
  .groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; align-items: start; }
  fieldset { margin: 0; padding: 10px 14px 12px; border: 1px solid var(--wordfinch-surface0); border-radius: 10px;
    background: var(--wordfinch-base); min-width: 0; }
  legend { padding: 0 6px; margin-left: -6px; font-weight: 650; font-size: 13.5px; color: var(--wordfinch-subtext1);
    font-variation-settings: "CASL" var(--wordfinch-heading-casual, 0); }
  .key-row { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; min-height: 34px; font-size: 13.5px; }
  .key-row + .key-row { border-top: 1px solid var(--wordfinch-surface0); }
  .what { flex: 1; min-width: 10em; }
  .key { min-width: 64px; padding: 2px 8px; background: transparent; border-color: var(--wordfinch-surface1); }
  .key kbd { font-size: 12.5px; }
  .key.waiting { border-color: var(--wordfinch-accent); color: var(--wordfinch-accent); font-size: 12px; }
  .reset { padding: 0; border: none; background: none; font-size: 12px; color: var(--wordfinch-subtext0); text-decoration: underline;
    text-underline-offset: 2px; }
  .reset:hover:not(:disabled) { background: none; color: var(--wordfinch-text); }
  .clash { flex-basis: 100%; font-size: 12px; color: var(--wordfinch-peach); }
</style>
