<script lang="ts">
  // How to get wordfinch-helper on this computer: the right download, and how to open an
  // unsigned program on each system.
  import { onMount } from "svelte";
  import { helperDownload, REPOSITORY, type HelperDownload } from "../core/release";

  let { old = false, onCheck }: { old?: boolean; onCheck?: () => void } = $props();

  let dl = $state<HelperDownload | null>(null);
  let other = $state(false);   // no build for this system (or not known yet)
  onMount(async () => {
    const info = await browser.runtime.getPlatformInfo().catch(() => null);
    dl = info ? helperDownload(info.os, info.arch) : null;
    other = !dl;
  });
</script>

<div class="helper" data-helper-download={dl?.file ?? "none"}>
  {#if old}
    <p><strong>Your wordfinch-helper is older than this version of Wordfinch.</strong> Download the new one and open it
      the same way as before; it replaces the old one (your collection stays).</p>
  {/if}
  {#if dl}
    <p><a class="button primary" href={dl.url} data-helper-link>Download wordfinch-helper for {dl.os === "macos" ? "macOS" : dl.os === "windows" ? "Windows" : "Linux"}</a>
      <span class="muted small">{dl.file}, about 30 MB ·
        <a href="{REPOSITORY}/releases" target="_blank" rel="noreferrer">all downloads</a></span></p>
    <ol>
      {#if dl.os === "windows"}
        <li>Open the downloaded setup program. Windows warns that it's from an unknown publisher (Wordfinch is free
          and not paid-signed): click <em>More info</em>, then <em>Run anyway</em>.</li>
        <li>Click <em>Install</em>. It installs for you only (no administrator rights) and sets itself up for your
          browsers; remove it under <em>Settings → Apps</em>. You can delete the download.</li>
      {:else if dl.os === "macos"}
        <li>Open the downloaded zip (Safari unzips it for you) and double-click <code>wordfinch-helper.command</code>.</li>
        <li>macOS says it can't check the developer (Wordfinch is free and not paid-signed). Click <em>Done</em>, open
          <em>System Settings → Privacy &amp; Security</em>, scroll down and click <em>Open Anyway</em> next to
          wordfinch-helper, then confirm.</li>
        <li>A Terminal window lists the browsers it set itself up for. Close it. You can delete the download.</li>
      {:else}
        <li>In a terminal: <pre>chmod +x ~/Downloads/{dl.file}
~/Downloads/{dl.file} install</pre>
          It copies itself to <code>~/.local/bin</code> and sets itself up for the browsers it finds. You can delete the download.</li>
        <li>Browsers from Flatpak or Snap may not be able to start it; Nix users can use the flake instead
          (see the <a href="{REPOSITORY}#anki" target="_blank" rel="noreferrer">README</a>).</li>
      {/if}
      <li>Come back here and press <button data-helper-check onclick={() => onCheck?.()}>Check again</button>
        (if it still isn't found, restart the browser).</li>
    </ol>
  {:else if other}
    <p>There's no ready-made wordfinch-helper for this system. It can run from source with Python: see the
      <a href="{REPOSITORY}#anki" target="_blank" rel="noreferrer">README</a>.</p>
  {/if}
</div>

<style>
  .helper { padding: 8px 12px; border: 1px solid var(--wordfinch-surface0); border-radius: 8px; margin: 8px 0; }
  ol { margin: 6px 0; padding-left: 20px; }
  li { margin: 4px 0; }
  pre { margin: 4px 0; padding: 6px 8px; background: var(--wordfinch-crust); border-radius: 6px; white-space: pre-wrap; }
  .button { display: inline-block; padding: 6px 12px; border-radius: 6px; text-decoration: none; }
  .primary { background: var(--wordfinch-blue); color: var(--wordfinch-base); }
  .small { font-size: 12px; }
</style>
