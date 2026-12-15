"""Adding cards: the "wordfinch" note type, created on first use."""

import base64
import html
import re

from anki.collection import Collection

NOTE_TYPE = "wordfinch"
FIELDS = ["Word", "Reading", "Meaning", "Sentence", "SentenceTranslation", "Screenshot", "Audio", "Source"]
TEXT_FIELDS = ["Word", "Reading", "Meaning", "Sentence", "SentenceTranslation", "Source"]

FRONT = """{{#Sentence}}<div class="sentence">{{Sentence}}</div>{{/Sentence}}{{^Sentence}}<div class="word">{{Word}}</div>{{/Sentence}}
{{#Screenshot}}<div class="shot">{{Screenshot}}</div>{{/Screenshot}}"""
BACK = """{{FrontSide}}
<hr id="answer">
<div class="word">{{Word}}</div>
<div class="reading">{{Reading}}</div>
<div class="meaning">{{Meaning}}</div>
{{#SentenceTranslation}}<div class="translation">{{SentenceTranslation}}</div>{{/SentenceTranslation}}
{{Audio}}
{{#Source}}<div class="source">{{Source}}</div>{{/Source}}"""
CSS = """.card { font-family: sans-serif; font-size: 22px; text-align: center; }
.sentence { font-size: 28px; } .sentence b { color: #f38ba8; }
.word { font-size: 40px; } .reading { font-size: 20px; opacity: .8; }
.shot img { max-width: 100%; max-height: 40vh; } .source { font-size: 12px; opacity: .6; word-break: break-all; }"""


def note_type(col: Collection) -> dict:
    mm = col.models
    m = mm.by_name(NOTE_TYPE)
    if m is not None:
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
        if f == "Sentence" and value:
            value = value.replace(html.escape(word, quote=False), f"<b>{html.escape(word, quote=False)}</b>", 1)
        note[f] = value
    for item in media or []:
        field = item.get("field")
        if field not in ("Screenshot", "Audio"):
            raise ValueError(f"media field must be Screenshot or Audio, not {field!r}")
        stored = col.media.write_data(_media_name(item.get("name") or "wordfinch"), base64.b64decode(item["data"]))
        note[field] = f'<img src="{html.escape(stored)}">' if field == "Screenshot" else f"[sound:{stored}]"
    col.add_note(note, col.decks.id(deck or "wordfinch"))
    if card_id:
        added[card_id] = note.id
        col.set_config(ADDED_KEY, added)
    return {"noteId": note.id, "duplicate": duplicate}
