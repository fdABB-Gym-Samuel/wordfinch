<script lang="ts">
  // How to get wordfinch-helper on this computer: on Linux and macOS one command to paste in a terminal
  // (downloads and sets it up), on Windows its setup program; other ways folded below. While this shows,
  // Wordfinch looks for the helper every few seconds, so there's nothing to press once it's installed.
  import { onMount } from "svelte";
  import type { AnkiStatus } from "../core/anki-sync";
  import { send } from "../core/messages";
  import { downloadedCommand, helperDownload, installCommand, REPOSITORY, type HelperDownload } from "../core/release";

  let { old = false, onFound }: { old?: boolean; onFound?: (status: AnkiStatus) => void } = $props();

  const POLL_MS = 4000;
  let dl = $state<HelperDownload | null>(null);
  let command = $state<string | null>(null);
  let other = $state(false);   // no build for this system (or not known yet)
  let copied = $state(false);

  onMount(() => {
    void browser.runtime.getPlatformInfo().then((info) => {
      dl = helperDownload(info.os, info.arch);
      command = installCommand(info.os, info.arch);
      other = !dl;
    }).catch(() => { other = true; });
    // look for the helper now and then (not in a hidden tab), until it answers
    const look = setInterval(async () => {
      if (document.hidden) return;
      const s = await send({ type: "ankiProbe" }).catch(() => null);
      if (s && s.state !== "noHelper" && s.state !== "oldHelper") onFound?.(s);
    }, POLL_MS);
    return () => clearInterval(look);
  });

  async function copy() {
    if (!command) return;
    await navigator.clipboard.writeText(command).catch(() => {});
    copied = true;
    setTimeout(() => { copied = false; }, 2000);
  }
  const osName = $derived(dl?.os === "macos" ? "macOS" : dl?.os === "windows" ? "Windows" : "Linux");
</script>

<div class="helper" data-helper-download={dl?.file ?? "none"}>
  {#if old}
    <p><strong>Your wordfinch-helper is older than this version of Wordfinch.</strong> Install the new one the same way;
      it replaces the old one (your collection stays).</p>
  {/if}
  {#if command}
    <p>Paste this in a terminal{dl?.os === "macos" ? " (Terminal, in Applications → Utilities)" : ""}. It downloads
      wordfinch-helper (about 30 MB) and sets it up for the browsers it finds:</p>
    <div class="command">
      <pre data-helper-command>{command}</pre>
      <button class="primary" data-helper-copy onclick={copy}>{copied ? "Copied" : "Copy"}</button>
    </div>
    <p class="muted small waiting" role="status" data-helper-waiting>Wordfinch notices it by itself once it's set up
      (if it doesn't, restart the browser).</p>
  {:else if dl}
    <p><a class="button primary" href={dl.url} data-helper-link>Download wordfinch-helper for {osName}</a>
      <span class="muted small">{dl.file}, about 30 MB</span></p>
    <ol>
      <li>Open the downloaded setup program. Windows warns that it's from an unknown publisher (Wordfinch is free
        and not paid-signed): click <em>More info</em>, then <em>Run anyway</em>.</li>
      <li>Click <em>Install</em>. It installs for you only (no administrator rights) and sets itself up for your
        browsers; remove it under <em>Settings → Apps</em>. You can delete the download.</li>
    </ol>
    <p class="muted small waiting" role="status" data-helper-waiting>Wordfinch notices it by itself once it's installed
      (if it doesn't, restart the browser).</p>
  {:else if other}
    <p>There's no ready-made wordfinch-helper for this system. It can run from source with Python: see the
      <a href="{REPOSITORY}#anki" target="_blank" rel="noreferrer">README</a>.</p>
  {/if}

  {#if dl && dl.os !== "windows"}
    <details data-helper-other>
      <summary>Other ways</summary>
      {#if dl.os === "linux"}
        <p><a href={dl.url} data-helper-link>Download it</a> ({dl.file}), then in a terminal:</p>
        <pre>{downloadedCommand(dl.file)}</pre>
        <p class="small">It copies itself to <code>~/.local/bin</code>; you can delete the download.</p>
        <p class="small">Browsers from Flatpak or Snap may not be able to start it; Nix users can use the flake instead
          (see the <a href="{REPOSITORY}#anki" target="_blank" rel="noreferrer">README</a>).</p>
      {:else}
        <p><a href={dl.url} data-helper-link>Download it as a zip</a>, open it and double-click <code>wordfinch-helper.command</code>.
          macOS says it can't check the developer (Wordfinch is free and not paid-signed): click <em>Done</em>, open
          <em>System Settings → Privacy &amp; Security</em>, click <em>Open Anyway</em> next to wordfinch-helper, and confirm.</p>
      {/if}
      <p class="small"><a href="{REPOSITORY}/releases" target="_blank" rel="noreferrer">All downloads</a>, with their checksums (SHA256SUMS).</p>
    </details>
  {/if}
</div>

<style>
  .helper { padding: 10px 12px; border: 1px solid var(--wordfinch-surface0); border-radius: 8px; margin: 8px 0; }
  .helper > p:first-child { margin-top: 0; }
  ol { margin: 6px 0; padding-left: 20px; }
  li { margin: 4px 0; }
  .command { display: flex; gap: 8px; align-items: flex-start; }
  .command pre { flex: 1; min-width: 0; }
  pre { margin: 4px 0; padding: 8px 10px; background: var(--wordfinch-crust); border-radius: 6px; white-space: pre-wrap;
    word-break: break-all; font-size: 12.5px; user-select: all; }
  .command button { margin-top: 4px; min-width: 70px; }
  .button { display: inline-block; padding: 6px 12px; border-radius: 6px; text-decoration: none; }
  .primary { background: var(--wordfinch-accent); color: var(--wordfinch-on-accent); }
  .small { font-size: 12.5px; }
  .waiting { margin-bottom: 0; }
  details { margin-top: 8px; }
  summary { cursor: pointer; color: var(--wordfinch-subtext1); font-size: 13px; }
  details p { margin: 6px 0; }
</style>
