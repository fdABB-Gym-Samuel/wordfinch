import { openDB, type IDBPDatabase } from "idb";
import { STATUSES, type Status } from "./types";

/** A manual status. "unknown" records are kept as markers of a removal (so syncing knows it's newer). */
export interface StatusRecord { lang: string; key: string; status: Status; updated: number }
export interface StatusExport { format: "wordfinch-statuses"; version: 1; statuses: StatusRecord[] }
/** Manual statuses as mirrored in Anki: "lang\u0001key" → [status, updatedMs]. */
export type ManualRecords = Record<string, [Status, number]>;
/** A card waiting to reach AnkiWeb. uid makes adding it to the collection idempotent. */
export interface QueuedCard { id?: number; uid: string; lang: string; fields: Record<string, string>; media?: { field: string; name: string; data: string }[] }

const SEP = "\u0001";
const range = (lang: string) => IDBKeyRange.bound([lang, ""], [lang, "￿"]);

/** The status shown: manual tracked/ignored win, then what Anki says, then the manual status. */
function effective(manual: Status | undefined, anki: Status | undefined): Status {
  if (manual === "tracked" || manual === "ignored") return manual;
  if (anki) return anki;
  if (manual === "known" || manual === "learning") return manual;
  return "unknown";
}

/** Word statuses in IndexedDB: the user's own (manual) layer over the layer Anki implies. */
export class StatusStore {
  private constructor(private db: IDBPDatabase) {}

  static async open(dbName = "wordfinch"): Promise<StatusStore> {
    const db = await openDB(dbName, 2, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) db.createObjectStore("statuses", { keyPath: ["lang", "key"] });
        if (oldVersion < 2) {
          db.createObjectStore("anki", { keyPath: ["lang", "key"] });
          db.createObjectStore("cards", { keyPath: "id", autoIncrement: true });
        }
      },
    });
    return new StatusStore(db);
  }

  async get(lang: string, keys: string[]): Promise<Map<string, Status>> {
    const tx = this.db.transaction(["statuses", "anki"]);
    const m = tx.objectStore("statuses"), a = tx.objectStore("anki");
    const out = await Promise.all(keys.map(async (k) => {
      const [r, s] = await Promise.all([m.get([lang, k]), a.get([lang, k])]);
      return [k, effective((r as StatusRecord | undefined)?.status, (s as { status: Status } | undefined)?.status)] as const;
    }));
    return new Map(out);
  }

  /** Set manual statuses; returns each word's previous (effective) status. */
  async set(lang: string, changes: Record<string, Status>): Promise<Record<string, Status>> {
    for (const s of Object.values(changes)) if (!STATUSES.includes(s)) throw new Error(`invalid status "${s}"`);
    const previous = Object.fromEntries(await this.get(lang, Object.keys(changes)));
    const tx = this.db.transaction("statuses", "readwrite");
    const now = Date.now();
    for (const [key, status] of Object.entries(changes)) await tx.store.put({ lang, key, status, updated: now } satisfies StatusRecord);
    await tx.done;
    return previous;
  }

  /** Replace what Anki says for one language; returns the words whose shown status changed. */
  async setAnki(lang: string, statuses: Record<string, Status>): Promise<Record<string, Status>> {
    const old = (await this.db.getAll("anki", range(lang))) as { key: string }[];
    const keys = [...new Set([...old.map((r) => r.key), ...Object.keys(statuses)])];
    const before = await this.get(lang, keys);
    const tx = this.db.transaction("anki", "readwrite");
    await tx.store.delete(range(lang));
    for (const [key, status] of Object.entries(statuses)) await tx.store.put({ lang, key, status });
    await tx.done;
    const after = await this.get(lang, keys);
    const changes: Record<string, Status> = {};
    for (const k of keys) if (before.get(k) !== after.get(k)) changes[k] = after.get(k)!;
    return changes;
  }

  /** Words the user gave this status themselves. */
  async keysWith(lang: string, status: Status): Promise<string[]> {
    return ((await this.db.getAll("statuses", range(lang))) as StatusRecord[]).filter((r) => r.status === status).map((r) => r.key);
  }

  /** Words Anki has a status for (for the segmenter). */
  async ankiKeys(lang: string): Promise<string[]> {
    return ((await this.db.getAll("anki", range(lang))) as { key: string }[]).map((r) => r.key);
  }

  /** All manual records (including removal markers), for mirroring into Anki. */
  async manualRecords(): Promise<ManualRecords> {
    const all = (await this.db.getAll("statuses")) as StatusRecord[];
    return Object.fromEntries(all.map((r) => [`${r.lang}${SEP}${r.key}`, [r.status, r.updated]]));
  }

  /** Take records from Anki that are newer than ours; returns shown-status changes per language. */
  async applyManual(records: ManualRecords): Promise<Record<string, Record<string, Status>>> {
    const newer: StatusRecord[] = [];
    for (const [k, [status, updated]] of Object.entries(records)) {
      const i = k.indexOf(SEP);
      if (i < 0 || !STATUSES.includes(status)) continue;
      const lang = k.slice(0, i), key = k.slice(i + 1);
      const mine = (await this.db.get("statuses", [lang, key])) as StatusRecord | undefined;
      if (!mine || mine.updated < updated) newer.push({ lang, key, status, updated });
    }
    const changes: Record<string, Record<string, Status>> = {};
    for (const r of newer) {
      const before = (await this.get(r.lang, [r.key])).get(r.key);
      await this.db.put("statuses", r);
      const after = (await this.get(r.lang, [r.key])).get(r.key)!;
      if (before !== after) (changes[r.lang] ??= {})[r.key] = after;
    }
    return changes;
  }

  async exportAll(): Promise<StatusExport> {
    const all = (await this.db.getAll("statuses")) as StatusRecord[];
    return { format: "wordfinch-statuses", version: 1, statuses: all.filter((r) => r.status !== "unknown") };
  }

  /** Import an export file's contents (manual statuses). Validates everything first; on error nothing changes. */
  async importAll(data: unknown, mode: "merge" | "replace"): Promise<number> {
    const d = data as Partial<StatusExport> | null;
    if (!d || d.format !== "wordfinch-statuses" || d.version !== 1 || !Array.isArray(d.statuses)) {
      throw new Error("this file is not a wordfinch status export");
    }
    const now = Date.now();
    const records = d.statuses.map((r, i) => {
      const ok = r && typeof r.lang === "string" && typeof r.key === "string" && r.key !== ""
        && STATUSES.includes(r.status) && r.status !== "unknown";
      if (!ok) throw new Error(`entry ${i + 1} has a missing or invalid lang, key or status`);
      return { lang: r.lang, key: r.key, status: r.status, updated: typeof r.updated === "number" ? r.updated : now };
    });
    const tx = this.db.transaction("statuses", "readwrite");
    if (mode === "replace") {
      // removals become markers so they win over older copies in Anki
      for (const r of (await tx.store.getAll()) as StatusRecord[]) await tx.store.put({ ...r, status: "unknown", updated: now });
    }
    for (const r of records) await tx.store.put(r);
    await tx.done;
    return records.length;
  }

  // ----- cards waiting for the helper -----

  async queueCard(card: QueuedCard): Promise<number> {
    const { id: _, ...rest } = card;
    return (await this.db.add("cards", rest)) as number;
  }

  async queuedCards(): Promise<QueuedCard[]> {
    return (await this.db.getAll("cards")) as QueuedCard[];
  }

  async removeCard(id: number): Promise<void> {
    await this.db.delete("cards", id);
  }
}
