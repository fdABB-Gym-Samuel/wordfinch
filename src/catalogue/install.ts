// Downloading a dictionary's sources and building its language pack's file (in the background).
import { buildZhTsv } from "../packs/zh/build";
import type { DictionaryItem } from "./catalogue";
import type { DictionaryStore } from "./store";

/** Per dictionary: its sources' texts → the pack's file. */
const BUILDERS: Record<string, (texts: string[]) => { tsv: string; entries: number }> = {
  "zh-cedict": ([cedict, jieba]) => buildZhTsv(cedict, jieba),
};

export interface InstallOptions {
  fetch?: typeof globalThis.fetch;
  /** Where a source URL is fetched from (tests use a stand-in server). */
  rewrite?: (url: string) => string;
  /** Share of the work done, 0–1. */
  progress?: (done: number) => void;
}

/** A source file's text (gunzipped when it's gzip), counting bytes as they come. */
async function download(url: string, fetch: typeof globalThis.fetch, onBytes: (n: number) => void): Promise<string> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`couldn't download ${new URL(url).hostname} (${res.status})`);
  const parts: Uint8Array[] = [];
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    onBytes(value.byteLength);
  }
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) { bytes.set(p, at); at += p.byteLength; }
  const gz = bytes[0] === 0x1f && bytes[1] === 0x8b;
  const stream = new Blob([bytes]).stream();
  return new Response(gz ? stream.pipeThrough(new DecompressionStream("gzip")) : stream).text();
}

export async function installDictionary(item: DictionaryItem, store: DictionaryStore, opts: InstallOptions = {}): Promise<{ entries: number }> {
  const build = BUILDERS[item.id];
  if (!build) throw new Error(`Wordfinch can't build ${item.name}`);
  const fetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const rewrite = opts.rewrite ?? ((u) => u);
  // progress: downloading is most of the wait (about 9 MB of 10 "units"); building the rest
  const EXPECTED = 9_000_000;
  let got = 0;
  const report = (share: number) => opts.progress?.(Math.min(1, share));
  const texts = await Promise.all(item.sources.map((s) => download(rewrite(s.url), fetch, (n) => {
    got += n;
    report(0.9 * Math.min(1, got / EXPECTED));
  })));
  report(0.92);
  const { tsv, entries } = build(texts);
  await store.save({ id: item.id, lang: item.lang, entries }, tsv);
  report(1);
  return { entries };
}
