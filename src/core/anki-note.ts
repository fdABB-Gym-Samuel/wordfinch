// Wordfinch's note type, the same as wordfinch-helper's (helper/wordfinch_helper/notes.py; a test
// keeps them equal), and turning a saved card's text into its fields.

export const NOTE_TYPE = "wordfinch";
export const FIELDS = ["Word", "Reading", "Meaning", "Sentence", "SentenceTranslation", "Screenshot", "Audio", "Source", "SentenceReading"];
const TEXT_FIELDS = ["Word", "Reading", "Meaning", "Sentence", "SentenceTranslation", "Source", "SentenceReading"];

/** The word on the front; on the back its reading (with the word spoken, Anki's own text-to-speech), meaning,
 *  the line's audio and screenshot, the sentence with its translation, and where it's from. */
export const FRONT = `<div class="word">{{Word}}</div>`;
export const BACK = `{{FrontSide}}
<hr id="answer">
{{#Reading}}<div class="reading">{{Reading}}</div>{{/Reading}}
<div class="meaning">{{Meaning}}</div>
{{Audio}}
{{#Screenshot}}<div class="shot">{{Screenshot}}</div>{{/Screenshot}}
{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}
{{#SentenceReading}}<div class="sentence-reading">{{SentenceReading}}</div>{{/SentenceReading}}
{{#SentenceTranslation}}<div class="translation">{{SentenceTranslation}}</div>{{/SentenceTranslation}}
{{#Source}}<div class="source">{{Source}}</div>{{/Source}}`;
export const CSS = `.card { font-family: sans-serif; font-size: 22px; line-height: 1.5; text-align: center; }
.word { font-size: 48px; margin: 12px 0 4px; } .reading { font-size: 22px; opacity: .8; }
.meaning { margin: 6px 0 14px; } .shot img, .shot video { max-width: 100%; max-height: 40vh; border-radius: 6px; }
.sentence { font-size: 26px; margin-top: 14px; } .sentence b { color: #E66B9D; }
.translation { font-size: 18px; opacity: .75; } .source { font-size: 12px; opacity: .5; word-break: break-all; margin-top: 10px; }
.tts { font-size: 0; } .tts * { font-size: 16px; }
.sentence-reading { font-size: 17px; opacity: .8; }`;
/** Earlier layouts Wordfinch made: a note type still exactly like one of these gets the current one (one changed
 *  by hand is left alone). */
export const OLD_LAYOUTS = [{
  front: `{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}{{^Sentence}}<div class="word">{{Word}}</div>{{/Sentence}}
{{#Screenshot}}<div class="shot">{{Screenshot}}</div>{{/Screenshot}}`,
  back: `{{FrontSide}}
<hr id="answer">
<div class="word">{{Word}}</div>
<div class="reading">{{Reading}}</div>
<div class="meaning">{{Meaning}}</div>
{{#SentenceTranslation}}<div class="translation">{{SentenceTranslation}}</div>{{/SentenceTranslation}}
{{Audio}}
{{#Source}}<div class="source">{{Source}}</div>{{/Source}}`,
  css: `.card { font-family: sans-serif; font-size: 22px; text-align: center; }
.sentence { font-size: 28px; } .sentence b { color: #f38ba8; }
.word { font-size: 40px; } .reading { font-size: 20px; opacity: .8; }
.shot img { max-width: 100%; max-height: 40vh; } .source { font-size: 12px; opacity: .6; word-break: break-all; }`,
}, {
  // the word on the front (December 2026), before the speech tag was hidden outside Anki
  front: FRONT,
  back: `{{FrontSide}}
<hr id="answer">
{{#Reading}}<div class="reading">{{Reading}}</div>{{/Reading}}
<div class="meaning">{{Meaning}}</div>
{{Audio}}
{{#Screenshot}}<div class="shot">{{Screenshot}}</div>{{/Screenshot}}
{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}
{{#SentenceTranslation}}<div class="translation">{{SentenceTranslation}}</div>{{/SentenceTranslation}}
{{#Source}}<div class="source">{{Source}}</div>{{/Source}}`,
  css: `.card { font-family: sans-serif; font-size: 22px; line-height: 1.5; text-align: center; }
.word { font-size: 48px; margin: 12px 0 4px; } .reading { font-size: 22px; opacity: .8; }
.meaning { margin: 6px 0 14px; } .shot img, .shot video { max-width: 100%; max-height: 40vh; border-radius: 6px; }
.sentence { font-size: 26px; margin-top: 14px; } .sentence b { color: #E66B9D; }
.translation { font-size: 18px; opacity: .75; } .source { font-size: 12px; opacity: .5; word-break: break-all; margin-top: 10px; }`,
}, {
  // with the speech tag hidden outside Anki (December 2026), before the sentence's reading
  front: `<div class="word">{{Word}}</div>`,
  back: `{{FrontSide}}
<hr id="answer">
{{#Reading}}<div class="reading">{{Reading}}</div>{{/Reading}}
<div class="meaning">{{Meaning}}</div>
{{Audio}}
{{#Screenshot}}<div class="shot">{{Screenshot}}</div>{{/Screenshot}}
{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}
{{#SentenceTranslation}}<div class="translation">{{SentenceTranslation}}</div>{{/SentenceTranslation}}
{{#Source}}<div class="source">{{Source}}</div>{{/Source}}`,
  css: `.card { font-family: sans-serif; font-size: 22px; line-height: 1.5; text-align: center; }
.word { font-size: 48px; margin: 12px 0 4px; } .reading { font-size: 22px; opacity: .8; }
.meaning { margin: 6px 0 14px; } .shot img, .shot video { max-width: 100%; max-height: 40vh; border-radius: 6px; }
.sentence { font-size: 26px; margin-top: 14px; } .sentence b { color: #E66B9D; }
.translation { font-size: 18px; opacity: .75; } .source { font-size: 12px; opacity: .5; word-break: break-all; margin-top: 10px; }
.tts { font-size: 0; } .tts * { font-size: 16px; }`,
}];

/** Anki's language codes for its text-to-speech voices (by language pack). */
const TTS_LANG: Record<string, string> = {
  zh: "zh_CN", ja: "ja_JP", bg: "bg_BG", ca: "ca_ES", cs: "cs_CZ", da: "da_DK", de: "de_DE", el: "el_GR", et: "et_EE", fi: "fi_FI",
  fr: "fr_FR", it: "it_IT", nl: "nl_NL", no: "nb_NO", pl: "pl_PL", pt: "pt_PT", ru: "ru_RU", es: "es_ES", sv: "sv_SE", tr: "tr_TR",
};
/** The word spoken by Anki (desktop, AnkiDroid, AnkiMobile) with the system's voice for its language. */
export function ttsTag(lang: string, word: string): string {
  return `[anki:tts lang=${TTS_LANG[lang] ?? lang}]${word.replace(/[[\]]/g, "")}[/anki:tts]`;
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The text fields as the helper writes them: HTML-escaped, the word bold in the sentence. */
export function textFields(fields: Record<string, string>): Record<string, string> {
  const word = (fields.Word ?? "").trim();
  if (!word) throw new Error("Word is required");
  const out: Record<string, string> = {};
  for (const f of TEXT_FIELDS) {
    let value = escapeHtml(String(fields[f] ?? "").trim());
    if (f === "Word") value = escapeHtml(word);
    // Anki's speech tag, in a span the card's CSS hides (font-size 0): Anki shows its play button, viewers that
    // don't know the tag show nothing rather than its text
    if (f === "Reading") value = value.replace(/\[anki:tts[^\]]*\].*?\[\/anki:tts\]/g, (m) => `<span class="tts">${m}</span>`);
    if (f === "Sentence" && value) value = value.replace(escapeHtml(word), `<b>${escapeHtml(word)}</b>`);
    out[f] = value;
  }
  return out;
}

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** The Screenshot field (as the helper's media_html): the line's clip, with the screenshot as its still image
 *  (shown where the clip can't play), or the screenshot alone. */
export function mediaHtml(shot?: string, clip?: string): string {
  if (clip) return `<video src="${escapeAttr(clip)}"${shot ? ` poster="${escapeAttr(shot)}"` : ""} controls playsinline preload="metadata"></video>`;
  return shot ? `<img src="${escapeAttr(shot)}">` : "";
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
