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
                                               "Screenshot", "Audio", "Source"]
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
