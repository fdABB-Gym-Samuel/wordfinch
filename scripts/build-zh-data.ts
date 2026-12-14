// Builds the Chinese pack's dictionary file from the vendored snapshots:
//   data/cedict_ts.u8.gz + data/jieba-dict.txt.gz → public/packs/zh/dict.tsv.gz
// One row per CC-CEDICT entry with the jieba frequency of its simplified form
// (0 when jieba doesn't have the word). The first line is "#total\t<n>".
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { encodeRow, parseCedictLine } from "../src/packs/zh/cedict.ts";

const root = resolve(import.meta.dirname, "..");
const read = (p: string) => gunzipSync(readFileSync(resolve(root, p))).toString("utf8");

const freq = new Map<string, number>();
let total = 0;
for (const line of read("data/jieba-dict.txt.gz").split("\n")) {
  const [word, n] = line.split(" ");
  if (!word || !n) continue;
  freq.set(word, Number(n));
  total += Number(n);
}

const rows = [`#total\t${total}`];
for (const line of read("data/cedict_ts.u8.gz").split("\n")) {
  const e = parseCedictLine(line.trimEnd());
  if (e) rows.push(encodeRow(e, freq.get(e.simp) ?? 0));
}

const out = resolve(root, "public/packs/zh/dict.tsv.gz");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, gzipSync(rows.join("\n") + "\n", { level: 9 }));
console.log(`zh: ${rows.length - 1} entries, jieba total ${total} → ${out}`);
