// Installed dictionaries, kept in IndexedDB (gzip-compressed), one per language.
import { openDB, type IDBPDatabase } from "idb";

export interface Installed { id: string; lang: string; entries: number; installedAt?: number }

async function gzip(text: string): Promise<Blob> {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
}
async function gunzip(blob: Blob): Promise<string> {
  return new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

export class DictionaryStore {
  private db: Promise<IDBPDatabase>;

  constructor(name = "wordfinch-data") {
    this.db = openDB(name, 1, { upgrade(d) { d.createObjectStore("dictionaries"); } });
  }

  /** What's installed, by language. */
  async installed(): Promise<Record<string, Installed>> {
    const db = await this.db;
    const out: Record<string, Installed> = {};
    for (const key of await db.getAllKeys("dictionaries")) {
      const v = await db.get("dictionaries", key);
      if (v) out[String(key)] = v.info;
    }
    return out;
  }

  async save(info: Installed, text: string): Promise<void> {
    const data = await gzip(text);
    // stored as bytes: Blobs in IndexedDB aren't kept by every browser context
    await (await this.db).put("dictionaries", { info: { ...info, installedAt: info.installedAt ?? Date.now() }, data: await data.arrayBuffer() }, info.lang);
  }

  /** The pack's file for a language, or null when none is installed. */
  async text(lang: string): Promise<string | null> {
    const v = await (await this.db).get("dictionaries", lang);
    return v ? gunzip(new Blob([v.data])) : null;
  }

  async remove(lang: string): Promise<void> {
    await (await this.db).delete("dictionaries", lang);
  }
}
