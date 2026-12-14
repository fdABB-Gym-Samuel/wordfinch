// Detectors only: small enough for content scripts (no dictionaries).
import { detectZh } from "./zh/detect";

const DETECTORS: [string, (text: string) => boolean][] = [["zh", detectZh]];

/** The id of the first language pack whose detector matches, or null. */
export function detectLanguage(text: string): string | null {
  for (const [id, detect] of DETECTORS) if (detect(text)) return id;
  return null;
}

/** The available language packs, for menus. */
export const LANGUAGES: { id: string; name: string }[] = [{ id: "zh", name: "Chinese" }];
