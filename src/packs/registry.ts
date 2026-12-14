import type { LanguagePack } from "../core/types";
import { createZhPack } from "./zh";
import { loadZhDictionary } from "./zh/dictionary";

const FACTORIES: Record<string, () => LanguagePack> = {
  zh: () => createZhPack(() => loadZhDictionary(browser.runtime.getURL("/packs/zh/dict.tsv.gz"))),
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
