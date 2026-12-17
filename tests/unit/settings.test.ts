import { expect, test } from "vitest";
import { DEFAULT_SETTINGS, mergeSettings, actionOf, deckFor, forSite, sitePatch } from "../../src/core/settings";

test("defaults follow the design", () => {
  // the Finch theme: the logo's pink, yellow and violet for unknown, learning and tracked
  expect(DEFAULT_SETTINGS.statusColors).toEqual({
    unknown: "#E66B9D", learning: "#F5C400", tracked: "#A78BFA", known: null, ignored: null,
  });
  expect(DEFAULT_SETTINGS.readings.classColors).toEqual(["#E66B9D", "#F08A24", "#4FC3A1", "#5B8DEF", "#A8A397"]);
  expect(DEFAULT_SETTINGS.popup).toEqual({ hoverModifier: "Shift", click: true });
});

test("deep-merges known keys", () => {
  expect(mergeSettings(DEFAULT_SETTINGS, { popup: { hoverModifier: "Alt" } }).settings.popup)
    .toEqual({ hoverModifier: "Alt", click: true });
});

test("wrong types and unknown keys are reported, not applied", () => {
  const r = mergeSettings(DEFAULT_SETTINGS, { skipCode: "yes", bogus: 1 });
  expect(r.errors).toHaveLength(2);
  expect(r.settings.skipCode).toBe(true);
});

test("bad enum values and colours are rejected", () => {
  const r = mergeSettings(DEFAULT_SETTINGS, { readings: { ruby: "sometimes" }, statusColors: { unknown: "red; x" } });
  expect(r.errors).toHaveLength(2);
  expect(r.settings.readings.ruby).toBe("off");
  expect(r.settings.statusColors.unknown).toBe(DEFAULT_SETTINGS.statusColors.unknown);
});

test("later layers win; null turns an underline off", () => {
  const r = mergeSettings(DEFAULT_SETTINGS, { statusColors: { known: "#a6e3a1" } }, { statusColors: { known: null } });
  expect(r.settings.statusColors.known).toBeNull();
});

test("merging never mutates the base", () => {
  const before = JSON.stringify(DEFAULT_SETTINGS);
  mergeSettings(DEFAULT_SETTINGS, { disabledSites: ["a.com"], theme: { font: "x" } });
  expect(JSON.stringify(DEFAULT_SETTINGS)).toBe(before);
});

test("anki settings defaults and validation", () => {
  expect(DEFAULT_SETTINGS.anki).toMatchObject({ enabled: false, via: "helper", ankiConnectUrl: "http://127.0.0.1:8765", syncMinutes: 30, knownInterval: 21, deck: "wordfinch", decks: {}, noteTypes: [], syncMedia: true });
  const ok = mergeSettings(DEFAULT_SETTINGS, { anki: { noteTypes: [{ noteType: "HSK", field: "Hanzi", lang: "zh" }], knownInterval: 14 } });
  expect(ok.errors).toEqual([]);
  expect(ok.settings.anki.noteTypes).toEqual([{ noteType: "HSK", field: "Hanzi", lang: "zh" }]);
  const bad = mergeSettings(DEFAULT_SETTINGS, { anki: { noteTypes: [{ noteType: 3 }], syncMinutes: -1 } });
  expect(bad.errors).toHaveLength(2);
  expect(bad.settings.anki.syncMinutes).toBe(30);
  // a note type without a language: its words go to whichever installed language has them
  expect(mergeSettings(DEFAULT_SETTINGS, { anki: { noteTypes: [{ noteType: "V", field: "W" }] } }).settings.anki.noteTypes[0].lang).toBe("");
  expect(mergeSettings(DEFAULT_SETTINGS, { anki: { via: "ankiconnect" } }).settings.anki.via).toBe("ankiconnect");
  expect(mergeSettings(DEFAULT_SETTINGS, { anki: { via: "anki" } }).errors).toHaveLength(1);
  // AnkiConnect only on this computer: cards (sentences, screenshots, audio) never go elsewhere
  for (const ok of ["http://127.0.0.1:8765", "http://localhost:8766/", "http://[::1]:8765", "http://127.0.0.1:41234/__ankiconnect"]) {
    expect(mergeSettings(DEFAULT_SETTINGS, { anki: { ankiConnectUrl: ok } }).errors).toEqual([]);
  }
  for (const bad of ["http://example.com:8765", "https://127.0.0.1.evil.com/", "http://127.0.0.1@evil.com/", "file:///x"]) {
    const r = mergeSettings(DEFAULT_SETTINGS, { anki: { ankiConnectUrl: bad } });
    expect(r.errors).toHaveLength(1);
    expect(r.settings.anki.ankiConnectUrl).toBe("http://127.0.0.1:8765");
  }
});

test("video settings defaults and validation", () => {
  expect(DEFAULT_SETTINGS.video).toMatchObject({ enabled: true, sites: { youtube: true, bilibili: true, netflix: true, crunchyroll: true, iqiyi: true, wetv: true, youku: true, viki: true }, translation: "en",
    translationMode: "blurred", autoPause: false, showSubs: "always", engine: true, position: null });
  expect(mergeSettings(DEFAULT_SETTINGS, { video: { position: { x: 0.5, y: 0.1 } } }).settings.video.position).toEqual({ x: 0.5, y: 0.1 });
  expect(mergeSettings(DEFAULT_SETTINGS, { video: { position: { x: 2, y: 0 } } }).errors).toHaveLength(1);
  expect(mergeSettings(DEFAULT_SETTINGS, { video: { translationMode: "loud" } }).errors).toHaveLength(1);
  expect(mergeSettings(DEFAULT_SETTINGS, { video: { sites: { netflix: false } } }).settings.video.sites).toEqual({ youtube: true, bilibili: true, netflix: false, crunchyroll: true, iqiyi: true, wetv: true, youku: true, viki: true });
  expect(mergeSettings(DEFAULT_SETTINGS, { anki: { syncMedia: false } }).settings.anki.syncMedia).toBe(false);
});

test("settings saved or set by policy as \"youtube\" (before other sites) still apply, as video settings", () => {
  const r = mergeSettings(DEFAULT_SETTINGS, { youtube: { translation: "de", autoPause: true } }, { youtube: { translationMode: "shown" } });
  expect(r.errors).toEqual([]);
  expect(r.settings.video).toMatchObject({ translation: "de", autoPause: true, translationMode: "shown" });
  expect("youtube" in r.settings).toBe(false);
  // a layer with both: the new name wins
  expect(mergeSettings(DEFAULT_SETTINGS, { youtube: { translation: "de" }, video: { translation: "fr" } }).settings.video.translation).toBe("fr");
});

test("AI explanations: off until turned on, Claude Opus 5.5 unless another model is chosen", () => {
  expect(DEFAULT_SETTINGS.ai).toMatchObject({ enabled: false, model: "claude-opus-5-5" });
  expect(mergeSettings(DEFAULT_SETTINGS, { ai: { enabled: true, model: "claude-haiku-5-5" } }).settings.ai).toMatchObject({ enabled: true, model: "claude-haiku-5-5" });
  expect(mergeSettings(DEFAULT_SETTINGS, { ai: { model: "gpt-9" } }).errors).toHaveLength(1);
  expect(mergeSettings(DEFAULT_SETTINGS, { ai: { apiKey: "sk-x" } }).errors).toEqual(["ai.apiKey: unknown setting"]);   // the key isn't a setting
});

test("per-site video settings: each can follow the general one or set its own", () => {
  expect(DEFAULT_SETTINGS.video.perSite.netflix).toEqual({ translation: "default", translationMode: "default", showSubs: "default", autoPause: "default" });
  const s = mergeSettings(DEFAULT_SETTINGS, { video: { translation: "en", autoPause: false,
    perSite: { netflix: { translation: "sv", autoPause: "on" }, spotify: { translationMode: "hidden" } } } }).settings;
  expect(forSite(s, "netflix").video).toMatchObject({ translation: "sv", autoPause: true, translationMode: "blurred" });
  expect(forSite(s, "youtube").video).toMatchObject({ translation: "en", autoPause: false });
  expect(forSite(s, "spotify").video.translationMode).toBe("hidden");
  expect(mergeSettings(DEFAULT_SETTINGS, { video: { perSite: { netflix: { autoPause: "sometimes" } } } }).errors).toHaveLength(1);
  expect(mergeSettings(DEFAULT_SETTINGS, { video: { perSite: { myspace: {} } } }).errors).toHaveLength(1);
});

test("a change made on a site (q, e) goes to that site's own setting if it has one, else the general one", () => {
  const s = mergeSettings(DEFAULT_SETTINGS, { video: { perSite: { netflix: { autoPause: "on" } } } }).settings;
  expect(sitePatch(s, "netflix", { autoPause: false, translationMode: "hidden" }))
    .toEqual({ video: { translationMode: "hidden", perSite: { netflix: { autoPause: "off" } } } });
  expect(sitePatch(s, "youtube", { autoPause: true })).toEqual({ video: { autoPause: true } });
});

test("a deck per language: blank follows the general deck; bad entries are refused", () => {
  const s = mergeSettings(DEFAULT_SETTINGS, { anki: { deck: "wordfinch", decks: { ja: "日本語::Wordfinch", es: "  " } } }).settings;
  expect(deckFor(s, "ja")).toBe("日本語::Wordfinch");
  expect(deckFor(s, "es")).toBe("wordfinch");
  expect(deckFor(s, "zh")).toBe("wordfinch");
  expect(mergeSettings(DEFAULT_SETTINGS, { anki: { decks: { ja: 5 } } }).errors).toHaveLength(1);
  expect(mergeSettings(DEFAULT_SETTINGS, { anki: { decks: { "not a language": "x" } } }).errors).toHaveLength(1);
});

test("AI: Claude by default; another provider, a model per provider, an address of your own", () => {
  expect(DEFAULT_SETTINGS.ai).toMatchObject({ provider: "claude", model: "claude-opus-5-5", models: {}, customBase: "" });
  const s = mergeSettings(DEFAULT_SETTINGS, { ai: { provider: "ollama", models: { ollama: "qwen3:8b" }, customBase: "http://192.168.1.5:8080/v1" } });
  expect(s.errors).toEqual([]);
  expect(s.settings.ai.models.ollama).toBe("qwen3:8b");
  expect(mergeSettings(DEFAULT_SETTINGS, { ai: { provider: "skynet" } }).errors).toHaveLength(1);
  expect(mergeSettings(DEFAULT_SETTINGS, { ai: { models: { skynet: "x" } } }).errors).toHaveLength(1);
  expect(mergeSettings(DEFAULT_SETTINGS, { ai: { customBase: "ftp://x" } }).errors).toHaveLength(1);
});

test("keys: each action has a key, changeable; a pressed key finds its action", () => {
  expect(DEFAULT_SETTINGS.keys).toMatchObject({ prev: "a", next: "d", replay: "r", shadow: "q", translation: "e", hide: "h",
    save: "s", explain: "x", unknown: "1", learning: "2", known: "3", track: "t", ignore: "i" });
  const s = mergeSettings(DEFAULT_SETTINGS, { keys: { replay: "F", shadow: "ArrowDown" } }).settings;
  expect(actionOf(s, "f", ["prev", "next", "replay"])).toBe("replay");   // letters in either case
  expect(actionOf(s, "F", ["replay"])).toBe("replay");
  expect(actionOf(s, "r", ["replay"])).toBeNull();
  expect(actionOf(s, "ArrowDown", ["shadow"])).toBe("shadow");
  expect(actionOf(s, "s", ["prev", "next"])).toBeNull();   // only the actions asked about
  expect(mergeSettings(DEFAULT_SETTINGS, { keys: { replay: "" } }).errors).toHaveLength(1);
  expect(mergeSettings(DEFAULT_SETTINGS, { keys: { replay: "two words" } }).errors).toHaveLength(1);
});
