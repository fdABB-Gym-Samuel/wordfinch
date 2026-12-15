// AI explanations: "what does this word mean here?", answered by Claude with the user's own API key.
// Runs in the background only; the key never reaches a page. Sent: the word, its sentence, the
// dictionary's reading and meanings, and the language. Nothing else from the page.
import Anthropic from "@anthropic-ai/sdk";

export interface ExplainInput {
  /** The pack's language (BCP 47, e.g. "zh"). */
  lang: string;
  word: string;
  sentence: string;
  reading?: string;
  meanings?: string[];
}

export interface ExplainOptions {
  apiKey: string;
  model: string;
  /** Tests point this at a stand-in server. */
  baseURL?: string;
  fetch?: typeof globalThis.fetch;
  maxRetries?: number;
}

/** Models with a server-side fallback when they decline (Haiku has none). */
const WITH_FALLBACK = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2"]);

const languageName = (bcp47: string) => new Intl.DisplayNames(["en"], { type: "language" }).of(bcp47) ?? bcp47;

export async function explain(input: ExplainInput, opts: ExplainOptions): Promise<string> {
  if (!opts.apiKey) throw new Error("There's no API key yet: add yours in Wordfinch's settings.");
  const client = new Anthropic({
    apiKey: opts.apiKey,
    baseURL: opts.baseURL,
    fetch: opts.fetch,
    maxRetries: opts.maxRetries ?? 1,
    timeout: 60_000,
    // the user's own key, kept in this browser's extension storage and used only from the background
    dangerouslyAllowBrowser: true,
  });
  const language = languageName(input.lang);
  const dictionary = [input.reading && `Reading: ${input.reading}`, input.meanings?.length && `Dictionary meanings: ${input.meanings.join("; ")}`]
    .filter(Boolean).join("\n");
  const fallback = WITH_FALLBACK.has(opts.model);
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await client.beta.messages.create({
      model: opts.model,
      max_tokens: 4000,
      output_config: { effort: "low" },
      ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      system: `You help someone learning ${language} read real text. They clicked a word and want to know what it means `
        + "in this sentence. Answer in English, in plain text (no Markdown, no heading), in at most 80 words: the meaning "
        + "here, and when it helps, how it is used or what it does in the sentence (a measure word, a set phrase, a "
        + "particle). Don't translate the whole sentence unless the word only makes sense that way.",
      messages: [{
        role: "user",
        content: `Word: ${input.word}\nSentence: ${input.sentence}${dictionary ? `\n${dictionary}` : ""}`,
      }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
      throw new Error("Claude refused your API key: check it in Wordfinch's settings.");
    }
    if (e instanceof Anthropic.RateLimitError) throw new Error("Too many requests for your API key just now (rate limit): try again in a moment.");
    if (e instanceof Anthropic.NotFoundError || e instanceof Anthropic.BadRequestError) {
      throw new Error(`Claude couldn't take the request (${e.message}).`);
    }
    if (e instanceof Anthropic.APIConnectionError) throw new Error("Couldn't reach Claude: are you online?");
    if (e instanceof Anthropic.APIError) throw new Error("Claude is busy right now: try again in a moment.");
    throw e;
  }
  if (response.stop_reason === "refusal") throw new Error("Claude declined to explain this one.");
  const text = response.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("").trim();
  if (!text) throw new Error("Claude gave no answer: try again.");
  return text;
}
