import { DictionaryStore } from "../catalogue/store";
import type { LanguagePack } from "../core/types";
import { LANGUAGES } from "./detect";
import { createSpacedPack, SpacedDictionary } from "./spaced";
import { createJaPack } from "./ja";
import { JaDictionary } from "./ja/dictionary";
import { createZhPack } from "./zh";
import { ZhDictionary } from "./zh/dictionary";

/** A language whose dictionary isn't installed (the user adds it from the catalogue). */
export class NotInstalledError extends Error {
  constructor(readonly lang: string, name: string) {
    super(`The ${name} dictionary isn't installed: add it in Wordfinch's settings (Dictionaries and word lists).`);
  }
}

const store = new DictionaryStore();

const FACTORIES: Record<string, () => LanguagePack> = {
  zh: () => createZhPack(async () => {
    const text = await store.text("zh");
    if (!text) throw new NotInstalledError("zh", "Chinese");
    return ZhDictionary.fromTsv(text);
  }),
  ja: () => createJaPack(async () => {
    // an older Japanese dictionary (WikDict) doesn't fit this pack: install JMdict instead
    if ((await store.installed()).ja?.id !== "ja-jmdict") throw new NotInstalledError("ja", "Japanese");
    const text = await store.text("ja");
    if (!text) throw new NotInstalledError("ja", "Japanese");
    return JaDictionary.fromTsv(text);
  }),
  // every other language: the browser's word breaks and a bilingual dictionary
  ...Object.fromEntries(LANGUAGES.filter((l) => l.id !== "zh" && l.id !== "ja").map((l) => [l.id, () => createSpacedPack(l, async () => {
    const text = await store.text(l.id);
    if (!text) throw new NotInstalledError(l.id, l.name);
    return SpacedDictionary.fromTsv(text, l.bcp47);
  })])),
};
const packs = new Map<string, LanguagePack>();

/** A loaded language pack (cached). */
export async function getPack(id: string): Promise<LanguagePack> {
  let pack = packs.get(id);
  if (!pack) {
    const make = FACTORIES[id];
    if (!make) throw new Error(`no language pack "${id}"`);
    packs.set(id, (pack = make()));
  }
  await pack.load();
  return pack;
}

/** Drop a loaded pack (its dictionary was installed again or removed). */
export function forgetPack(id: string): void {
  packs.delete(id);
}

export { store as dictionaries };
