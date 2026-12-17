"""Adding cards: the "wordfinch" note type, created on first use."""

import base64
import html
import re

from anki.collection import Collection

NOTE_TYPE = "wordfinch"
FIELDS = ["Word", "Reading", "Meaning", "Sentence", "SentenceTranslation", "Screenshot", "Audio", "Source", "SentenceReading"]
TEXT_FIELDS = ["Word", "Reading", "Meaning", "Sentence", "SentenceTranslation", "Source", "SentenceReading"]

# The word on the front; on the back its reading (with the word spoken), meaning, the line's audio and
# screenshot, the sentence with its translation, and where it's from. (src/core/anki-note.ts has the same.)
FRONT = """<div class="word">{{Word}}</div>"""
BACK = """{{FrontSide}}
<hr id="answer">
{{#Reading}}<div class="reading">{{Reading}}</div>{{/Reading}}
<div class="meaning">{{Meaning}}</div>
{{Audio}}
{{#Screenshot}}<div class="shot">{{Screenshot}}</div>{{/Screenshot}}
{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}
{{#SentenceReading}}<div class="sentence-reading">{{SentenceReading}}</div>{{/SentenceReading}}
{{#SentenceTranslation}}<div class="translation">{{SentenceTranslation}}</div>{{/SentenceTranslation}}
{{#Source}}<div class="source">{{Source}}</div>{{/Source}}"""
CSS = """.card { font-family: sans-serif; font-size: 22px; line-height: 1.5; text-align: center; }
.word { font-size: 48px; margin: 12px 0 4px; } .reading { font-size: 22px; opacity: .8; }
.meaning { margin: 6px 0 14px; } .shot img, .shot video { max-width: 100%; max-height: 40vh; border-radius: 6px; }
.sentence { font-size: 26px; margin-top: 14px; } .sentence b { color: #E66B9D; }
.translation { font-size: 18px; opacity: .75; } .source { font-size: 12px; opacity: .5; word-break: break-all; margin-top: 10px; }
.tts { font-size: 0; } .tts * { font-size: 16px; }
.sentence-reading { font-size: 17px; opacity: .8; }"""
# Earlier layouts: a note type still exactly like one of these gets the current one (one changed by hand stays).
OLD_LAYOUTS = [{
    "front": """{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}{{^Sentence}}<div class="word">{{Word}}</div>{{/Sentence}}
{{#Screenshot}}<div class="shot">{{Screenshot}}</div>{{/Screenshot}}""",
    "back": """{{FrontSide}}
<hr id="answer">
<div class="word">{{Word}}</div>
<div class="reading">{{Reading}}</div>
<div class="meaning">{{Meaning}}</div>
{{#SentenceTranslation}}<div class="translation">{{SentenceTranslation}}</div>{{/SentenceTranslation}}
{{Audio}}
{{#Source}}<div class="source">{{Source}}</div>{{/Source}}""",
    "css": """.card { font-family: sans-serif; font-size: 22px; text-align: center; }
.sentence { font-size: 28px; } .sentence b { color: #f38ba8; }
.word { font-size: 40px; } .reading { font-size: 20px; opacity: .8; }
.shot img { max-width: 100%; max-height: 40vh; } .source { font-size: 12px; opacity: .6; word-break: break-all; }""",
}, {
    # the word on the front (December 2026), before the speech tag was hidden outside Anki
    "front": FRONT,
    "back": """{{FrontSide}}
<hr id="answer">
{{#Reading}}<div class="reading">{{Reading}}</div>{{/Reading}}
<div class="meaning">{{Meaning}}</div>
{{Audio}}
{{#Screenshot}}<div class="shot">{{Screenshot}}</div>{{/Screenshot}}
{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}
{{#SentenceTranslation}}<div class="translation">{{SentenceTranslation}}</div>{{/SentenceTranslation}}
{{#Source}}<div class="source">{{Source}}</div>{{/Source}}""",
    "css": """.card { font-family: sans-serif; font-size: 22px; line-height: 1.5; text-align: center; }
.word { font-size: 48px; margin: 12px 0 4px; } .reading { font-size: 22px; opacity: .8; }
.meaning { margin: 6px 0 14px; } .shot img, .shot video { max-width: 100%; max-height: 40vh; border-radius: 6px; }
.sentence { font-size: 26px; margin-top: 14px; } .sentence b { color: #E66B9D; }
.translation { font-size: 18px; opacity: .75; } .source { font-size: 12px; opacity: .5; word-break: break-all; margin-top: 10px; }""",
}, {
    # with the speech tag hidden outside Anki (December 2026), before the sentence's reading
    "front": FRONT,
    "back": """{{FrontSide}}
<hr id="answer">
{{#Reading}}<div class="reading">{{Reading}}</div>{{/Reading}}
<div class="meaning">{{Meaning}}</div>
{{Audio}}
{{#Screenshot}}<div class="shot">{{Screenshot}}</div>{{/Screenshot}}
{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}
{{#SentenceTranslation}}<div class="translation">{{SentenceTranslation}}</div>{{/SentenceTranslation}}
{{#Source}}<div class="source">{{Source}}</div>{{/Source}}""",
    "css": """.card { font-family: sans-serif; font-size: 22px; line-height: 1.5; text-align: center; }
.word { font-size: 48px; margin: 12px 0 4px; } .reading { font-size: 22px; opacity: .8; }
.meaning { margin: 6px 0 14px; } .shot img, .shot video { max-width: 100%; max-height: 40vh; border-radius: 6px; }
.sentence { font-size: 26px; margin-top: 14px; } .sentence b { color: #E66B9D; }
.translation { font-size: 18px; opacity: .75; } .source { font-size: 12px; opacity: .5; word-break: break-all; margin-top: 10px; }
.tts { font-size: 0; } .tts * { font-size: 16px; }""",
}]


def note_type(col: Collection) -> dict:
    mm = col.models
    m = mm.by_name(NOTE_TYPE)
    if m is not None:
        _add_missing_fields(mm, m)
        _update_layout(mm, m)
        return m
    m = mm.new(NOTE_TYPE)
    for f in FIELDS:
        mm.add_field(m, mm.new_field(f))
    t = mm.new_template("Recognition")
    t["qfmt"], t["afmt"] = FRONT, BACK
    mm.add_template(m, t)
    m["css"] = CSS
    mm.add(m)
    return mm.by_name(NOTE_TYPE)


def _add_missing_fields(mm, m: dict) -> None:
    """Fields added in later versions (the sentence's reading). Changes the note type's fields: Anki's next
    sync is a full one, which Wordfinch asks about."""
    have = {f["name"] for f in m["flds"]}
    missing = [f for f in FIELDS if f not in have]
    for f in missing:
        mm.add_field(m, mm.new_field(f))
    if missing:
        mm.save(m)
        mm.col.set_config("wordfinch.fieldsAdded", True)   # sync.py: Wordfinch's own change, uploaded right away


def _update_layout(mm, m: dict) -> None:
    """A note type still exactly like an earlier Wordfinch layout gets the current one (template text only: no
    full sync needed). Changed by hand: left alone."""
    changed = False
    for old in OLD_LAYOUTS:
        for t in m["tmpls"]:
            if t["qfmt"] == old["front"] and t["afmt"] == old["back"] and (t["qfmt"], t["afmt"]) != (FRONT, BACK):
                t["qfmt"], t["afmt"] = FRONT, BACK
                changed = True
        if m.get("css") == old["css"] and old["css"] != CSS:
            m["css"] = CSS
            changed = True
    if changed:
        mm.save(m)


TTS_TAG = re.compile(r"\[anki:tts[^\]]*\].*?\[/anki:tts\]")


def _wrap_tts(value: str) -> str:
    """Anki's speech tag in a span hidden by the card's CSS (font-size 0): Anki shows its play button (an image),
    other viewers that don't know the tag show nothing rather than the tag's text."""
    return TTS_TAG.sub(lambda m: f'<span class="tts">{m.group(0)}</span>', value)


def media_html(shot: str | None, clip: str | None) -> str:
    """The Screenshot field: the line's clip (the screenshot as its still image, shown where the clip can't play),
    or the screenshot alone."""
    if clip:
        poster = f' poster="{html.escape(shot)}"' if shot else ""
        return f'<video src="{html.escape(clip)}"{poster} controls playsinline preload="metadata"></video>'
    return f'<img src="{html.escape(shot)}">' if shot else ""


def _media_name(name: str) -> str:
    base = re.sub(r"[^\w.\-]", "_", name.replace("\\", "/").split("/")[-1]).lstrip(".")
    return base or "wordfinch-media"


ADDED_KEY = "wordfinch.addedCards"


def add_note(col: Collection, fields: dict, deck: str = "wordfinch", media: list | None = None,
             card_id: str | None = None) -> dict:
    """Add a note. With card_id, adding the same card again returns the first note instead."""
    word = (fields.get("Word") or "").strip()
    if not word:
        raise ValueError("Word is required")
    added = dict(col.get_config(ADDED_KEY, {}) or {})
    if card_id and card_id in added:
        try:
            col.get_note(added[card_id])
            return {"noteId": added[card_id], "duplicate": False}
        except Exception:  # noqa: BLE001 - deleted since (or gone with a download): add it again
            pass
    m = note_type(col)
    duplicate = bool(col.db.scalar("select count() from notes where mid = ? and sfld = ?", m["id"], word))
    note = col.new_note(m)
    for f in TEXT_FIELDS:
        value = html.escape(str(fields.get(f) or "").strip(), quote=False)
        if f == "Word":
            value = html.escape(word, quote=False)
        if f == "Reading":
            value = _wrap_tts(value)
        if f == "Sentence" and value:
            value = value.replace(html.escape(word, quote=False), f"<b>{html.escape(word, quote=False)}</b>", 1)
        note[f] = value
    stored: dict[str, str] = {}
    for item in media or []:
        field = item.get("field")
        if field not in ("Screenshot", "Audio", "Video"):
            raise ValueError(f"media field must be Screenshot, Audio or Video, not {field!r}")
        stored[field] = col.media.write_data(_media_name(item.get("name") or "wordfinch"), base64.b64decode(item["data"]))
    note["Screenshot"] = media_html(stored.get("Screenshot"), stored.get("Video")) or note["Screenshot"]
    if "Audio" in stored:
        note["Audio"] = f"[sound:{stored['Audio']}]"
    col.add_note(note, col.decks.id(deck or "wordfinch"))
    if card_id:
        added[card_id] = note.id
        col.set_config(ADDED_KEY, added)
    return {"noteId": note.id, "duplicate": duplicate}
