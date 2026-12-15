// Builds the Chinese dictionary file from the vendored snapshots, for tests (the extension itself
// downloads CC-CEDICT and jieba's counts and builds the same file in the browser):
//   data/cedict_ts.u8.gz + data/jieba-dict.txt.gz → tests/fixtures/pages/packs/zh/dict.tsv.gz
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { buildZhTsv } from "../src/packs/zh/build.ts";

const root = resolve(import.meta.dirname, "..");
const read = (p: string) => gunzipSync(readFileSync(resolve(root, p))).toString("utf8");
const { tsv, entries } = buildZhTsv(read("data/cedict_ts.u8.gz"), read("data/jieba-dict.txt.gz"));
const out = resolve(root, "tests/fixtures/pages/packs/zh/dict.tsv.gz");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, gzipSync(tsv, { level: 9 }));
console.log(`zh: ${entries} entries → ${out}`);
