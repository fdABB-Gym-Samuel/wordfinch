import { expect, test } from "vitest";
import { computeScore } from "../../src/core/score";

test("known and ignored count as understood; non-words don't count", () => {
  expect(computeScore([
    { key: "a", status: "known" }, { key: null, status: "unknown" }, { key: "b", status: "unknown" },
    { key: "b", status: "unknown" }, { key: "c", status: "ignored" },
  ])).toEqual({ total: 4, understood: 2, unknownUnique: 1, percent: 50 });
});

test("learning and tracked are not understood", () => {
  expect(computeScore([{ key: "a", status: "learning" }, { key: "b", status: "tracked" }]).percent).toBe(0);
});

test("no words: percent is null", () => {
  expect(computeScore([{ key: null, status: "unknown" }])).toEqual({ total: 0, understood: 0, unknownUnique: 0, percent: null });
});
