import { expect, test } from "vitest";
import { createZhPack } from "../../src/packs/zh";
import { detectLanguage } from "../../src/packs/detect";
import { fixtureDictionary } from "./zh-fixture";

const pack = createZhPack(async () => fixtureDictionary());
await pack.load();

test("lookup by traditional gives the simplified headword", () => {
  expect(pack.lookup("學習")[0]).toMatchObject({ headword: "学习", variants: ["學習"], reading: "xuéxí", senses: ["to learn", "to study"] });
});

test("lookup falls back to the longest dictionary prefix", () => {
  expect(pack.lookup("家里学")[0].headword).toBe("家里");
  expect(pack.lookup("xyz")).toEqual([]);
});

test("common readings come before names and variants", () => {
  expect(pack.lookup("中国")[0].reading).toBe("Zhōngguó");          // only entry
  expect(pack.lookup("了").map((e) => e.reading)).toEqual(["le", "liǎo"]);
});

test("simplified with several traditional forms lists them all", () => {
  expect(pack.lookup("干").map((e) => e.variants)).toEqual([["乾"], ["幹"]]);
});

test("readingOf gives tone classes", () => {
  expect(pack.readingOf!("发展")!.map((s) => s.cls)).toEqual([1, 3]);
  expect(pack.readingOf!("龘")).toBeNull();
});

test("normalize maps traditional to simplified", () => {
  expect(pack.normalize("學習")).toBe("学习");
  expect(pack.normalize("龘")).toBe("龘");
});

test("detectLanguage", () => {
  expect(detectLanguage("Hello world")).toBeNull();
  expect(detectLanguage("I like 中")).toBeNull();
  expect(detectLanguage("今天天气很好")).toBe("zh");
});

test("a failed dictionary load is retried on the next call", async () => {
  let calls = 0;
  const p = createZhPack(async () => { if (++calls === 1) throw new Error("network"); return fixtureDictionary(); });
  await expect(p.load()).rejects.toThrow("network");
  await p.load();
  expect(p.lookup("学习")[0].headword).toBe("学习");
});

test("cross-references in senses get readable pinyin", async () => {
  const { formatSense } = await import("../../src/packs/zh");
  expect(formatSense('as in 皮革的[pi2 ge2 de5] "one made of leather"')).toBe('as in 皮革的 pígéde "one made of leather"');
  expect(formatSense("see 跑堂兒的|跑堂儿的[pao3 tang2 r5 de5]")).toBe("see 跑堂儿的 pǎotángrde");
  expect(formatSense("CL:個|个[ge4]")).toBe("CL:个 gè");
  expect(formatSense("to learn")).toBe("to learn");
});

test("text for the translation engine is in simplified characters (its model reads only those)", () => {
  expect(pack.translateAs).toBe("zh-Hans");
  expect(pack.forTranslation!("我在家裡學習中文。")).toBe("我在家里学习中文。");
  expect(pack.forTranslation!("我學習 oh 龘")).toBe("我学习 oh 龘");   // what isn't a word stays
});

test("a doubled verb (A了A, A一A) gets a reading for each character as written", () => {
  const segs = pack.readingOfSurface!("家了家", "家")!;
  expect(segs.map((s) => [s.text, s.reading])).toEqual([["家", "jiā"], ["了", "le"], ["家", "jiā"]]);
  // anything else: the key's reading, as before
  expect(pack.readingOfSurface!("學習", "学习")).toEqual(pack.readingOf!("学习"));
});
