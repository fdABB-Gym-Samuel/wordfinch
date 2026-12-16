import { expect, test } from "vitest";
import { explainCompatible, listModels, PROVIDERS, providerBase } from "../../src/core/ai-providers";

type Call = { url: string; init: RequestInit };
const fakeFetch = (answer: (call: Call) => Response) => {
  const calls: Call[] = [];
  const f = (async (url: string | URL | Request, init: RequestInit = {}) => {
    const call = { url: String(url), init };
    calls.push(call);
    return answer(call);
  }) as typeof fetch;
  return { f, calls };
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const input = { lang: "zh", word: "天气", sentence: "今天天气很好。", reading: "tiānqì", meanings: ["weather"] };

test("providers: OpenAI-compatible addresses, which need a key, which run on this computer", () => {
  const byId = Object.fromEntries(PROVIDERS.map((p) => [p.id, p]));
  expect(byId.openai.base).toBe("https://api.openai.com/v1");
  expect(byId.gemini.base).toBe("https://generativelanguage.googleapis.com/v1beta/openai");
  expect(byId.ollama).toMatchObject({ base: "http://localhost:11434/v1", key: false, local: true });
  expect(byId.claude.kind).toBe("claude");
  expect(providerBase("custom", "http://192.168.1.5:8080/v1/")).toBe("http://192.168.1.5:8080/v1");   // no trailing slash
  expect(providerBase("openai", "ignored")).toBe("https://api.openai.com/v1");
});

test("explain: one chat completion with the word, its sentence and the dictionary's entry; the key as a bearer token", async () => {
  const { f, calls } = fakeFetch(() => json(200, { choices: [{ message: { role: "assistant", content: "  天气 means the weather here.  " } }] }));
  const text = await explainCompatible(input, { base: "https://api.example.com/v1", apiKey: "sk-1", model: "m-1", fetch: f, name: "Example" });
  expect(text).toBe("天气 means the weather here.");
  expect(calls[0].url).toBe("https://api.example.com/v1/chat/completions");
  expect((calls[0].init.headers as Record<string, string>).authorization).toBe("Bearer sk-1");
  const body = JSON.parse(String(calls[0].init.body));
  expect(body.model).toBe("m-1");
  expect(body.messages[0]).toMatchObject({ role: "system" });
  expect(body.messages[0].content).toMatch(/learning Chinese/);
  expect(body.messages[1].content).toMatch(/Word: 天气\nSentence: 今天天气很好。\nReading: tiānqì\nDictionary meanings: weather/);
});

test("explain: no key header for a local server; plain-words errors", async () => {
  const { f, calls } = fakeFetch(() => json(200, { choices: [{ message: { content: "ok" } }] }));
  await explainCompatible(input, { base: "http://localhost:11434/v1", apiKey: "", model: "qwen", fetch: f, name: "Ollama", local: true });
  expect((calls[0].init.headers as Record<string, string>).authorization).toBeUndefined();

  const fail = (status: number, body: unknown = { error: { message: "nope" } }) =>
    explainCompatible(input, { base: "https://x/v1", apiKey: "k", model: "m", fetch: fakeFetch(() => json(status, body)).f, name: "Example" });
  await expect(fail(401)).rejects.toThrow(/Example refused your API key/);
  await expect(fail(404)).rejects.toThrow(/model "m"/);
  await expect(fail(429)).rejects.toThrow(/rate limit/);
  await expect(fail(500)).rejects.toThrow(/Example couldn't answer/);
  await expect(fail(200, { choices: [] })).rejects.toThrow(/no answer/);
  await expect(explainCompatible(input, { base: "https://x/v1", apiKey: "", model: "m", fetch: fakeFetch(() => json(200, {})).f, name: "Example" }))
    .rejects.toThrow(/no API key/);
  await expect(explainCompatible(input, { base: "https://x/v1", apiKey: "k", model: "", fetch: fakeFetch(() => json(200, {})).f, name: "Example" }))
    .rejects.toThrow(/Choose a model/);
  // a local server that isn't running, or refuses the extension
  const down = (async () => { throw new TypeError("NetworkError"); }) as typeof fetch;
  await expect(explainCompatible(input, { base: "http://localhost:11434/v1", apiKey: "", model: "m", fetch: down, name: "Ollama", local: true }))
    .rejects.toThrow(/Is Ollama running/);
});

test("models: the provider's list, sorted", async () => {
  const { f, calls } = fakeFetch(() => json(200, { data: [{ id: "b-model" }, { id: "a-model" }] }));
  expect(await listModels({ base: "https://x/v1", apiKey: "k", fetch: f })).toEqual(["a-model", "b-model"]);
  expect(calls[0].url).toBe("https://x/v1/models");
  await expect(listModels({ base: "https://x/v1", apiKey: "k", fetch: fakeFetch(() => json(401, {})).f })).rejects.toThrow(/401/);
});
