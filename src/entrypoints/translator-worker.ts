// The translation engine (Mozilla's Bergamot, as in Firefox) in a worker: downloads the engine and the
// model for a language pair from Mozilla on first use, checks them against Mozilla's published hashes,
// keeps them in IndexedDB, and translates text locally. Nothing but the downloads leaves the computer.
import { openDB } from "idb";
import { pickFiles, pickWasm, type Attachment, type ModelRecord, type WasmRecord } from "../mt/models";

declare function importScripts(...urls: string[]): void;
declare function loadBergamot(module: Record<string, unknown>): Bergamot;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Bergamot = any;

export interface WorkerRequest { id: number; from: string; to: string; texts: string[]; records: string; attachments: string }
export type WorkerMessage =
  | { id: number; type: "progress"; loaded: number; total: number }
  | { id: number; type: "done"; ok: true; result: string[] }
  | { id: number; type: "done"; ok: false; error: string };

const ALIGN: Record<string, number> = { model: 256, lex: 64, vocab: 64, srcvocab: 64, trgvocab: 64 };

export default defineUnlistedScript(() => {
  importScripts("/translator/bergamot-translator.js");
  const post = (m: WorkerMessage) => (self as unknown as Worker).postMessage(m);
  const db = openDB("wordfinch-mt", 1, { upgrade(d) { d.createObjectStore("files"); d.createObjectStore("selections"); } });
  let bergamot: Promise<Bergamot> | null = null;
  const engines = new Map<string, Promise<{ model: Bergamot; service: Bergamot }>>();

  async function sha256(buf: ArrayBuffer) {
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buf)), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  /** A file by its hash: from IndexedDB, or downloaded (with progress) and checked. */
  async function file(att: Attachment, base: string, progress: (n: number) => void): Promise<ArrayBuffer> {
    const cached = (await (await db).get("files", att.hash)) as ArrayBuffer | undefined;
    if (cached) { progress(att.size); return cached; }
    const res = await fetch(new URL(att.location, base).href);
    if (!res.ok || !res.body) throw new Error(`download failed (${res.status})`);
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.byteLength;
      progress(got);
    }
    const buf = new Uint8Array(got);
    let at = 0;
    for (const p of parts) { buf.set(p, at); at += p.byteLength; }
    if ((await sha256(buf.buffer)) !== att.hash) throw new Error("a downloaded translation file didn't match Mozilla's checksum");
    await (await db).put("files", buf.buffer, att.hash);
    return buf.buffer;
  }

  /** Which files to use: Mozilla's current list, or (offline) the ones used last time. */
  async function select(from: string, to: string, records: string) {
    const key = `${from}>${to}`;
    try {
      const [m, w] = await Promise.all([
        fetch(`${records}/translations-models/records`).then((r) => r.json()),
        fetch(`${records}/translations-wasm/records`).then((r) => r.json()),
      ]);
      const files = pickFiles(m.data as ModelRecord[], from, to);
      const wasm = pickWasm(w.data as WasmRecord[]);
      if (!files || !wasm) return null;
      const sel = { files, wasm };
      await (await db).put("selections", sel, key);
      return sel;
    } catch (e) {
      const sel = await (await db).get("selections", key);
      if (sel) return sel as { files: Record<string, ModelRecord>; wasm: WasmRecord };
      throw e;
    }
  }

  async function engine(id: number, from: string, to: string, records: string, attachments: string) {
    const key = `${from}>${to}`;
    let e = engines.get(key);
    if (!e) {
      e = (async () => {
        const sel = await select(from, to, records);
        if (!sel) throw new Error(`Mozilla has no translation model from ${from} to ${to}`);
        const all = [sel.wasm.attachment, ...Object.values(sel.files).map((f) => f.attachment)];
        const total = all.reduce((n, a) => n + a.size, 0);
        const done = new Map<string, number>();
        const progress = (hash: string) => (n: number) => {
          done.set(hash, n);
          post({ id, type: "progress", loaded: [...done.values()].reduce((a, b) => a + b, 0), total });
        };
        const wasmBinary = await file(sel.wasm.attachment, attachments, progress(sel.wasm.attachment.hash));
        const bytes: Record<string, ArrayBuffer> = {};
        for (const [type, rec] of Object.entries(sel.files)) bytes[type] = await file(rec.attachment, attachments, progress(rec.attachment.hash));
        const b = await (bergamot ??= new Promise((resolve, reject) => {
          const m = loadBergamot({
            INITIAL_MEMORY: 41_943_040, print: () => {}, printErr: () => {},
            onAbort: () => reject(new Error("the translation engine didn't start")),
            onRuntimeInitialized: async () => { await Promise.resolve(); resolve(m); },
            wasmBinary,
          });
        }));
        const aligned = (type: string) => {
          const mem = new b.AlignedMemory(bytes[type].byteLength, ALIGN[type]);
          mem.getByteArrayView().set(new Uint8Array(bytes[type]));
          return mem;
        };
        const vocabs = new b.AlignedMemoryList();
        if (bytes.vocab) vocabs.push_back(aligned("vocab"));
        else { vocabs.push_back(aligned("srcvocab")); vocabs.push_back(aligned("trgvocab")); }
        const indent = "            ";
        const config = "\n" + Object.entries({
          "beam-size": "1", normalize: "1.0", "word-penalty": "0", "max-length-break": "128", "mini-batch-words": "1024",
          workspace: "128", "max-length-factor": "2.0", "skip-cost": "true", "cpu-threads": "0", quiet: "true",
          "quiet-translation": "true", "gemm-precision": sel.files.model.name.endsWith("intgemm8.bin") ? "int8shiftAll" : "int8shiftAlphaAll",
          alignment: "soft",
        }).map(([k, v]) => `${indent}${k}: ${v}\n`).join("") + indent;
        const model = new b.TranslationModel(from, to, config, aligned("model"), bytes.lex ? aligned("lex") : null, vocabs, null);
        return { model, service: new b.BlockingService({ cacheSize: 0 }) };
      })();
      engines.set(key, e);
      e.catch(() => engines.delete(key));   // try again next time
    }
    return e;
  }

  self.addEventListener("message", async (ev: MessageEvent<WorkerRequest>) => {
    const { id, from, to, texts, records, attachments } = ev.data;
    try {
      const { model, service } = await engine(id, from, to, records, attachments);
      const b = await bergamot!;
      const result = texts.map((text) => {
        const t = text.trim();
        if (!t) return "";
        const msgs = new b.VectorString();
        const opts = new b.VectorResponseOptions();
        msgs.push_back(t);
        opts.push_back({ qualityScores: false, alignment: false, html: false });
        try {
          return service.translate(model, msgs, opts).get(0).getTranslatedText() as string;
        } finally {
          msgs.delete();
          opts.delete();
        }
      });
      post({ id, type: "done", ok: true, result });
    } catch (e) {
      post({ id, type: "done", ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  });
});
