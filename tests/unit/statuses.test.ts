import { beforeEach, expect, test } from "vitest";
import { StatusStore } from "../../src/core/statuses";

let s: StatusStore;
let n = 0;
beforeEach(async () => { s = await StatusStore.open(`t${n++}`); });

test("missing words are unknown", async () => {
  await s.set("zh", { 学习: "known", 中文: "learning" });
  expect(await s.get("zh", ["学习", "龘"])).toEqual(new Map([["学习", "known"], ["龘", "unknown"]]));
});

test("languages are separate", async () => {
  await s.set("zh", { a: "known" });
  expect((await s.get("en", ["a"])).get("a")).toBe("unknown");
});

test("set returns the previous statuses; unknown deletes", async () => {
  await s.set("zh", { 学习: "known" });
  expect(await s.set("zh", { 学习: "unknown", 中文: "tracked" })).toEqual({ 学习: "known", 中文: "unknown" });
  expect((await s.exportAll()).statuses.map((r) => r.key)).toEqual(["中文"]);
});

test("export and import round-trip", async () => {
  await s.set("zh", { 学习: "known", 中文: "ignored" });
  const ex = await s.exportAll();
  const fresh = await StatusStore.open(`t${n++}`);
  expect(await fresh.importAll(JSON.parse(JSON.stringify(ex)), "replace")).toBe(2);
  expect(await fresh.exportAll()).toEqual(ex);
});

test("merge keeps existing words, replace drops them", async () => {
  await s.set("zh", { 旧: "known" });
  const other = { format: "wordfinch-statuses", version: 1, statuses: [{ lang: "zh", key: "新", status: "learning", updated: 1 }] };
  await s.importAll(other, "merge");
  expect((await s.get("zh", ["旧", "新"]))).toEqual(new Map([["旧", "known"], ["新", "learning"]]));
  await s.importAll(other, "replace");
  expect((await s.get("zh", ["旧"])).get("旧")).toBe("unknown");
});

test("bad imports are rejected with a readable message and change nothing", async () => {
  await s.set("zh", { 学习: "known" });
  await expect(s.importAll({ format: "nope" }, "replace")).rejects.toThrow(/not a wordfinch status export/);
  await expect(s.importAll({ format: "wordfinch-statuses", version: 1, statuses: [{ lang: "zh", key: "x", status: "great" }] }, "replace"))
    .rejects.toThrow(/status/);
  expect((await s.get("zh", ["学习"])).get("学习")).toBe("known");
});

test("effective status: manual tracked/ignored, then Anki, then manual, then unknown", async () => {
  await s.set("zh", { a: "tracked", b: "known", c: "learning", e: "ignored" });
  await s.setAnki("zh", { a: "known", b: "learning", d: "known", e: "learning" });
  expect(await s.get("zh", ["a", "b", "c", "d", "e", "f"])).toEqual(new Map([
    ["a", "tracked"], ["b", "learning"], ["c", "learning"], ["d", "known"], ["e", "ignored"], ["f", "unknown"],
  ]));
});

test("setAnki replaces that language's Anki layer and reports effective changes only", async () => {
  await s.set("zh", { t: "tracked" });
  expect(await s.setAnki("zh", { x: "known", t: "known" })).toEqual({ x: "known" });
  expect(await s.setAnki("zh", { y: "learning" })).toEqual({ x: "unknown", y: "learning" });
  await s.setAnki("en", { z: "known" });
  expect((await s.get("zh", ["y"])).get("y")).toBe("learning");
});

test("set returns the effective previous status", async () => {
  await s.setAnki("zh", { a: "known" });
  expect(await s.set("zh", { a: "tracked" })).toEqual({ a: "known" });
});

test("export and manual records cover manual statuses only", async () => {
  await s.set("zh", { m: "known" });
  await s.setAnki("zh", { a: "known" });
  expect((await s.exportAll()).statuses.map((r) => r.key)).toEqual(["m"]);
  const recs = await s.manualRecords();
  expect(Object.keys(recs)).toEqual(["zh\u0001m"]);
  expect(recs["zh\u0001m"][0]).toBe("known");
});

test("applyManual takes newer records from Anki, including removals", async () => {
  await s.set("zh", { a: "known", b: "tracked" });
  const old = (await s.manualRecords())["zh\u0001a"][1];
  const changes = await s.applyManual({ "zh\u0001a": ["unknown", old + 10], "zh\u0001b": ["ignored", 1], "zh\u0001c": ["tracked", old + 10] });
  expect(changes).toEqual({ zh: { a: "unknown", c: "tracked" } });
  expect(await s.get("zh", ["a", "b", "c"])).toEqual(new Map([["a", "unknown"], ["b", "tracked"], ["c", "tracked"]]));
});

test("queued cards: add, list, remove", async () => {
  const id = await s.queueCard({ uid: "u1", lang: "zh", fields: { Word: "学习" } });
  expect((await s.queuedCards()).map((c) => c.fields.Word)).toEqual(["学习"]);
  await s.removeCard(id);
  expect(await s.queuedCards()).toEqual([]);
});

test("words with a manual status", async () => {
  await s.set("zh", { a: "tracked", b: "tracked", c: "known" });
  await s.set("zh", { b: "unknown" });
  expect(await s.keysWith("zh", "tracked")).toEqual(["a"]);
});
