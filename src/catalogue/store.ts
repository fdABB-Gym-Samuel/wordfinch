// Installed dictionaries, kept in IndexedDB (gzip-compressed), one per language. Also files the user picked on a
// settings page, on their way to the background (which installs them).
import { openDB, type IDBPDatabase } from "idb";

export interface Installed {
  id: string; lang: string; entries: number; installedAt?: number;
  /** Built from the user's own copy of its first source: the file's name or the link. */
  own?: string;
  /** That copy's link (it can be fetched again to update). */
  ownUrl?: string;
}

async function gzip(text: string): Promise<Blob> {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
}
async function gunzip(blob: Blob): Promise<string> {
  return new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).text();
}

export class DictionaryStore {
  private db: Promise<IDBPDatabase>;

  constructor(name = "wordfinch-data") {
    this.db = openDB(name, 2, { upgrade(d, old) {
      if (old < 1) d.createObjectStore("dictionaries");
      if (old < 2) d.createObjectStore("uploads");
    } });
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

  /** Keep a file's bytes for the background to read once (returns its key). */
  async putUpload(data: ArrayBuffer): Promise<string> {
    const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await (await this.db).put("uploads", data, key);
    return key;
  }

  /** A kept file's bytes, removed as they're read. */
  async takeUpload(key: string): Promise<ArrayBuffer | null> {
    const db = await this.db;
    const data = await db.get("uploads", key);
    await db.delete("uploads", key);
    return data ?? null;
  }

  async remove(lang: string): Promise<void> {
    await (await this.db).delete("dictionaries", lang);
  }
}
