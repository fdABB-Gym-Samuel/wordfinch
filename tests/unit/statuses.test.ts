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
  const other = { format: "glean-statuses", version: 1, statuses: [{ lang: "zh", key: "新", status: "learning", updated: 1 }] };
  await s.importAll(other, "merge");
  expect((await s.get("zh", ["旧", "新"]))).toEqual(new Map([["旧", "known"], ["新", "learning"]]));
  await s.importAll(other, "replace");
  expect((await s.get("zh", ["旧"])).get("旧")).toBe("unknown");
});

test("bad imports are rejected with a readable message and change nothing", async () => {
  await s.set("zh", { 学习: "known" });
  await expect(s.importAll({ format: "nope" }, "replace")).rejects.toThrow(/not a glean status export/);
  await expect(s.importAll({ format: "glean-statuses", version: 1, statuses: [{ lang: "zh", key: "x", status: "great" }] }, "replace"))
    .rejects.toThrow(/status/);
  expect((await s.get("zh", ["学习"])).get("学习")).toBe("known");
});
