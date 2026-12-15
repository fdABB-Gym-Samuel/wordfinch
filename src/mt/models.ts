// Choosing Mozilla's translation files (the engine Firefox uses) from its public Remote Settings records.

export interface Attachment { hash: string; size: number; location: string }
export interface ModelRecord {
  name: string; fromLang: string; toLang: string; fileType: string; version: string;
  filter_expression?: string; attachment: Attachment;
}
export interface WasmRecord { name: string; version: string; filter_expression?: string; attachment: Attachment }

export const RECORDS = "https://firefox.settings.services.mozilla.com/v1/buckets/main/collections";
export const ATTACHMENTS = "https://firefox-settings-attachments.cdn.mozilla.net/";

/** YouTube/BCP 47 language codes → the codes Mozilla's models use (zh-Hans / zh-Hant; else the base language). */
export function mozillaLang(code: string): string {
  if (/^zh(-|$)/i.test(code)) return /-(Hant|TW|HK|MO)\b/i.test(code) ? "zh-Hant" : "zh-Hans";
  return code.split("-")[0].toLowerCase();
}

/** Released (no "a1"-style pre-release) and meant for desktop. */
const usable = (r: { version: string; filter_expression?: string }) =>
  /^\d+(\.\d+)*$/.test(r.version) && !/OS == 'Android'/.test(r.filter_expression ?? "");

const newer = (a: string, b: string) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

/** The files of the newest usable version for a pair: model, lex (if any), vocab or srcvocab + trgvocab. */
export function pickFiles(records: ModelRecord[], from: string, to: string): Record<string, ModelRecord> | null {
  const mine = records.filter((r) => r.fromLang === from && r.toLang === to && usable(r));
  const versions = [...new Set(mine.map((r) => r.version))].sort((a, b) => (newer(a, b) ? -1 : 1));
  for (const v of versions) {
    const files = Object.fromEntries(mine.filter((r) => r.version === v).map((r) => [r.fileType, r]));
    if (files.model && (files.vocab || (files.srcvocab && files.trgvocab))) return files;
  }
  return null;
}

/** The newest usable translation engine (bergamot-translator wasm). */
export function pickWasm(records: WasmRecord[]): WasmRecord | null {
  return records.filter((r) => r.name === "bergamot-translator" && usable(r))
    .sort((a, b) => (newer(a.version, b.version) ? -1 : 1))[0] ?? null;
}
