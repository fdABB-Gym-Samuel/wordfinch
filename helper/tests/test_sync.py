from conftest import add_vocab, call, manual


def login(server, endpoint):
    assert call(server, "login", username="u", password="p", endpoint=endpoint)["ok"]


def sync(server):
    r = call(server, "sync")
    assert r["ok"], r
    return r["result"]


def test_logged_out(server):
    assert sync(server)["status"] == "loggedOut"


def test_offline(server, data_dir):
    import json
    (data_dir / "auth.json").write_text(json.dumps({"hkey": "x", "endpoint": "http://127.0.0.1:9/"}))
    assert sync(server)["status"] == "offline"


def _first(devices, endpoint):
    a = devices("a")
    login(a, endpoint)
    add_vocab(a.collection(), ["学习"])
    call(a, "putManual", records={"zh\u0001猫": ["tracked", 100]})
    r = sync(a)
    assert (r["status"], r["fullSync"]) == ("fullSyncRequired", "upload")   # AnkiWeb empty: the user chooses
    assert call(a, "resolveFullSync", direction="upload")["result"]["status"] == "ready"
    return a


def test_notes_and_manual_statuses_reach_another_device(devices, sync_server):
    _first(devices, sync_server)
    b = devices("b")
    login(b, sync_server)
    r = sync(b)                         # empty here: downloads by itself
    assert r["status"] == "ready" and r["lastSync"]
    assert b.collection().find_notes("Word:学习")
    assert manual(b)["zh\u0001猫"] == ["tracked", 100]


def test_conflict_needs_a_choice(devices, sync_server):
    a = _first(devices, sync_server)
    b = devices("b")
    login(b, sync_server)
    sync(b)
    col = b.collection()
    m = col.models.by_name("Vocab")
    col.models.add_field(m, col.models.new_field("Extra"))     # schema change: full upload needed
    col.models.update_dict(m)
    assert sync(b)["status"] == "fullSyncRequired"
    assert call(b, "resolveFullSync", direction="upload")["result"]["status"] == "ready"
    devices("a")
    add_vocab(a.collection(), ["猫"])
    r = sync(a)
    assert (r["status"], r["fullSync"]) == ("fullSyncRequired", "both")
    assert a.collection().find_notes("Word:猫")                  # nothing overwritten yet
    assert call(a, "resolveFullSync", direction="download")["result"]["status"] == "ready"
    assert not a.collection().find_notes("Word:猫")
    assert a.collection().find_notes("Word:学习")


def test_resolve_without_pending_choice_is_an_error(server):
    r = call(server, "resolveFullSync", direction="upload")
    assert not r["ok"]


def test_a_choice_still_works_after_the_helper_restarted(devices, sync_server):
    a = _first(devices, sync_server)
    b = devices("b")
    login(b, sync_server)
    sync(b)
    col = b.collection()
    m = col.models.by_name("Vocab")
    col.models.add_field(m, col.models.new_field("Extra"))
    col.models.update_dict(m)
    r = sync(b)
    assert r["fullSync"] == "upload" or r["fullSync"] == "both"
    assert r["localCards"] == 1                                  # shown next to the choice
    from wordfinch_helper.server import Server
    b.close()
    fresh = Server()                                             # the helper was closed and started again
    try:
        r = call(fresh, "resolveFullSync", direction="upload", expected=r["fullSync"])
        assert r["ok"], r
        assert r["result"]["status"] == "ready"
    finally:
        fresh.close()


def test_media_is_not_synced(server, monkeypatch):
    seen = {}
    col = server.collection()
    real = col.sync_collection
    def spy(auth, sync_media):
        seen["media"] = sync_media
        return real(auth, sync_media)
    monkeypatch.setattr(col, "sync_collection", spy)
    import json
    (server.collection().path and None)
    from wordfinch_helper import paths
    paths.auth_path().write_text(json.dumps({"hkey": "x", "endpoint": "http://127.0.0.1:9/"}))
    sync(server)
    assert seen["media"] is False                     # off unless the extension says so
    call(server, "configure", syncMedia=True)
    sync(server)
    assert seen["media"] is True


def _old_wordfinch_type(col):
    """A wordfinch note type as versions before the sentence's reading made it."""
    from wordfinch_helper import notes
    mm = col.models
    m = mm.new("wordfinch")
    for f in notes.FIELDS:
        if f != "SentenceReading":
            mm.add_field(m, mm.new_field(f))
    t = mm.new_template("Recognition")
    t["qfmt"], t["afmt"] = notes.OLD_LAYOUTS[-1]["front"], notes.OLD_LAYOUTS[-1]["back"]
    mm.add_template(m, t)
    m["css"] = notes.OLD_LAYOUTS[-1]["css"]
    mm.add(m)


CARD = {"Word": "学习", "Sentence": "我学习中文。", "SentenceReading": "wǒ xué xí zhōng wén。"}


def test_wordfinch_adding_its_own_field_right_after_a_sync_uploads_without_asking(devices, sync_server):
    a = devices("a")
    login(a, sync_server)
    _old_wordfinch_type(a.collection())
    sync(a)
    assert call(a, "resolveFullSync", direction="upload")["result"]["status"] == "ready"
    assert sync(a)["status"] == "ready"                    # matched AnkiWeb just now
    assert call(a, "addNote", fields=CARD)["ok"]           # adds the field: Anki can't merge that
    assert sync(a)["status"] == "ready"                    # so this copy went up by itself
    b = devices("b")
    login(b, sync_server)
    assert sync(b)["status"] == "ready"
    nid = b.collection().find_notes("Word:学习")[0]
    assert b.collection().get_note(nid)["SentenceReading"] == "wǒ xué xí zhōng wén。"


def test_wordfinch_adding_its_own_field_long_after_a_sync_asks_with_the_reason(devices, sync_server, monkeypatch):
    from wordfinch_helper import sync as syncmod
    a = devices("a")
    login(a, sync_server)
    _old_wordfinch_type(a.collection())
    sync(a)
    call(a, "resolveFullSync", direction="upload")
    assert sync(a)["status"] == "ready"
    b = devices("b")                                       # another device syncs a change meanwhile
    login(b, sync_server)
    sync(b)
    assert call(b, "resolveFullSync", direction="download")["result"]["status"] == "ready"
    call(b, "putManual", records={"zh\u0001猫": ["tracked", 100]})   # a mergeable change
    assert sync(b)["status"] == "ready"
    devices("a")
    clock = syncmod.time.monotonic() + 3600                # an hour after a last matched AnkiWeb
    monkeypatch.setattr(syncmod.time, "monotonic", lambda: clock)
    call(a, "addNote", fields=CARD)
    r = sync(a)
    assert (r["status"], r["fullSync"], r.get("reason")) == ("fullSyncRequired", "both", "fieldsAdded")
    assert "field" in r["message"]
    # keeping AnkiWeb's (with the other device's change): the card comes again, and the field goes up at once
    assert call(a, "resolveFullSync", direction="download")["result"]["status"] == "ready"
    assert manual(a)["zh\u0001猫"] == ["tracked", 100]
    assert sync(a)["status"] == "ready"                    # matched just now
    assert call(a, "addNote", fields=CARD, cardId="c1")["ok"]
    assert sync(a)["status"] == "ready"
    nid = a.collection().find_notes("Word:学习")[0]
    assert a.collection().get_note(nid)["SentenceReading"] == "wǒ xué xí zhōng wén。"
