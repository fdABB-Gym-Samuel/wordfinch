// Where AI explanations can come from: Claude (its own API, src/core/ai.ts), or any service that speaks the
// OpenAI-compatible chat completions API (the de facto standard: OpenAI, Gemini, Mistral, DeepSeek, OpenRouter,
// Groq, xAI, and servers on your own computer such as Ollama and LM Studio). Runs in the background only; keys
// never reach a page. Sent: the word, its sentence, the dictionary's reading and meanings, and the language.

export interface ExplainInput {
  /** The pack's language (BCP 47, e.g. "zh"). */
  lang: string;
  word: string;
  sentence: string;
  reading?: string;
  meanings?: string[];
}

export type ProviderId = "claude" | "openai" | "gemini" | "mistral" | "deepseek" | "openrouter" | "groq" | "xai"
  | "ollama" | "lmstudio" | "custom";

export interface Provider {
  id: ProviderId;
  name: string;
  /** claude: its own API; compatible: OpenAI-compatible chat completions at base. */
  kind: "claude" | "compatible";
  /** The API's address (custom: the user's). */
  base: string;
  /** Needs an API key. */
  key: boolean;
  /** Runs on this computer: nothing leaves it, and it costs nothing. */
  local?: boolean;
  /** Where to get a key, or the program. */
  home?: string;
}

export const PROVIDERS: Provider[] = [
  { id: "claude", name: "Claude (Anthropic)", kind: "claude", base: "https://api.anthropic.com", key: true, home: "https://console.anthropic.com/" },
  { id: "openai", name: "OpenAI", kind: "compatible", base: "https://api.openai.com/v1", key: true, home: "https://platform.openai.com/api-keys" },
  { id: "gemini", name: "Google Gemini", kind: "compatible", base: "https://generativelanguage.googleapis.com/v1beta/openai", key: true, home: "https://aistudio.google.com/apikey" },
  { id: "mistral", name: "Mistral", kind: "compatible", base: "https://api.mistral.ai/v1", key: true, home: "https://console.mistral.ai/api-keys" },
  { id: "deepseek", name: "DeepSeek", kind: "compatible", base: "https://api.deepseek.com/v1", key: true, home: "https://platform.deepseek.com/api_keys" },
  { id: "openrouter", name: "OpenRouter (many models, one key)", kind: "compatible", base: "https://openrouter.ai/api/v1", key: true, home: "https://openrouter.ai/keys" },
  { id: "groq", name: "Groq", kind: "compatible", base: "https://api.groq.com/openai/v1", key: true, home: "https://console.groq.com/keys" },
  { id: "xai", name: "xAI (Grok)", kind: "compatible", base: "https://api.x.ai/v1", key: true, home: "https://console.x.ai/" },
  { id: "ollama", name: "Ollama", kind: "compatible", base: "http://localhost:11434/v1", key: false, local: true, home: "https://ollama.com/" },
  { id: "lmstudio", name: "LM Studio", kind: "compatible", base: "http://localhost:1234/v1", key: false, local: true, home: "https://lmstudio.ai/" },
  { id: "custom", name: "Another OpenAI-compatible address", kind: "compatible", base: "", key: false },
];

export const provider = (id: string): Provider => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];

/** A provider's address: its own, or (custom) the one the user gave, without a trailing slash. */
export function providerBase(id: string, custom: string): string {
  const p = provider(id);
  return (p.id === "custom" ? custom : p.base).trim().replace(/\/+$/, "");
}

const languageName = (bcp47: string) => new Intl.DisplayNames(["en"], { type: "language" }).of(bcp47) ?? bcp47;

/** The question, the same for every provider. */
export function explainPrompt(input: ExplainInput): { system: string; user: string } {
  const language = languageName(input.lang);
  const dictionary = [input.reading && `Reading: ${input.reading}`, input.meanings?.length && `Dictionary meanings: ${input.meanings.join("; ")}`]
    .filter(Boolean).join("\n");
  return {
    system: `You help someone learning ${language} read real text. They clicked a word and want to know what it means `
      + "in this sentence. Answer in English, in plain text (no Markdown, no heading), in at most 80 words: the meaning "
      + "here, and when it helps, how it is used or what it does in the sentence (a measure word, a set phrase, a "
      + "particle). Don't translate the whole sentence unless the word only makes sense that way.",
    user: `Word: ${input.word}\nSentence: ${input.sentence}${dictionary ? `\n${dictionary}` : ""}`,
  };
}

export interface CompatibleOptions {
  base: string;
  apiKey: string;
  model: string;
  /** For messages ("Ollama refused your API key"). */
  name: string;
  local?: boolean;
  /** The provider needs a key (default); an address of your own may not. */
  needsKey?: boolean;
  fetch?: typeof globalThis.fetch;
}

const headers = (apiKey: string): Record<string, string> =>
  ({ "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) });

/** What a word means in its sentence, from an OpenAI-compatible chat completions API. */
export async function explainCompatible(input: ExplainInput, opts: CompatibleOptions): Promise<string> {
  if (!opts.local && opts.needsKey !== false && !opts.apiKey) {
    throw new Error(`There's no API key for ${opts.name} yet: add yours in Wordfinch's settings.`);
  }
  if (!opts.model) throw new Error(`Choose a model for ${opts.name} in Wordfinch's settings.`);
  if (!/^https?:\/\//.test(opts.base)) throw new Error("The AI address has to start with http:// or https://.");
  const fetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const { system, user } = explainPrompt(input);
  let res: Response;
  try {
    res = await fetch(`${opts.base}/chat/completions`, {
      method: "POST",
      headers: headers(opts.apiKey),
      body: JSON.stringify({ model: opts.model, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    throw new Error(opts.local
      ? `Couldn't reach ${opts.name} at ${opts.base}. Is ${opts.name} running? Ollama also has to allow browser extensions: `
        + "start it with OLLAMA_ORIGINS set to \"chrome-extension://*,moz-extension://*\"."
      : `Couldn't reach ${opts.name}: are you online?`);
  }
  if (res.status === 401 || res.status === 403) throw new Error(`${opts.name} refused your API key: check it in Wordfinch's settings.`);
  if (res.status === 404) throw new Error(`${opts.name} doesn't know the model "${opts.model}": choose another in Wordfinch's settings.`);
  if (res.status === 429) throw new Error("Too many requests for your API key just now (rate limit): try again in a moment.");
  if (!res.ok) {
    const detail = await res.json().then((b: { error?: { message?: string } }) => b?.error?.message).catch(() => "");
    throw new Error(`${opts.name} couldn't answer (${res.status}${detail ? `: ${detail}` : ""}).`);
  }
  const body = await res.json().catch(() => null) as { choices?: { message?: { content?: unknown } }[] } | null;
  const content = body?.choices?.[0]?.message?.content;
  const text = (typeof content === "string" ? content
    : Array.isArray(content) ? content.map((p: { text?: string }) => p?.text ?? "").join("") : "").trim();
  if (!text) throw new Error(`${opts.name} gave no answer: try again.`);
  return text;
}

/** The models a provider offers (GET /models), sorted; throws with the HTTP status when it won't say. */
export async function listModels(opts: { base: string; apiKey: string; fetch?: typeof globalThis.fetch }): Promise<string[]> {
  const fetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const res = await fetch(`${opts.base}/models`, { headers: headers(opts.apiKey), signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`the model list wasn't available (${res.status})`);
  const body = await res.json() as { data?: { id?: unknown }[] };
  return (body.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === "string").sort();
}
