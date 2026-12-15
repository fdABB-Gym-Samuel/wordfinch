"""Word statuses implied by the collection, and the manual statuses kept in its config."""

import html
import re

from anki.collection import Collection

STATUSES = ("unknown", "learning", "known", "tracked", "ignored")
GUESSED_FIELDS = ("Word", "Hanzi", "Simplified")
CONFIG_KEY = "wordfinch.statuses"


def clean(text: str) -> str:
    """Field text as a plain word: no HTML, no [sound:…], whitespace trimmed."""
    text = re.sub(r"\[sound:[^\]]*\]", "", text)
    text = re.sub(r"<[^>]*>", "", text)
    text = html.unescape(text).replace("\xa0", " ")
    return re.sub(r"\s+", " ", text).strip()


def _mappings(col: Collection, configured: list[dict]) -> list[tuple[int, int, str]]:
    """(note type id, field index, lang) for every mapped note type."""
    by_name = {m["noteType"]: m for m in configured}
    out = []
    for nt in col.models.all_names_and_ids():
        model = col.models.get(nt.id)
        names = [f["name"] for f in model["flds"]]
        m = by_name.get(nt.name)
        if m and m.get("field") in names:
            out.append((nt.id, names.index(m["field"]), m.get("lang") or ""))
            continue
        for guess in GUESSED_FIELDS:
            if guess in names:
                out.append((nt.id, names.index(guess), ""))   # "": whichever installed language has the word
                break
    return out


def word_statuses(col: Collection, configured: list[dict], known_interval: int) -> dict[str, dict[str, str]]:
    """{lang: {word: "known"|"learning"}}: known if any card's interval reached known_interval
    days; learning if any card has been studied and isn't suspended; new or only-suspended
    cards give no status."""
    out: dict[str, dict[str, str]] = {}
    for mid, idx, lang in _mappings(col, configured):
        best: dict[str, str] = {}
        rows = col.db.all("select n.flds, c.type, c.queue, c.ivl from cards c join notes n on c.nid = n.id where n.mid = ?", mid)
        for flds, ctype, queue, ivl in rows:
            fields = flds.split("\x1f")
            word = clean(fields[idx]) if idx < len(fields) else ""
            if not word:
                continue
            if ctype == 2 and ivl >= known_interval:
                best[word] = "known"
            elif ctype != 0 and queue != -1 and best.get(word) != "known":
                best[word] = "learning"
        if best:
            out.setdefault(lang, {}).update(best)
    return out


def get_manual(col: Collection) -> dict:
    return dict(col.get_config(CONFIG_KEY, {}) or {})


def put_manual(col: Collection, records: dict) -> int:
    """Merge {"lang\\x01word": [status, updatedMs]}, newest per word wins. Returns how many changed."""
    for k, v in records.items():
        ok = (isinstance(k, str) and "\x01" in k and isinstance(v, list) and len(v) == 2
              and v[0] in STATUSES and isinstance(v[1], (int, float)))
        if not ok:
            raise ValueError(f"bad manual status record {k!r}: {v!r}")
    merged = get_manual(col)
    changed = 0
    for k, (status, updated) in records.items():
        if k not in merged or merged[k][1] < updated:
            merged[k] = [status, updated]
            changed += 1
    if changed:
        col.set_config(CONFIG_KEY, merged)
    return changed
