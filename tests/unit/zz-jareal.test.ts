import { readFileSync, appendFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { test } from "vitest";
import { JmdictBuilder } from "../../src/packs/ja/jmdict";
import { JaDictionary } from "../../src/packs/ja/dictionary";
import { createJaPack } from "../../src/packs/ja";
const OUT = "/tmp/claude-1001/-home-xilch-claude-projects/756681a3-27be-4415-b213-7b87afa2f11f/scratchpad/jareal.txt";
const log = (s: string) => appendFileSync(OUT, s + "\n");
test("real", async () => {
  const xml = gunzipSync(readFileSync("/tmp/claude-1001/-home-xilch-claude-projects/756681a3-27be-4415-b213-7b87afa2f11f/scratchpad/jmdict/JMdict_e.gz")).toString("utf8");
  const b = new JmdictBuilder();
  for (let i = 0; i < xml.length; i += 65536) b.push(xml.slice(i, i + 65536));
  const d = JaDictionary.fromTsv(b.finish().tsv);
  const pack = createJaPack(async () => d);
  await pack.load();
  const sents = ["私は毎日日本語を勉強しています。", "昨日、友達と一緒に映画を見に行きました。", "この本はとても面白かったです。",
    "雨が降っているので、傘を持って行ってください。", "彼女は日本に住んでいたことがあるそうだ。", "東京駅までどうやって行けばいいですか？",
    "食べられないものはありますか。", "猫が窓から外を眺めていた。", "吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。",
    "国境の長いトンネルを抜けると雪国であった。夜の底が白くなった。"];
  let t = Date.now();
  for (const s of sents) {
    const toks = pack.segment(s);
    log(toks.map((x) => s.slice(x.start, x.end) + (x.key && x.key !== s.slice(x.start, x.end) ? `(${x.key})` : "")).join(" | "));
  }
  log(`all sentences: ${Date.now() - t} ms`);
  const long = sents.join("").repeat(30);
  t = Date.now();
  pack.segment(long.replace(/。/g, "、"));
  log(`${long.length} chars without full stops (cold-ish cache): ${Date.now() - t} ms`);
}, 300_000);
