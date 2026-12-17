import base64

from conftest import call

FIELDS = {"Word": "学习", "Reading": "xuéxí", "Meaning": "to study", "Sentence": "我想你们在家里学习中文。",
          "Source": "https://example.com/a"}


def add(server, **args):
    r = call(server, "addNote", **args)
    assert r["ok"], r
    return r["result"]


def test_note_type_and_deck_created_once(server):
    add(server, fields=FIELDS)
    add(server, fields={**FIELDS, "Word": "中文"})
    col = server.collection()
    m = col.models.by_name("wordfinch")
    assert [f["name"] for f in m["flds"]] == ["Word", "Reading", "Meaning", "Sentence", "SentenceTranslation",
                                               "Screenshot", "Audio", "Source", "SentenceReading"]
    assert len(m["tmpls"]) == 1
    assert len([x for x in col.models.all_names_and_ids() if x.name == "wordfinch"]) == 1
    assert len(col.find_notes('deck:wordfinch')) == 2


def test_fields_and_bold_word_in_sentence(server):
    nid = add(server, fields=FIELDS, deck="Mandarin::Mined")["noteId"]
    col = server.collection()
    note = col.get_note(nid)
    assert note["Word"] == "学习"
    assert note["Sentence"] == "我想你们在家里<b>学习</b>中文。"
    assert col.decks.name(col.get_card(note.card_ids()[0]).did) == "Mandarin::Mined"


def test_html_in_fields_is_escaped(server):
    nid = add(server, fields={**FIELDS, "Meaning": "<script>x</script>"})["noteId"]
    assert server.collection().get_note(nid)["Meaning"] == "&lt;script&gt;x&lt;/script&gt;"


def test_media_stored_and_referenced(server):
    png = base64.b64encode(b"\x89PNG fake").decode()
    ogg = base64.b64encode(b"OggS fake").decode()
    nid = add(server, fields=FIELDS, media=[{"field": "Screenshot", "name": "shot.png", "data": png},
                                            {"field": "Audio", "name": "../line.ogg", "data": ogg}])["noteId"]
    col = server.collection()
    note = col.get_note(nid)
    img = note["Screenshot"]
    assert img.startswith('<img src="') and "shot" in img
    name = img.split('"')[1]
    assert (col.media.dir() + "/" + name) and open(col.media.dir() + "/" + name, "rb").read() == b"\x89PNG fake"
    assert note["Audio"].startswith("[sound:") and "/" not in note["Audio"]


def test_duplicate_is_added_and_flagged(server):
    assert add(server, fields=FIELDS)["duplicate"] is False
    assert add(server, fields=FIELDS)["duplicate"] is True


def test_word_is_required(server):
    r = call(server, "addNote", fields={"Word": "  "})
    assert not r["ok"]


def test_word_without_sentence_still_gets_a_card(server):
    nid = add(server, fields={"Word": "公园", "Reading": "gōngyuán", "Meaning": "park"})["noteId"]
    assert len(server.collection().get_note(nid).card_ids()) == 1


def test_same_card_id_adds_one_note(server):
    a = add(server, fields=FIELDS, cardId="c-1")
    b = add(server, fields=FIELDS, cardId="c-1")
    assert a["noteId"] == b["noteId"]
    assert len(server.collection().find_notes("deck:wordfinch")) == 1


def test_word_on_the_front_everything_else_on_the_back(server):
    add(server, fields=FIELDS)
    t = server.collection().models.by_name("wordfinch")["tmpls"][0]
    assert t["qfmt"].strip() == '<div class="word">{{Word}}</div>'
    for f in ["{{Reading}}", "{{Meaning}}", "{{Audio}}", "{{Screenshot}}", "{{Sentence}}", "{{SentenceTranslation}}"]:
        assert f in t["afmt"]


def test_the_first_layout_is_updated_but_one_you_changed_is_kept(server):
    from wordfinch_helper import notes
    col = server.collection()
    # a collection with the first layout (sentence on the front), as earlier versions made it
    mm = col.models
    m = mm.new("wordfinch")
    for f in notes.FIELDS:
        mm.add_field(m, mm.new_field(f))
    t = mm.new_template("Recognition")
    t["qfmt"], t["afmt"] = notes.OLD_LAYOUTS[0]["front"], notes.OLD_LAYOUTS[0]["back"]
    mm.add_template(m, t)
    m["css"] = notes.OLD_LAYOUTS[0]["css"]
    mm.add(m)
    add(server, fields=FIELDS)
    m = col.models.by_name("wordfinch")
    assert m["tmpls"][0]["qfmt"] == notes.FRONT and m["css"] == notes.CSS
    # changed by hand: left alone
    m["tmpls"][0]["qfmt"] = "<div>my own {{Word}}</div>"
    col.models.save(m)
    add(server, fields={**FIELDS, "Word": "中文"})
    assert col.models.by_name("wordfinch")["tmpls"][0]["qfmt"] == "<div>my own {{Word}}</div>"


def test_a_clip_shows_where_the_screenshot_is(server):
    media = [{"field": "Screenshot", "name": "s.webp", "data": base64.b64encode(b"img").decode()},
             {"field": "Video", "name": "c.webm", "data": base64.b64encode(b"vid").decode()}]
    nid = add(server, fields=FIELDS, media=media)["noteId"]
    shot = server.collection().get_note(nid)["Screenshot"]
    assert shot.startswith('<video src="c.webm" poster="s.webp"') and "controls" in shot


def test_the_spoken_word_is_wrapped_so_other_viewers_hide_it(server):
    nid = add(server, fields={**FIELDS, "Reading": "xuéxí [anki:tts lang=zh_CN]学习[/anki:tts]"})["noteId"]
    assert server.collection().get_note(nid)["Reading"] == 'xuéxí <span class="tts">[anki:tts lang=zh_CN]学习[/anki:tts]</span>'


def test_a_note_type_without_the_sentence_reading_gets_it(server):
    from wordfinch_helper import notes
    col = server.collection()
    mm = col.models
    m = mm.new("wordfinch")
    for f in notes.FIELDS:
        if f != "SentenceReading":
            mm.add_field(m, mm.new_field(f))
    t = mm.new_template("Recognition")   # the layout before the sentence's reading
    t["qfmt"], t["afmt"] = notes.OLD_LAYOUTS[-1]["front"], notes.OLD_LAYOUTS[-1]["back"]
    mm.add_template(m, t)
    m["css"] = notes.OLD_LAYOUTS[-1]["css"]
    mm.add(m)
    r = add(server, fields={**FIELDS, "SentenceReading": "wǒ xué xí zhōng wén。"})
    assert "SentenceReading" in [f["name"] for f in col.models.by_name("wordfinch")["flds"]]
    assert col.get_note(r["noteId"])["SentenceReading"] == "wǒ xué xí zhōng wén。"
    m = col.models.by_name("wordfinch")
    assert m["tmpls"][0]["afmt"] == notes.BACK and m["css"] == notes.CSS   # and the layout that shows it
