import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { expect, test } from "vitest";
import { ZhDictionary } from "../../src/packs/zh/dictionary";
import { segmentZh } from "../../src/packs/zh/segment";

const file = resolve(import.meta.dirname, "../fixtures/pages/packs/zh/dict.tsv.gz");

test.skipIf(!existsSync(file))("real dictionary segments everyday sentences", () => {
  const t0 = performance.now();
  const dict = ZhDictionary.fromTsv(gunzipSync(readFileSync(file)).toString("utf8"));
  expect(performance.now() - t0).toBeLessThan(15_000);   // ~1–2 s alone; slower while other tests run
  const words = (s: string) => segmentZh(dict, s).filter((t) => t.key).map((t) => s.slice(t.start, t.end));
  expect(words("我想你们在家里学习中文")).toEqual(["我", "想", "你们", "在", "家里", "学习", "中文"]);
  expect(words("发展中国家")).toEqual(["发展中国家"]);
}, 30_000);
