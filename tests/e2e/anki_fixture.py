"""Test helper for the end-to-end tests (run with the dev shell's Python).

  seed <data dir>                        collection with 学习 (reviewed, interval 30) and 中文 (interval 3)
  server <base dir> <port>               run a local Anki sync server (user u / password p) in the foreground
  upload <data dir> <endpoint>           seed a collection and make it the server's (an existing AnkiWeb user)
  notes <data dir>                       print the wordfinch notes in a collection, as JSON lines
  server-notes <scratch dir> <endpoint>  download the server's collection and print its wordfinch notes
"""
import json
import os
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


def _login(endpoint):
    from anki._backend import RustBackend
    from anki.collection import SyncAuth
    from anki.sync_pb2 import SyncLoginRequest
    auth = RustBackend().sync_login(SyncLoginRequest(username="u", password="p", endpoint=endpoint))
    return SyncAuth(hkey=auth.hkey, endpoint=endpoint)


def _full(col, auth, upload):
    out = col.sync_collection(auth, False)
    col.close_for_full_sync()
    col.full_upload_or_download(auth=auth, server_usn=out.server_media_usn, upload=upload)
    col.reopen(after_full_sync=True)


def upload(path, endpoint):
    os.makedirs(path, exist_ok=True)
    seed(path)
    col = Collection(f"{path}/collection.anki2")
    _full(col, _login(endpoint), upload=True)
    col.close()


def _print_notes(col):
    m = col.models.by_name("wordfinch")
    if m:
        for nid in col.models.nids(m["id"]):
            n = col.get_note(nid)
            print(json.dumps({k: n[k] for k in n.keys()}, ensure_ascii=False))


def notes(path):
    col = Collection(f"{path}/collection.anki2")
    _print_notes(col)
    col.close()


def server_notes(path, endpoint):
    os.makedirs(path, exist_ok=True)
    col = Collection(f"{path}/collection.anki2")
    _full(col, _login(endpoint), upload=False)
    _print_notes(col)
    col.close()


def server(base, port):
    os.environ.update(SYNC_USER1="u:p", SYNC_BASE=base, SYNC_HOST="127.0.0.1", SYNC_PORT=port)
    import runpy
    runpy.run_module("anki.syncserver", run_name="__main__")


def media(path, name):
    """Print a media file's size and its first 12 bytes (hex)."""
    data = open(f"{path}/collection.media/{name}", "rb").read()
    print(json.dumps({"size": len(data), "head": data[:12].hex()}))


if __name__ == "__main__":
    cmd, *args = sys.argv[1:]
    {"seed": seed, "upload": upload, "notes": notes, "server-notes": server_notes, "server": server, "media": media}[cmd](*args)

