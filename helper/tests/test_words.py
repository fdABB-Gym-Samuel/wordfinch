from conftest import add_vocab, call, set_card


def statuses(server, **cfg):
    if cfg:
        assert call(server, "configure", **cfg)["ok"]
    r = call(server, "wordStatuses")
    assert r["ok"], r
    return r["result"]


def test_rules(server):
    col = server.collection()
    c = add_vocab(col, ["新", "学", "会", "停", "多"])
    set_card(col, c["学"], ivl=3)                       # studied, young → learning
    set_card(col, c["会"], ivl=30)                      # mature → known
    set_card(col, c["停"], type=2, queue=-1, ivl=5)     # only suspended, not mature → nothing
    set_card(col, c["多"], type=1, queue=1, ivl=0)      # in learning steps → learning
    assert statuses(server) == {"zh": {"学": "learning", "会": "known", "多": "learning"}}


def test_known_interval_is_configurable(server):
    col = server.collection()
    c = add_vocab(col, ["会"])
    set_card(col, c["会"], ivl=10)
    assert statuses(server)["zh"]["会"] == "learning"
    assert statuses(server, knownInterval=7)["zh"]["会"] == "known"


def test_best_card_of_a_note_wins(server):
    col = server.collection()
    mm = col.models
    c = add_vocab(col, ["学"])
    note = col.get_card(c["学"]).note()
    note["Meaning"] = "to study"   # the second card needs it
    col.update_note(note)
    m = mm.by_name("Vocab")
    t = mm.new_template("Card 2")
    t["qfmt"] = "{{Meaning}}?"
    t["afmt"] = "{{Word}}"
    mm.add_template(m, t)
    mm.update_dict(m)
    note = col.get_card(c["学"]).note()
    ids = note.card_ids()
    assert len(ids) == 2
    set_card(col, ids[0], ivl=2)
    set_card(col, ids[1], ivl=40)
    assert statuses(server)["zh"]["学"] == "known"


def test_html_and_sounds_stripped(server):
    col = server.collection()
    c = add_vocab(col, ["<b>学习</b>&nbsp;[sound:xx.mp3] ", "   "])
    set_card(col, c["<b>学习</b>&nbsp;[sound:xx.mp3] "], ivl=3)
    assert statuses(server) == {"zh": {"学习": "learning"}}


def test_field_names_are_found_or_configured(server):
    col = server.collection()
    h = add_vocab(col, ["中文"], model="HSK", field="Hanzi")
    o = add_vocab(col, ["猫"], model="Other", field="Front")
    set_card(col, h["中文"], ivl=3)
    set_card(col, o["猫"], ivl=3)
    assert statuses(server) == {"zh": {"中文": "learning"}}          # "Front" isn't guessed
    got = statuses(server, noteTypes=[{"noteType": "Other", "field": "Front", "lang": "zh"}])
    assert got == {"zh": {"中文": "learning", "猫": "learning"}}


def test_manual_statuses_merge_by_time(server):
    k = "zh\u0001学习"
    r = call(server, "putManual", records={k: ["known", 100], "zh\u0001猫": ["tracked", 100]})
    assert r["ok"], r
    r = call(server, "putManual", records={k: ["learning", 50]})      # older: ignored
    assert r["result"][k] == ["known", 100]
    r = call(server, "putManual", records={k: ["unknown", 200]})      # newer: wins (kept as a tombstone)
    assert r["result"][k] == ["unknown", 200]
    assert call(server, "getManual")["result"]["zh\u0001猫"] == ["tracked", 100]


def test_bad_manual_records_rejected(server):
    r = call(server, "putManual", records={"zh\u0001x": ["great", 1]})
    assert not r["ok"]
