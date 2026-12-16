// Downloading a dictionary's sources and building its language pack's file (in the background).
import { buildZhTsv } from "../packs/zh/build";
import { TeiBuilder } from "../packs/spaced/tei";
import { JmdictBuilder } from "../packs/ja/jmdict";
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

/** TEI dictionaries (one source) are read as they come: some are over 100 MB. */
async function installTei(item: DictionaryItem, store: DictionaryStore, fetch: typeof globalThis.fetch, url: string,
    formsUrl: string | null, report: (share: number) => void, expected: number): Promise<{ entries: number }> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`couldn't download ${new URL(url).hostname} (${res.status})`);
  const total = Number(res.headers.get("content-length")) || expected;
  const builder = new TeiBuilder();
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    builder.push(value);
    got += value.length;
    report((formsUrl ? 0.8 : 0.95) * Math.min(1, got / total));
  }
  if (formsUrl) {   // inflected forms → dictionary forms
    builder.forms(await download(formsUrl, fetch, () => {}));
    report(0.95);
  }
  const { tsv, entries } = builder.finish();
  await store.save({ id: item.id, lang: item.lang, entries }, tsv);
  report(1);
  return { entries };
}

/** JMdict: about 11 MB of gzip, 60 MB of XML, read as it comes. */
async function installJmdict(item: DictionaryItem, store: DictionaryStore, fetch: typeof globalThis.fetch, url: string,
    report: (share: number) => void): Promise<{ entries: number }> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`couldn't download ${new URL(url).hostname} (${res.status})`);
  const builder = new JmdictBuilder();
  const reader = res.body.pipeThrough(new DecompressionStream("gzip")).pipeThrough(new TextDecoderStream()).getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    builder.push(value);
    got += value.length;
    report(0.9 * Math.min(1, got / 60e6));
  }
  const { tsv, entries } = builder.finish();
  report(0.95);
  await store.save({ id: item.id, lang: item.lang, entries }, tsv);
  report(1);
  return { entries };
}

export async function installDictionary(item: DictionaryItem, store: DictionaryStore, opts: InstallOptions = {}): Promise<{ entries: number }> {
  const fetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  if (item.id === "ja-jmdict") {
    const rewrite = opts.rewrite ?? ((u: string) => u);
    return installJmdict(item, store, fetch, rewrite(item.sources[0].url), (s) => opts.progress?.(Math.min(1, s)));
  }
  if (item.id.endsWith("-wikdict")) {
    const mb = Number(/(\d+) MB/.exec(item.size)?.[1] ?? 10);
    const rewrite = opts.rewrite ?? ((u: string) => u);
    return installTei(item, store, fetch, rewrite(item.sources[0].url), item.sources[1] ? rewrite(item.sources[1].url) : null,
      (s) => opts.progress?.(Math.min(1, s)), mb * 1e6);
  }
  const build = BUILDERS[item.id];
  if (!build) throw new Error(`Wordfinch can't build ${item.name}`);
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
