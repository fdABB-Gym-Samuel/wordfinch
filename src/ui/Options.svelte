<script lang="ts">
  import { onMount } from "svelte";
  import { send } from "../core/messages";
  import { lockedBy, loadManagedSettings, loadSettings, MAX_CSS, MOCHA, saveSettings, THEMES, type CatppuccinColor, type Settings, type ThemePreset } from "../core/settings";
  import { REPOSITORY } from "../core/release";
  import { STATUSES, type Status } from "../core/types";
  import { LANGUAGES } from "../packs/detect";
  import AnkiSettings from "./AnkiSettings.svelte";
  import AiSettings from "./AiSettings.svelte";
  import Catalogue from "./Catalogue.svelte";
  import VideoSettings from "./VideoSettings.svelte";
  import KeySettings from "./KeySettings.svelte";
  import Info from "./Info.svelte";

  let settings = $state<Settings | null>(null);
  let managed = $state<(path: string) => boolean>(() => false);
  let exportLink = $state<{ href: string; name: string } | null>(null);
  let importMode = $state<"merge" | "replace">("merge");
  let importResult = $state("");
  let wordlist = $state("");
  let wordlistLang = $state(LANGUAGES[0].id);
  let wordlistColumn = $state(1);
  let wordlistStatus = $state<Status>("known");
  let wordlistResult = $state("");
  /** Installed languages: reading aids only matter for those with readings (and colours for those with tones). */
  let installedLangs = $state<string[]>([]);
  const withReadings = $derived(LANGUAGES.filter((l) => l.readings && installedLangs.includes(l.id)));
  const withTones = $derived(withReadings.filter((l) => l.tones));
  const listNames = (ls: { name: string }[]) => ls.map((l) => l.name).join(" and ");

  const COLORS = Object.keys(MOCHA) as CatppuccinColor[];
  const STATUS_LABEL: Record<Status, string> = { unknown: "Unknown", learning: "Learning", known: "Known", tracked: "Tracked", ignored: "Ignored" };

  const locked = (path: string) => managed(path);

  async function reload() {
    settings = await loadSettings();
    managed = lockedBy(await loadManagedSettings());
  }
  const TOC = [["dictionaries", "Dictionaries"], ["underlines", "Underlines"], ["popup", "Dictionary popup"], ["readings", "Reading aids"],
    ["pages", "Pages"], ["appearance", "Appearance"], ["videos", "Videos and lyrics"], ["keys", "Keys"], ["anki", "Anki"], ["ai", "AI explanations"],
    ["words", "Your words"], ["about", "About"]] as const;
  let current = $state<string>("dictionaries");
  // the table of contents marks the section being read
  $effect(() => {
    if (!settings) return;
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const first = TOC.find(([id]) => seen.get(id));
      if (first) current = first[0];
    }, { rootMargin: "-10% 0px -60% 0px" });
    queueMicrotask(() => { for (const [id] of TOC) { const el = document.getElementById(id); if (el) io.observe(el); } });
    return () => io.disconnect();
  });

  const refreshLangs = async () => { installedLangs = await send({ type: "installedLanguages" }).catch(() => []); };
  onMount(() => {
    void refreshLangs();
    browser.runtime.onMessage.addListener((m: unknown) => { if ((m as { type?: string })?.type === "languagesChanged") void refreshLangs(); });
    reload();
    browser.storage.onChanged.addListener((c) => { if ("settings" in c || "__managedStub" in c) reload(); });
  });

  /** Save one setting by its dotted path. "readings.classColors.2" updates that list entry. */
  async function save(path: string, value: unknown) {
    const parts = path.split(".");
    if (parts[0] === "readings" && parts[1] === "classColors") {
      const list = [...settings!.readings.classColors];
      list[Number(parts[2])] = value as string;
      return saveSettings({ readings: { classColors: list } });
    }
    const patch: Record<string, unknown> = {};
    let at = patch;
    parts.slice(0, -1).forEach((p) => { at = (at[p] = {}) as Record<string, unknown>; });
    at[parts[parts.length - 1]] = value;
    await saveSettings(patch);
  }
  const onInput = (path: string) => (e: Event) => {
    const el = e.currentTarget as HTMLInputElement;
    save(path, el.type === "checkbox" ? el.checked : el.value);
  };

  /** Pick a theme: its colours, accent and font, and its underline and tone colours. Your own CSS stays. */
  async function useTheme(preset: ThemePreset) {
    const t = THEMES[preset];
    await saveSettings({ theme: { preset, ...t.theme }, statusColors: t.statusColors, readings: { classColors: t.classColors } });
  }
  let cssNote = $state("");
  let cssDraft = $state<string | null>(null);
  async function saveCss(text: string) {
    if (text.length > MAX_CSS) { cssNote = `That's more than ${MAX_CSS.toLocaleString("en")} characters.`; return; }
    await save("theme.css", text);
    cssDraft = null;
    cssNote = text.trim() ? "Applied everywhere: here, in the popup, and on pages and videos." : "Removed.";
  }
  async function loadCssFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) await saveCss(await file.text());
  }

  async function exportStatuses() {
    const data = await send({ type: "exportStatuses" });
    if (exportLink) URL.revokeObjectURL(exportLink.href);
    const href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
    exportLink = { href, name: `wordfinch-statuses-${new Date().toISOString().slice(0, 10)}.json` };
    queueMicrotask(() => document.querySelector<HTMLAnchorElement>("[data-export-link]")?.click());
  }

  async function importStatuses(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const n = await send({ type: "importStatuses", data: JSON.parse(await file.text()), mode: importMode });
      importResult = `Imported ${n} words.`;
    } catch (err) {
      importResult = `Couldn't import: ${err instanceof Error ? err.message : err}`;
    }
  }

  async function loadWordlistFile(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (file) wordlist = await file.text();
  }

  async function importWordlist() {
    try {
      const n = await send({ type: "importWordList", lang: wordlistLang, text: wordlist, column: wordlistColumn - 1, status: wordlistStatus });
      wordlistResult = `Set ${n} words to ${STATUS_LABEL[wordlistStatus].toLowerCase()}.`;
    } catch (err) {
      wordlistResult = `Couldn't import: ${err instanceof Error ? err.message : err}`;
    }
  }
</script>

{#snippet lock(path: string)}
  {#if locked(path)}<span class="locked">set by your system configuration</span>{/if}
{/snippet}

{#if settings}
<div class="layout">
<nav class="toc" aria-label="Settings sections">
  <a class="brand" href="#top"><img src="/icon/32.png" alt="" width="20" height="20" /> Wordfinch</a>
  {#each TOC as [id, label] (id)}
    <a href="#{id}" class:current={current === id} aria-current={current === id ? "true" : undefined}>{label}</a>
  {/each}
</nav>
<main data-loaded id="top">
  <header>
    <h1>Settings</h1>
    <p class="muted">New here? The <a href="/setup.html" data-open-setup>setup guide</a> walks through everything.</p>
  </header>

  <section id="dictionaries" data-dictionaries>
    <div class="head"><h2>Dictionaries and word lists</h2>
      <Info>Wordfinch needs a dictionary for each language it reads. They're downloaded from their sources, not shipped
        with Wordfinch, and kept in your browser. Word lists mark many words at once (your own list: “Import a word list”
        below).</Info></div>
    <Catalogue />
  </section>

  <section id="underlines">
    <h2>Underlines</h2>
    <div class="grid">
      {#each STATUSES as s}
        <span>{STATUS_LABEL[s]}</span>
        <span class="row">
          <input type="checkbox" aria-label="Underline {s} words" checked={settings.statusColors[s] !== null}
            disabled={locked(`statusColors.${s}`)}
            onchange={(e) => save(`statusColors.${s}`, (e.currentTarget as HTMLInputElement).checked ? (DEFAULT_COLOR[s]) : null)} />
          <input type="color" data-setting="statusColors.{s}" value={settings.statusColors[s] ?? DEFAULT_COLOR[s]}
            disabled={settings.statusColors[s] === null || locked(`statusColors.${s}`)} onchange={onInput(`statusColors.${s}`)} />
          {@render lock(`statusColors.${s}`)}
        </span>
      {/each}
    </div>
  </section>

  <section id="popup">
    <h2>Dictionary popup</h2>
    <div class="row"><label class="row inline">Open on hover while holding
      <select data-setting="popup.hoverModifier" value={settings.popup.hoverModifier} disabled={locked("popup.hoverModifier")} onchange={onInput("popup.hoverModifier")}>
        <option value="Shift">Shift</option><option value="Alt">Alt</option><option value="Control">Ctrl</option>
        <option value="none">nothing (any hover)</option><option value="off">never on hover</option>
      </select>
      {@render lock("popup.hoverModifier")}</label>
      <Info>Hold this key and point at a word: its popup opens without a click. “Nothing” opens it on any hover; “never”
        leaves hovering alone.</Info></div>
    <div class="row"><label class="row inline"><input type="checkbox" data-setting="popup.click" checked={settings.popup.click} disabled={locked("popup.click")} onchange={onInput("popup.click")} />
      Open by clicking a word {@render lock("popup.click")}</label>
      <Info>Clicking the word again closes it. Words inside links and buttons don't open it, so those still work.</Info></div>
  </section>

  <section id="readings">
    <div class="head"><h2>Reading aids</h2>
      <Info>How a word is read, above it: {LANGUAGES.filter((l) => l.readings).map((l) => `${l.readings} for ${l.name}`).join(", ")}.
        Colours mark {LANGUAGES.filter((l) => l.tones).map((l) => `${l.name} ${l.tones}`).join("; ")}.</Info></div>
    {#if !withReadings.length}
      <p class="muted" data-readings-none>Only for languages whose words have a reading to show
        ({listNames(LANGUAGES.filter((l) => l.readings))}); none of them is installed.</p>
    {/if}
    <label class="row">Reading above words
      <select data-setting="readings.ruby" value={settings.readings.ruby} disabled={locked("readings.ruby")} onchange={onInput("readings.ruby")}>
        <option value="off">off</option><option value="unknown">unknown words</option><option value="all">all words</option>
      </select>
      {@render lock("readings.ruby")}
    </label>
    {#if withTones.length}
      <div class="row" data-tone-colours><label class="row inline">Colours by tone
        <select data-setting="readings.colors" value={settings.readings.colors} disabled={locked("readings.colors")} onchange={onInput("readings.colors")}>
          <option value="off">off</option><option value="hover">on hover</option><option value="always">always</option>
        </select>
        {@render lock("readings.colors")}</label>
        <Info>For {listNames(withTones)}: each syllable is coloured by its tone, 1–4, and 5 for the neutral tone.</Info>
      </div>
      <div class="row">
        {#each settings.readings.classColors as c, i}
          <label class="row small">{i + 1}<input type="color" data-setting="readings.classColors.{i}" value={c}
            disabled={locked("readings.classColors")} onchange={onInput(`readings.classColors.${i}`)} /></label>
        {/each}
        {@render lock("readings.classColors")}
      </div>
    {/if}
  </section>

  <section id="pages">
    <h2>Pages</h2>
    <div class="row"><label class="row inline"><input type="checkbox" data-setting="skipCode" checked={settings.skipCode} disabled={locked("skipCode")} onchange={onInput("skipCode")} />
      Leave code alone {@render lock("skipCode")}</label>
      <Info>Text in code boxes, as on programming sites and documentation, isn't read or underlined.</Info></div>
    <div class="row"><label for="sites">Sites Wordfinch stays off on (one per line)</label> {@render lock("disabledSites")}
      <Info>Wordfinch does nothing on these sites. The quickest way to add or remove one is the switch in Wordfinch's toolbar
        button, on that site.</Info></div>
    <textarea id="sites" rows="3" data-setting="disabledSites" value={settings.disabledSites.join("\n")} disabled={locked("disabledSites")}
      onchange={(e) => save("disabledSites", (e.currentTarget as HTMLTextAreaElement).value.split("\n").map((s) => s.trim()).filter(Boolean))}></textarea>
  </section>

  <section id="appearance">
    <h2>Appearance</h2>
    <div class="row"><label class="row inline">Theme
      <select data-setting="theme.preset" value={settings.theme.preset} disabled={locked("theme.preset")}
        onchange={(e) => useTheme((e.currentTarget as HTMLSelectElement).value as ThemePreset)}>
        {#each Object.entries(THEMES) as [id, t] (id)}<option value={id}>{t.name}{id === "finch" ? " (Wordfinch's own)" : ""}</option>{/each}
      </select>
      {@render lock("theme.preset")}</label>
      <Info>Finch is Wordfinch's own look, from its logo: a black notebook with a dot grid and bright gel pens. Picking a
        theme also sets its underline and tone colours; change any of them after.</Info></div>
    <label class="row">Font
      <input type="text" data-setting="theme.font" style="width: 34ch" value={settings.theme.font} disabled={locked("theme.font")} onchange={onInput("theme.font")} />
      {@render lock("theme.font")}</label>
    <details>
      <summary>Theme colours</summary>
      <div class="colors">
        {#each COLORS as c}
          <label class="row small"><input type="color" data-setting="theme.colors.{c}" value={settings.theme.colors[c]}
            disabled={locked(`theme.colors.${c}`)} onchange={onInput(`theme.colors.${c}`)} />{c}</label>
        {/each}
      </div>
    </details>
    <div class="head own-css"><h3>Your own CSS</h3>
      <Info>Style Wordfinch your way: its pages, the word popup, the underlines and the subtitles. The
        <a href="{REPOSITORY}/blob/main/docs/THEMING.md" target="_blank" rel="noreferrer">theming guide</a> lists the colour
        variables and what each part is called, with examples.</Info></div>
    <textarea rows="6" spellcheck="false" data-setting="theme.css" class="code" disabled={locked("theme.css")}
      placeholder={"/* e.g. thicker underlines */\nwordfinch-word { --wordfinch-underline-width: 3px; }"}
      value={cssDraft ?? settings.theme.css} oninput={(e) => { cssDraft = (e.currentTarget as HTMLTextAreaElement).value; }}></textarea>
    <div class="row">
      <button class="primary" data-css-apply disabled={locked("theme.css") || cssDraft === null} onclick={() => saveCss(cssDraft ?? "")}>Apply</button>
      <label class="row inline">or load a .css file <input type="file" accept=".css,text/css" data-css-file disabled={locked("theme.css")} onchange={loadCssFile} /></label>
      {#if settings.theme.css}<button data-css-remove disabled={locked("theme.css")} onclick={() => saveCss("")}>Remove</button>{/if}
      {@render lock("theme.css")}
      {#if cssNote}<span class="muted" role="status" data-css-note>{cssNote}</span>{/if}
    </div>
  </section>

  <VideoSettings {settings} {locked} {save} />
  <KeySettings {settings} {locked} {save} />

  <AnkiSettings {settings} {locked} {save} />
  <AiSettings {settings} {locked} {save} />

  <section id="words">
    <div class="head"><h2>Your words</h2>
      <Info>Statuses are stored in this browser. Export them to keep a backup or to move them to another browser.</Info></div>
    <div class="row">
      <button data-export onclick={exportStatuses}>Export statuses</button>
      {#if exportLink}<a data-export-link href={exportLink.href} download={exportLink.name}>{exportLink.name}</a>{/if}
    </div>
    <div class="row">
      <label class="row">Import
        <select data-import-mode bind:value={importMode}><option value="merge">add to my words</option><option value="replace">replace my words</option></select>
        <input type="file" accept=".json,application/json" data-import-file onchange={importStatuses} />
      </label>
    </div>
    {#if importResult}<p data-import-result>{importResult}</p>{/if}

    <h2>Import a word list</h2>
    <p class="muted">One word per line, or a column of a CSV/TSV file (e.g. exported from Anki).</p>
    <textarea rows="5" data-wordlist bind:value={wordlist} placeholder="学习&#10;中文"></textarea>
    <div class="row">
      <input type="file" accept=".txt,.csv,.tsv,text/plain" onchange={loadWordlistFile} />
      <label class="row small">Column <input type="number" min="1" data-wordlist-column bind:value={wordlistColumn} style="width: 4em" /></label>
      <select data-wordlist-lang bind:value={wordlistLang}>{#each LANGUAGES as l}<option value={l.id}>{l.name}</option>{/each}</select>
      <label class="row small">as
        <select data-wordlist-status bind:value={wordlistStatus}>{#each STATUSES as s}<option value={s}>{STATUS_LABEL[s]}</option>{/each}</select>
      </label>
      <button class="primary" data-wordlist-import onclick={importWordlist} disabled={!wordlist.trim()}>Import</button>
    </div>
    {#if wordlistResult}<p data-wordlist-result>{wordlistResult}</p>{/if}
  </section>

  <section id="about">
    <h2>About</h2>
    <p class="muted">Language data is downloaded from its sources when you install it:
      dictionaries from <a href="https://www.wikdict.com/">WikDict</a> (CC BY-SA 4.0), <a href="https://cc-cedict.org/">CC-CEDICT</a> (CC BY-SA 4.0) with <a href="https://github.com/fxsjy/jieba">jieba</a> (MIT), and <a href="https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project">JMdict</a> (EDRDG, CC BY-SA 4.0);
      inflected forms from <a href="https://github.com/michmech/lemmatization-lists">lemmatization-lists</a> (ODbL);
      word lists from <a href="https://github.com/hermitdave/FrequencyWords">FrequencyWords</a> (CC BY-SA 4.0) and <a href="https://github.com/drkameleon/complete-hsk-vocabulary">complete-hsk-vocabulary</a> (MIT).</p>
  </section>
</main>
</div>
{/if}

<script lang="ts" module>
  import { DEFAULT_SETTINGS } from "../core/settings";
  const DEFAULT_COLOR: Record<string, string> = Object.fromEntries(
    (Object.entries(DEFAULT_SETTINGS.statusColors) as [string, string | null][]).map(([k, v]) => [k, v ?? DEFAULT_SETTINGS.theme.colors.green]),
  );
</script>

<style>
  .layout { display: grid; grid-template-columns: 1fr; max-width: 1080px; margin: 0 auto; padding: 28px 24px 64px; gap: 40px; }
  .toc { display: none; }
  @media (min-width: 1000px) {
    .layout { grid-template-columns: 190px minmax(0, 760px); justify-content: center; }
    .toc { display: flex; flex-direction: column; gap: 2px; position: sticky; top: 28px; align-self: start; }
  }
  .toc a { color: var(--wordfinch-subtext0); text-decoration: none; padding: 5px 10px; border-radius: 6px; font-size: 13.5px; }
  .toc a:hover { color: var(--wordfinch-text); background: var(--wordfinch-mantle); }
  /* the section being read: circled in pen (Finch), boxed in flat themes */
  /* the oval is drawn around the label (tilted), the label itself stays upright and sharp */
  .toc a.current { color: var(--wordfinch-text); position: relative; width: max-content; }
  .toc a.current::before { content: ""; position: absolute; inset: 1px -3px; pointer-events: none;
    border: var(--wordfinch-pen-width, 1px) solid var(--wordfinch-accent); border-radius: var(--wordfinch-pen-radius, 6px);
    transform: rotate(var(--wordfinch-pen-tilt, 0deg)); }
  .toc .brand { display: flex; align-items: center; gap: 8px; color: var(--wordfinch-text); font-weight: 600; font-size: 15px; margin-bottom: 12px; padding-left: 8px; }
  .toc .brand:hover { background: none; }
  main { min-width: 0; }
  header { margin-bottom: 20px; }
  header p { margin: 0; }
  :global(main > section), main :global(section) {
    margin: 0 0 18px; padding: 18px 20px; border: 1px solid var(--wordfinch-surface0); border-radius: var(--wf-radius-lg);
    background: var(--wordfinch-mantle); background-image: var(--wordfinch-panel-image, none); background-size: var(--wordfinch-panel-image-size, auto);
    background-position: 9px 9px; scroll-margin-top: 20px;
  }
  main :global(section > h2) { margin-bottom: 10px; }
  .head { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; margin-bottom: 10px; }
  .head h2 { margin: 0; }
  main :global(section > p.muted:first-of-type) { margin-top: 0; }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 8px 0; }
  .small { gap: 4px; margin: 0; }
  .inline { margin: 0; }
  .grid { display: grid; grid-template-columns: max-content 1fr; gap: 6px 18px; align-items: center; }
  .grid .row { margin: 0; }
  .colors { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 6px; margin-top: 8px; }
  textarea { width: 100%; }
  textarea.code { font: 12.5px/1.5 ui-monospace, "SFMono-Regular", Menlo, monospace; }
  .own-css { margin-top: 14px; }
  .own-css h3 { margin: 0; font-size: 14px; }
  details summary { cursor: pointer; color: var(--wordfinch-subtext1); }
</style>
