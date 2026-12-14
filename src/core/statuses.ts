import { openDB, type IDBPDatabase } from "idb";
import { STATUSES, type Status } from "./types";

export interface StatusRecord { lang: string; key: string; status: Exclude<Status, "unknown">; updated: number }
export interface StatusExport { format: "glean-statuses"; version: 1; statuses: StatusRecord[] }

/** Word statuses in IndexedDB. A word that isn't stored is unknown. */
export class StatusStore {
  private constructor(private db: IDBPDatabase) {}

  static async open(dbName = "glean"): Promise<StatusStore> {
    const db = await openDB(dbName, 1, {
      upgrade(db) { db.createObjectStore("statuses", { keyPath: ["lang", "key"] }); },
    });
    return new StatusStore(db);
  }

  async get(lang: string, keys: string[]): Promise<Map<string, Status>> {
    const tx = this.db.transaction("statuses");
    const out = new Map<string, Status>();
    await Promise.all(keys.map(async (k) => {
      const r = (await tx.store.get([lang, k])) as StatusRecord | undefined;
      out.set(k, r?.status ?? "unknown");
    }));
    return new Map(keys.map((k) => [k, out.get(k)!]));
  }

  /** Apply changes; returns each word's previous status. "unknown" deletes the record. */
  async set(lang: string, changes: Record<string, Status>): Promise<Record<string, Status>> {
    const tx = this.db.transaction("statuses", "readwrite");
    const previous: Record<string, Status> = {};
    const now = Date.now();
    for (const [key, status] of Object.entries(changes)) {
      if (!STATUSES.includes(status)) throw new Error(`invalid status "${status}"`);
      const r = (await tx.store.get([lang, key])) as StatusRecord | undefined;
      previous[key] = r?.status ?? "unknown";
      if (status === "unknown") await tx.store.delete([lang, key]);
      else await tx.store.put({ lang, key, status, updated: now } satisfies StatusRecord);
    }
    await tx.done;
    return previous;
  }

  async exportAll(): Promise<StatusExport> {
    return { format: "glean-statuses", version: 1, statuses: (await this.db.getAll("statuses")) as StatusRecord[] };
  }

  /** Import an export file's contents. Validates everything first; on error nothing changes. */
  async importAll(data: unknown, mode: "merge" | "replace"): Promise<number> {
    const d = data as Partial<StatusExport> | null;
    if (!d || d.format !== "glean-statuses" || d.version !== 1 || !Array.isArray(d.statuses)) {
      throw new Error("this file is not a glean status export");
    }
    const records = d.statuses.map((r, i) => {
      const ok = r && typeof r.lang === "string" && typeof r.key === "string" && r.key !== ""
        && STATUSES.includes(r.status) && r.status !== ("unknown" as Status);
      if (!ok) throw new Error(`entry ${i + 1} has a missing or invalid lang, key or status`);
      return { lang: r.lang, key: r.key, status: r.status, updated: typeof r.updated === "number" ? r.updated : Date.now() };
    });
    const tx = this.db.transaction("statuses", "readwrite");
    if (mode === "replace") await tx.store.clear();
    for (const r of records) await tx.store.put(r);
    await tx.done;
    return records.length;
  }
}
