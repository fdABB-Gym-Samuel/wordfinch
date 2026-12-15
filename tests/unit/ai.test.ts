import { expect, test } from "vitest";
import { explain } from "../../src/core/ai";

/** A stand-in for the Messages API: records the request, answers with status and body. */
function fakeApi(status: number, body: unknown) {
  const seen: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as typeof globalThis.fetch;
  return { fetch, seen };
}
const message = (text: string, stop = "end_turn") => ({
  id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", stop_reason: stop, stop_sequence: null,
  content: text ? [{ type: "thinking", thinking: "", signature: "x" }, { type: "text", text }] : [], usage: { input_tokens: 10, output_tokens: 5 },
});
const input = { lang: "zh", word: "打", sentence: "我们打车回家吧。", reading: "dǎ", meanings: ["to hit", "to take (a taxi)"] };

test("asks Claude about the word in its sentence, with the user's key, and returns the answer", async () => {
  const api = fakeApi(200, message("Here 打 means to take: 打车 is to take a taxi."));
  const text = await explain(input, { apiKey: "sk-test", model: "claude-opus-5-5", fetch: api.fetch, maxRetries: 0 });
  expect(text).toBe("Here 打 means to take: 打车 is to take a taxi.");
  const req = api.seen[0];
  expect(req.url).toMatch(/\/v1\/messages(\?|$)/);
  expect(req.headers.get("x-api-key") ?? req.headers.get("authorization")).toMatch(/^(Bearer )?sk-test$/);
  expect(req.body.model).toBe("claude-opus-5-5");
  expect(req.body.output_config).toEqual({ effort: "low" });
  expect(req.body.fallbacks).toBe("default");                       // a refusal is retried on another model
  expect(req.headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
  const user = JSON.stringify(req.body.messages);
  expect(user).toContain("我们打车回家吧。");
  expect(user).toContain("打");
  expect(String(req.body.system)).toMatch(/Chinese/);
});

test("Haiku has no server-side fallback: none asked for", async () => {
  const api = fakeApi(200, message("ok"));
  await explain(input, { apiKey: "k", model: "claude-haiku-5-5", fetch: api.fetch, maxRetries: 0 });
  expect(api.seen[0].body.fallbacks).toBeUndefined();
  expect(api.seen[0].headers.get("anthropic-beta") ?? "").not.toContain("server-side-fallback");
});

test("problems come back as sentences a person can act on", async () => {
  const err = (status: number, type: string) => fakeApi(status, { type: "error", error: { type, message: "x" } }).fetch;
  const opts = { apiKey: "k", model: "claude-opus-5-5", maxRetries: 0 };
  await expect(explain(input, { ...opts, fetch: err(401, "authentication_error") })).rejects.toThrow(/API key/i);
  await expect(explain(input, { ...opts, fetch: err(429, "rate_limit_error") })).rejects.toThrow(/too many|limit/i);
  await expect(explain(input, { ...opts, fetch: err(529, "overloaded_error") })).rejects.toThrow(/busy|try again/i);
  await expect(explain(input, { ...opts, fetch: fakeApi(200, message("", "refusal")).fetch })).rejects.toThrow(/declined/i);
  await expect(explain(input, { ...opts, apiKey: "" })).rejects.toThrow(/no API key/i);
  const offline = (async () => { throw new TypeError("network"); }) as typeof fetch;
  await expect(explain(input, { ...opts, fetch: offline })).rejects.toThrow(/reach/i);
});
