import os
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))


@pytest.fixture
def data_dir(tmp_path, monkeypatch):
    d = tmp_path / "data"
    monkeypatch.setenv("WORDFINCH_DATA", str(d))
    from wordfinch_helper import paths
    return paths.data_dir()


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture
def sync_server(tmp_path):
    """A local Anki sync server with user u / password p; yields its endpoint."""
    port = _free_port()
    env = dict(os.environ, SYNC_USER1="u:p", SYNC_BASE=str(tmp_path / "srv"),
               SYNC_HOST="127.0.0.1", SYNC_PORT=str(port))
    proc = subprocess.Popen([sys.executable, "-m", "anki.syncserver"], env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    deadline = time.time() + 20
    while True:
        try:
            socket.create_connection(("127.0.0.1", port), timeout=0.2).close()
            break
        except OSError:
            if time.time() > deadline or proc.poll() is not None:
                proc.kill()
                raise RuntimeError("sync server did not start")
            time.sleep(0.1)
    yield f"http://127.0.0.1:{port}/"
    proc.terminate()
    proc.wait(timeout=10)


@pytest.fixture
def server(data_dir):
    from wordfinch_helper.server import Server
    s = Server()
    yield s
    s.close()


def call(server, cmd, **args):
    return server.handle({"id": 1, "cmd": cmd, "args": args})


def manual(server):
    """The whole manual map, page by page."""
    out, after = {}, None
    while True:
        r = call(server, "getManual", after=after, limit=1000)["result"]
        out.update(r["records"])
        if r["next"] is None:
            return out
        after = r["next"]


@pytest.fixture
def devices(tmp_path, monkeypatch):
    """Named 'devices', each a Server with its own data dir. devices(name) switches to it."""
    from wordfinch_helper.server import Server
    servers = {}

    def use(name):
        monkeypatch.setenv("WORDFINCH_DATA", str(tmp_path / f"dev-{name}"))
        if name not in servers:
            servers[name] = Server()
        return servers[name]

    yield use
    for s in servers.values():
        s.close()


def add_vocab(col, words, model="Vocab", field="Word"):
    """Add notes of a simple note type with a `field` field; returns {word: card id}."""
    mm = col.models
    m = mm.by_name(model)
    if m is None:
        m = mm.new(model)
        for f in (field, "Meaning"):
            mm.add_field(m, mm.new_field(f))
        t = mm.new_template("Card 1")
        t["qfmt"] = "{{" + field + "}}"
        t["afmt"] = "{{FrontSide}}<hr id=answer>{{Meaning}}"
        mm.add_template(m, t)
        mm.add(m)
        m = mm.by_name(model)
    deck = col.decks.id("Vocab")
    out = {}
    for w in words:
        n = col.new_note(m)
        n[field] = w
        col.add_note(n, deck)
        out[w] = n.card_ids()[0]
    return out


def set_card(col, cid, *, type=2, queue=2, ivl=1):
    col.db.execute("update cards set type=?, queue=?, ivl=? where id=?", type, queue, ivl, cid)
