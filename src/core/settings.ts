import type { Status } from "./types";
import { PROVIDERS, type ProviderId } from "./ai-providers";

export const MOCHA = {
  rosewater: "#f5e0dc", flamingo: "#f2cdcd", pink: "#f5c2e7", mauve: "#cba6f7", red: "#f38ba8",
  maroon: "#eba0ac", peach: "#fab387", yellow: "#f9e2af", green: "#a6e3a1", teal: "#94e2d5",
  sky: "#89dceb", sapphire: "#74c7ec", blue: "#89b4fa", lavender: "#b4befe", text: "#cdd6f4",
  subtext1: "#bac2de", subtext0: "#a6adc8", overlay2: "#9399b2", overlay1: "#7f849c", overlay0: "#6c7086",
  surface2: "#585b70", surface1: "#45475a", surface0: "#313244", base: "#1e1e2e", mantle: "#181825", crust: "#11111b",
} as const;
export type CatppuccinColor = keyof typeof MOCHA;

/** The Finch theme (the default): the logo's night tile, its yellow finch and orange beak, and the pink,
 *  blue, teal and violet of its letters, in Catppuccin's colour slots (the names themes and custom CSS use). */
export const FINCH: Record<CatppuccinColor, string> = {
  rosewater: "#F2D7C9", flamingo: "#EFB9C8", pink: "#E66B9D", mauve: "#A78BFA", red: "#E8596A",
  maroon: "#D98695", peach: "#F08A24", yellow: "#F5C400", green: "#4FC3A1", teal: "#5FD0C0",
  sky: "#7CC4F2", sapphire: "#4FA9E0", blue: "#5B8DEF", lavender: "#B9B2F5", text: "#ECE7DD",
  subtext1: "#CDC7BA", subtext0: "#A8A397", overlay2: "#8E8A81", overlay1: "#7E7A72", overlay0: "#63615B",
  surface2: "#45464E", surface1: "#34363E", surface0: "#262830", base: "#17181C", mantle: "#1D1E23", crust: "#121317",
};

/** Where Wordfinch shows its subtitles or lyrics: the video sites, video files, and Spotify's lyrics. */
export const MEDIA_SITES = [
  ["youtube", "YouTube"], ["bilibili", "Bilibili"], ["netflix", "Netflix"], ["crunchyroll", "Crunchyroll"],
  ["iqiyi", "iQIYI"], ["wetv", "WeTV"], ["youku", "Youku"], ["viki", "Viki"], ["local", "Video files"], ["spotify", "Spotify lyrics"],
] as const;
export type MediaSite = (typeof MEDIA_SITES)[number][0];
/** A site's own video settings; "default" follows the general one. */
export interface SiteVideo {
  /** A language code, "" for no translation, or "default". */
  translation: string;
  translationMode: "default" | "shown" | "blurred" | "hidden";
  showSubs: "default" | "always" | "unknown";
  autoPause: "default" | "on" | "off";
}
const SITE_DEFAULT: SiteVideo = { translation: "default", translationMode: "default", showSubs: "default", autoPause: "default" };

/** Keyboard actions: on videos and lyrics, and in the word popup. Values are KeyboardEvent.key names. */
export const KEY_ACTIONS = {
  prev: ["Previous line", "a"], next: ["Next line", "d"], replay: ["Replay the line", "r"],
  shadow: ["Shadowing on or off", "q"], translation: ["Translation: shown, blurred, hidden", "e"], hide: ["Hide Wordfinch's subtitles", "h"],
  save: ["Save a card", "s"], explain: ["Explain with AI", "x"],
  unknown: ["Mark unknown", "1"], learning: ["Mark learning", "2"], known: ["Mark known", "3"], track: ["Track (save as a card later)", "t"], ignore: ["Ignore", "i"],
} as const;
export type KeyAction = keyof typeof KEY_ACTIONS;
export const VIDEO_KEYS: KeyAction[] = ["prev", "next", "replay", "shadow", "translation", "hide"];
export const POPUP_KEYS: KeyAction[] = ["save", "explain", "unknown", "learning", "known", "track", "ignore"];

export type ThemePreset = "finch" | "catppuccin";
/** What picking a theme sets: its colours, accent and font, and its underline and tone colours. */
export const THEMES: Record<ThemePreset, {
  name: string;
  theme: { colors: Record<CatppuccinColor, string>; accent: CatppuccinColor; font: string };
  statusColors: Record<Status, string | null>;
  classColors: [string, string, string, string, string];
}> = {
  finch: {
    name: "Finch",
    theme: { colors: FINCH, accent: "yellow", font: "Recursive, system-ui, sans-serif" },
    statusColors: { unknown: FINCH.pink, learning: FINCH.yellow, tracked: FINCH.mauve, known: null, ignored: null },
    classColors: [FINCH.pink, FINCH.peach, FINCH.green, FINCH.blue, FINCH.subtext0],
  },
  catppuccin: {
    name: "Catppuccin Mocha",
    theme: { colors: { ...MOCHA }, accent: "blue", font: "sans-serif" },
    statusColors: { unknown: MOCHA.red, learning: MOCHA.yellow, tracked: MOCHA.mauve, known: null, ignored: null },
    classColors: [MOCHA.red, MOCHA.peach, MOCHA.green, MOCHA.blue, MOCHA.subtext0],
  },
};
/** Your own CSS: at most this many characters. */
export const MAX_CSS = 200_000;

export type HoverModifier = "Shift" | "Alt" | "Control" | "none" | "off";

export interface Settings {
  theme: {
    /** Which theme the colours came from (and its look: the dot grid and pen marks are Finch's). */
    preset: ThemePreset;
    colors: Record<CatppuccinColor, string>;
    /** The colour slot buttons and the current item use. */
    accent: CatppuccinColor;
    font: string;
    /** Your own CSS, on Wordfinch's pages, the popup, underlines and subtitles (docs/THEMING.md). */
    css: string;
  };
  /** null: no underline for that status. */
  statusColors: Record<Status, string | null>;
  popup: { hoverModifier: HoverModifier; click: boolean };
  readings: {
    ruby: "off" | "unknown" | "all";
    colors: "off" | "hover" | "always";
    classColors: [string, string, string, string, string];
  };
  skipCode: boolean;
  /** Wordfinch on everywhere (the toolbar's main switch); off: no page is read until it's back on. */
  enabled: boolean;
  /** The key for each keyboard action (KeyboardEvent.key; letters match in either case). */
  keys: Record<KeyAction, string>;
  /** Hostnames where wordfinch does nothing. */
  disabledSites: string[];
  anki: {
    enabled: boolean;
    /** "helper": wordfinch-helper with its own AnkiWeb-synced copy; "ankiconnect": desktop Anki's AnkiConnect add-on. */
    via: "helper" | "ankiconnect";
    /** Where AnkiConnect listens. */
    ankiConnectUrl: string;
    /** Minutes between automatic syncs. */
    syncMinutes: number;
    /** A card's interval (days) from which its word counts as known. */
    knownInterval: number;
    /** Deck for cards wordfinch adds. */
    deck: string;
    /** Per language (pack id): its own deck; missing or blank follows deck. */
    decks: Record<string, string>;
    /** Which field holds the word, for note types wordfinch can't guess. */
    noteTypes: { noteType: string; field: string; lang: string }[];
    /** Sync the collection's media (needed for screenshots and audio in cards; downloads the decks' media). */
    syncMedia: boolean;
    /** Cards from videos get a short clip of the line (picture and sound), not only its screenshot and audio. */
    videoClips: boolean;
  };
  /** Explanations of a word in its sentence by Claude, with the user's own API key (kept apart from settings). */
  ai: {
    enabled: boolean;
    /** Who explains: Claude, or an OpenAI-compatible provider (src/core/ai-providers.ts). */
    provider: ProviderId;
    /** Claude's model. */
    model: "claude-opus-5-5" | "claude-sonnet-5-5" | "claude-haiku-5-5";
    /** Per other provider: its model. */
    models: Record<string, string>;
    /** The address for "another OpenAI-compatible address". */
    customBase: string;
  };
  /** Wordfinch's subtitles on video sites (was "youtube" before other sites; old settings are read as these). */
  video: {
    enabled: boolean;
    /** Per site, under enabled. */
    sites: { youtube: boolean; bilibili: boolean; netflix: boolean; crunchyroll: boolean; iqiyi: boolean; wetv: boolean; youku: boolean; viki: boolean };
    /** Per site: its own translation, subtitles and shadowing, or the general ones ("default"). */
    perSite: Record<MediaSite, SiteVideo>;
    /** Language of the second subtitle line (a YouTube track or YouTube's own translation); "" for none. */
    translation: string;
    translationMode: "shown" | "blurred" | "hidden";
    /** Pause at the end of every line. */
    autoPause: boolean;
    /** "unknown": show the subtitle only for lines with unknown words. */
    showSubs: "always" | "unknown";
    /** Translate lines in the browser (Mozilla's engine, downloaded once) when YouTube has no translation. */
    engine: boolean;
    /** Where the subtitles were dragged to (centre x and top y, as fractions of the player), or null for the default. */
    position: { x: number; y: number } | null;
  };
  /** Song lyrics: Spotify's lyrics view, read like a page, with a translation under each line
   *  (into video.translation, shown as video.translationMode says). */
  lyrics: {
    spotify: boolean;
    translate: boolean;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  theme: { preset: "finch", ...THEMES.finch.theme, colors: { ...FINCH }, css: "" },
  statusColors: { ...THEMES.finch.statusColors },
  popup: { hoverModifier: "Shift", click: true },
  readings: {
    ruby: "off",
    colors: "off",
    classColors: [...THEMES.finch.classColors],
  },
  skipCode: true,
  enabled: true,
  keys: Object.fromEntries(Object.entries(KEY_ACTIONS).map(([k, [, key]]) => [k, key])) as Record<KeyAction, string>,
  disabledSites: [],
  anki: { enabled: false, via: "helper", ankiConnectUrl: "http://127.0.0.1:8765", syncMinutes: 30, knownInterval: 21, deck: "wordfinch", decks: {}, noteTypes: [], syncMedia: true, videoClips: true },
  ai: { enabled: false, provider: "claude", model: "claude-opus-5-5", models: {}, customBase: "" },
  video: { enabled: true, sites: { youtube: true, bilibili: true, netflix: true, crunchyroll: true, iqiyi: true, wetv: true, youku: true, viki: true },
    perSite: Object.fromEntries(MEDIA_SITES.map(([id]) => [id, { ...SITE_DEFAULT }])) as Record<MediaSite, SiteVideo>,
    translation: "en", translationMode: "blurred", autoPause: false, showSubs: "always", engine: true, position: null },
  lyrics: { spotify: true, translate: true },
};

const ENUMS: Record<string, readonly string[]> = {
  "video.perSite.*.translationMode": ["default", "shown", "blurred", "hidden"],
  "video.perSite.*.showSubs": ["default", "always", "unknown"],
  "video.perSite.*.autoPause": ["default", "on", "off"],
  "theme.preset": Object.keys(THEMES),
  "theme.accent": Object.keys(MOCHA),
  "popup.hoverModifier": ["Shift", "Alt", "Control", "none", "off"],
  "readings.ruby": ["off", "unknown", "all"],
  "readings.colors": ["off", "hover", "always"],
  "video.translationMode": ["shown", "blurred", "hidden"],
  "ai.model": ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"],
  "ai.provider": PROVIDERS.map((p) => p.id),
  "video.showSubs": ["always", "unknown"],
  "anki.via": ["helper", "ankiconnect"],
};
const COLOR = /^#[0-9a-fA-F]{3,8}$/;
/** AnkiConnect runs on this computer; cards (sentences, screenshots, audio) are never sent elsewhere. */
const LOCAL_URL = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?(\/[^@\s]*)?$/;
const isColorPath = (p: string) => p.startsWith("theme.colors.") || p.startsWith("statusColors.") || p === "readings.classColors";
const nullable = (p: string) => p.startsWith("statusColors.");
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function mergeValue(base: unknown, value: unknown, path: string, errors: string[]): unknown {
  if (path === "ai.models") {
    const ok = isObj(value) && Object.entries(value).every(([k, v]) => PROVIDERS.some((p) => p.id === k) && typeof v === "string" && v.length <= 200);
    if (!ok) { errors.push(`${path}: expected { provider: model }`); return base; }
    return { ...(base as Record<string, string>), ...(value as Record<string, string>) };
  }
  if (path === "ai.customBase" && (typeof value !== "string" || (value !== "" && !/^https?:\/\/\S+$/.test(value)) || value.length > 500)) {
    errors.push(`${path}: expected an http:// or https:// address`);
    return base;
  }
  // a map keyed by language (before the generic objects, whose keys are fixed)
  if (path === "anki.decks") {
    const ok = isObj(value) && Object.entries(value).every(([k, v]) => /^[a-z]{2,3}$/.test(k) && typeof v === "string" && v.length <= 200);
    if (!ok) { errors.push(`${path}: expected { language: deck name }`); return base; }
    return { ...(base as Record<string, string>), ...(value as Record<string, string>) };
  }
  if (isObj(base)) {
    if (!isObj(value)) { errors.push(`${path}: expected an object`); return base; }
    const out: Record<string, unknown> = { ...base };
    for (const [k, v] of Object.entries(value)) {
      const p = path ? `${path}.${k}` : k;
      if (!(k in base)) { errors.push(`${p}: unknown setting`); continue; }
      out[k] = mergeValue(base[k], v, p, errors);
    }
    return out;
  }
  if (value === null && nullable(path)) return null;
  if (path === "anki.noteTypes") {
    const ok = Array.isArray(value) && value.every((m) => isObj(m) && typeof m.noteType === "string" && m.noteType
      && typeof m.field === "string" && m.field && (m.lang === undefined || typeof m.lang === "string"));
    if (!ok) { errors.push(`${path}: expected [{ noteType, field, lang }]`); return base; }
    return (value as Record<string, string>[]).map((m) => ({ noteType: m.noteType, field: m.field, lang: m.lang ?? "" }));
  }
  if (path === "video.position") {
    if (value === null) return null;
    const ok = isObj(value) && typeof value.x === "number" && typeof value.y === "number"
      && value.x >= 0 && value.x <= 1 && value.y >= 0 && value.y <= 1;
    if (!ok) { errors.push(`${path}: expected { x, y } between 0 and 1, or null`); return base; }
    return { x: value.x, y: value.y };
  }
  if (path.startsWith("keys.") && (typeof value !== "string" || !/^\S{1,20}$/.test(value))) {
    errors.push(`${path}: expected a key name (a letter, a digit, or a name like ArrowLeft)`);
    return base;
  }
  if (path === "theme.css" && typeof value === "string" && value.length > MAX_CSS) {
    errors.push(`${path}: at most ${MAX_CSS.toLocaleString("en")} characters`);
    return base;
  }
  if (path === "anki.ankiConnectUrl" && (typeof value !== "string" || !LOCAL_URL.test(value))) {
    errors.push(`${path}: expected an http:// address on this computer (127.0.0.1, localhost or [::1])`);
    return base;
  }
  if ((path === "anki.syncMinutes" || path === "anki.knownInterval")
      && (typeof value !== "number" || !Number.isInteger(value) || value < 1)) {
    errors.push(`${path}: expected a whole number ≥ 1`);
    return base;
  }
  if (Array.isArray(base)) {
    const ok = Array.isArray(value) && value.every((x) => typeof x === "string")
      && (path !== "readings.classColors" || (value.length === 5 && value.every((x) => COLOR.test(x))));
    if (!ok) { errors.push(`${path}: expected ${path === "readings.classColors" ? "5 colours" : "a list of strings"}`); return base; }
    return [...value];
  }
  const expected = base === null ? "string" : typeof base;
  if (typeof value !== expected) { errors.push(`${path}: expected a ${expected}`); return base; }
  const allowed = ENUMS[path] ?? ENUMS[path.replace(/^video\.perSite\.[^.]+\./, "video.perSite.*.")];
  if (allowed && !allowed.includes(value as string)) {
    errors.push(`${path}: expected one of ${allowed.join(", ")}`);
    return base;
  }
  if (isColorPath(path) && !COLOR.test(value as string)) { errors.push(`${path}: expected a colour like #89b4fa`); return base; }
  return value;
}

/** Settings stored or set by policy before other video sites had "youtube" where "video" is now. */
function renamed(layer: unknown): unknown {
  if (!isObj(layer) || !("youtube" in layer)) return layer;
  const { youtube, ...rest } = layer;
  if (!isObj(youtube)) return rest;
  return { ...rest, video: { ...youtube, ...(isObj(rest.video) ? rest.video : {}) } };
}

/** Apply layers over base (later layers win). Bad values are reported in errors and skipped. */
export function mergeSettings(base: Settings, ...layers: unknown[]): { settings: Settings; errors: string[] } {
  const errors: string[] = [];
  let s: unknown = base;
  for (const layer of layers) if (layer !== undefined) s = mergeValue(s, renamed(layer), "", errors);
  return { settings: structuredClone(s) as Settings, errors };
}

async function managed(): Promise<Record<string, unknown>> {
  if (import.meta.env.MODE === "test") {   // end-to-end tests stand in for a policy
    const { __managedStub } = await browser.storage.local.get("__managedStub");
    if (__managedStub) return __managedStub as Record<string, unknown>;
  }
  try {
    return (await browser.storage.managed.get(null)) ?? {};
  } catch {
    return {}; // no policy set
  }
}

/** Defaults ← local settings ← managed (policy) settings. */
export async function loadSettings(): Promise<Settings> {
  const { settings: local } = await browser.storage.local.get("settings");
  const r = mergeSettings(DEFAULT_SETTINGS, local ?? {}, await managed());
  for (const e of r.errors) console.warn(`wordfinch: setting ignored: ${e}`);
  return r.settings;
}

/** The parts of the settings set by policy (shown locked in the options page), with today's names. */
export async function loadManagedSettings(): Promise<Record<string, unknown>> {
  return renamed(await managed()) as Record<string, unknown>;
}

/** Whether a setting's path (e.g. "video.translationMode") is set by policy, given loadManagedSettings(). */
export function lockedBy(policy: Record<string, unknown>): (path: string) => boolean {
  const flatten = (obj: unknown, prefix = ""): string[] =>
    isObj(obj) ? Object.entries(obj).flatMap(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k)) : prefix ? [prefix] : [];
  const paths = flatten(policy);
  return (path) => paths.some((p) => p === path || path.startsWith(p + ".") || p.startsWith(path + "."));
}

/** Merge a patch into the locally stored settings. */
let saving: Promise<void> = Promise.resolve();

/** Save a change (one at a time: each reads what the last one wrote, so none is lost). */
export function saveSettings(patch: unknown): Promise<void> {
  saving = saving.catch(() => {}).then(async () => {
    const { settings: local } = await browser.storage.local.get("settings");
    const merged = deepMerge(isObj(local) ? local : {}, patch);
    await browser.storage.local.set({ settings: merged });
  });
  return saving;
}

function deepMerge(a: Record<string, unknown>, b: unknown): Record<string, unknown> {
  if (!isObj(b)) return a;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k] as Record<string, unknown>, v) : v;
  return out;
}

/** The settings as a site uses them: its own video settings where it has them. */
export function forSite(settings: Settings, site: MediaSite): Settings {
  const own = settings.video.perSite[site];
  if (!own) return settings;
  const video = { ...settings.video };
  if (own.translation !== "default") video.translation = own.translation;
  if (own.translationMode !== "default") video.translationMode = own.translationMode;
  if (own.showSubs !== "default") video.showSubs = own.showSubs;
  if (own.autoPause !== "default") video.autoPause = own.autoPause === "on";
  return { ...settings, video };
}

/** What to save for a change made on a site (keys like q and e): each setting goes to the site's own value
 *  when it has one, else to the general one. */
export function sitePatch(settings: Settings, site: MediaSite, patch: Partial<Settings["video"]>): { video: Record<string, unknown> } {
  const own = settings.video.perSite[site];
  const general: Record<string, unknown> = {};
  const mine: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (own && k in own && own[k as keyof SiteVideo] !== "default") mine[k] = k === "autoPause" ? (v ? "on" : "off") : v;
    else general[k] = v;
  }
  return { video: { ...general, ...(Object.keys(mine).length ? { perSite: { [site]: mine } } : {}) } };
}

/** The deck a card in this language goes to: the language's own, else the general one. */
export function deckFor(settings: Settings, lang: string): string {
  return settings.anki.decks[lang]?.trim() || settings.anki.deck;
}

/** The action among these that a pressed key (KeyboardEvent.key) is set for, or null. */
export function actionOf(settings: Settings, key: string, among: readonly KeyAction[]): KeyAction | null {
  const k = key.length === 1 ? key.toLowerCase() : key;
  return among.find((a) => {
    const set = settings.keys[a];
    return (set.length === 1 ? set.toLowerCase() : set) === k;
  }) ?? null;
}

/** A key as shown in hints ("a", "ArrowLeft" → "←"). */
export function keyLabel(key: string): string {
  const names: Record<string, string> = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", " ": "Space", Escape: "Esc" };
  return names[key] ?? (key.length === 1 ? key.toLowerCase() : key);
}
