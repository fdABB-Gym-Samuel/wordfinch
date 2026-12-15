// Wordfinch's note type, the same as wordfinch-helper's (helper/wordfinch_helper/notes.py; a test
// keeps them equal), and turning a saved card's text into its fields.

export const NOTE_TYPE = "wordfinch";
export const FIELDS = ["Word", "Reading", "Meaning", "Sentence", "SentenceTranslation", "Screenshot", "Audio", "Source"];
const TEXT_FIELDS = ["Word", "Reading", "Meaning", "Sentence", "SentenceTranslation", "Source"];

export const FRONT = `{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}{{^Sentence}}<div class="word">{{Word}}</div>{{/Sentence}}
{{#Screenshot}}<div class="shot">{{Screenshot}}</div>{{/Screenshot}}`;
export const BACK = `{{FrontSide}}
<hr id="answer">
<div class="word">{{Word}}</div>
<div class="reading">{{Reading}}</div>
<div class="meaning">{{Meaning}}</div>
{{#SentenceTranslation}}<div class="translation">{{SentenceTranslation}}</div>{{/SentenceTranslation}}
{{Audio}}
{{#Source}}<div class="source">{{Source}}</div>{{/Source}}`;
export const CSS = `.card { font-family: sans-serif; font-size: 22px; text-align: center; }
.sentence { font-size: 28px; } .sentence b { color: #f38ba8; }
.word { font-size: 40px; } .reading { font-size: 20px; opacity: .8; }
.shot img { max-width: 100%; max-height: 40vh; } .source { font-size: 12px; opacity: .6; word-break: break-all; }`;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The text fields as the helper writes them: HTML-escaped, the word bold in the sentence. */
export function textFields(fields: Record<string, string>): Record<string, string> {
  const word = (fields.Word ?? "").trim();
  if (!word) throw new Error("Word is required");
  const out: Record<string, string> = {};
  for (const f of TEXT_FIELDS) {
    let value = escapeHtml(String(fields[f] ?? "").trim());
    if (f === "Word") value = escapeHtml(word);
    if (f === "Sentence" && value) value = value.replace(escapeHtml(word), `<b>${escapeHtml(word)}</b>`);
    out[f] = value;
  }
  return out;
}

/** A media file name that's safe in Anki's media folder (as the helper's _media_name). */
export function mediaName(name: string): string {
  const base = (name.replace(/\\/g, "/").split("/").pop() ?? "").replace(/[^\p{L}\p{N}_.-]/gu, "_").replace(/^\.+/, "");
  return base || "wordfinch-media";
}

/** Field text as a plain word: no HTML, no [sound:…], entities decoded, whitespace trimmed. */
export function cleanField(text: string): string {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return text
    .replace(/\[sound:[^\]]*\]/g, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
      e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : named[e.toLowerCase()] ?? m)
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
