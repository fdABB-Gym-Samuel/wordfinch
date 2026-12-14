import { expect, test } from "vitest";
import { intlSegment } from "../../src/core/segment-intl";

test("default segmenter uses Intl.Segmenter word boundaries", () => {
  expect(intlSegment("en", "Hello, world")).toEqual([
    { start: 0, end: 5, key: "hello" },
    { start: 5, end: 7, key: null },
    { start: 7, end: 12, key: "world" },
  ]);
});
