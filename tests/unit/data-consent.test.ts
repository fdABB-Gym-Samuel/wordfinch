import { expect, test } from "vitest";
import { dataConsent, FOR_AI, FOR_ANKIWEB } from "../../src/core/data-consent";

function fakePermissions(granted: string[] = [], answer = true) {
  const asked: string[][] = [];
  return {
    asked,
    perms: {
      async request(p: { data_collection: string[] }) { asked.push(p.data_collection); if (answer) granted.push(...p.data_collection); return answer; },
      async contains(p: { data_collection: string[] }) { return p.data_collection.every((k) => granted.includes(k)); },
    },
  };
}

test("Firefox: asks for exactly the kinds a feature sends, and remembers the answer", async () => {
  const f = fakePermissions();
  const c = dataConsent(f.perms, true);
  expect(await c.has(FOR_AI)).toBe(false);
  expect(await c.ask(FOR_AI)).toBe(true);
  expect(f.asked).toEqual([["websiteContent"]]);
  expect(await c.has(FOR_AI)).toBe(true);
  expect(await c.has(FOR_ANKIWEB)).toBe(false);   // AnkiWeb also needs login information
});

test("a refusal is a refusal", async () => {
  const c = dataConsent(fakePermissions([], false).perms, true);
  expect(await c.ask(FOR_ANKIWEB)).toBe(false);
  expect(await c.has(FOR_ANKIWEB)).toBe(false);
});

test("Chromium (no data collection permissions) and Firefox versions without them don't ask", async () => {
  const f = fakePermissions();
  expect(await dataConsent(f.perms, false).ask(FOR_AI)).toBe(true);
  expect(f.asked).toEqual([]);
  const old = { request: async () => { throw new TypeError("Type error for parameter permissions (Unexpected property \"data_collection\")"); },
                contains: async () => { throw new TypeError("Unexpected property \"data_collection\""); } };
  expect(await dataConsent(old, true).ask(FOR_AI)).toBe(true);
  expect(await dataConsent(old, true).has(FOR_AI)).toBe(true);
});
