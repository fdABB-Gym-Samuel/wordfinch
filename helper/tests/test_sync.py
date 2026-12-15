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
