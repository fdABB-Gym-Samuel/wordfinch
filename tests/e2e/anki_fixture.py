"""Test helper for the end-to-end tests (run with the dev shell's Python).

  seed <data dir>                   collection with 学习 (reviewed, interval 30) and 中文 (interval 3)
  notes <data dir>                  print the glean notes as JSON lines
"""
import json
import sys

from anki.collection import Collection


def seed(path):
    col = Collection(f"{path}/collection.anki2")
    mm = col.models
    m = mm.new("Vocab")
    for f in ("Word", "Meaning"):
        mm.add_field(m, mm.new_field(f))
    t = mm.new_template("Card 1")
    t["qfmt"], t["afmt"] = "{{Word}}", "{{Meaning}}"
    mm.add_template(m, t)
    mm.add(m)
    m = mm.by_name("Vocab")
    for word, ivl in (("学习", 30), ("中文", 3)):
        n = col.new_note(m)
        n["Word"] = word
        col.add_note(n, col.decks.id("Vocab"))
        col.db.execute("update cards set type=2, queue=2, ivl=? where nid=?", ivl, n.id)
    col.close()


def notes(path):
    col = Collection(f"{path}/collection.anki2")
    m = col.models.by_name("glean")
    if m:
        for nid in col.models.nids(m["id"]):
            n = col.get_note(nid)
            print(json.dumps({k: n[k] for k in n.keys()}, ensure_ascii=False))
    col.close()


if __name__ == "__main__":
    {"seed": seed, "notes": notes}[sys.argv[1]](sys.argv[2])
