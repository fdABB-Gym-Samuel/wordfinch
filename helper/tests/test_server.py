import json

import pytest
import os
import subprocess
import sys
import time
from pathlib import Path

from conftest import call
from wordfinch_helper.protocol import read_message, write_message


def test_status_when_logged_out(server, data_dir):
    r = call(server, "status")
    assert r["ok"]
    assert r["result"]["loggedIn"] is False
    assert r["result"]["dataDir"] == str(data_dir)


def test_unknown_command(server):
    r = call(server, "nope")
    assert r == {"id": 1, "ok": False, "error": "unknown command 'nope'"}


def test_login_stores_key_not_password(server, data_dir, sync_server):
    r = call(server, "login", username="u", password="p", endpoint=sync_server)
    assert r["ok"], r
    auth = data_dir / "auth.json"
    if sys.platform != "win32":   # Windows: the folder is the user's own (ACLs), no mode bits
        assert oct(auth.stat().st_mode & 0o777) == "0o600"
    data = json.loads(auth.read_text())
    assert data["hkey"] and "p" not in data.values()
    assert call(server, "status")["result"]["loggedIn"] is True
    assert call(server, "logout")["ok"]
    assert call(server, "status")["result"]["loggedIn"] is False


def test_bad_password_is_a_readable_error(server, sync_server):
    r = call(server, "login", username="u", password="wrong", endpoint=sync_server)
    assert not r["ok"]
    assert "password" in r["error"].lower() or "invalid" in r["error"].lower()


def _spawn(data_dir, wait):
    env = dict(os.environ, WORDFINCH_DATA=str(data_dir), WORDFINCH_OPEN_WAIT=str(wait))
    return subprocess.Popen([sys.executable, "-m", "wordfinch_helper"], env=env, cwd=Path(__file__).parent.parent,
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)


def _ask(proc, cmd):
    write_message(proc.stdin, {"id": 7, "cmd": cmd, "args": {}})
    proc.stdin.flush()
    return read_message(proc.stdout)


def test_second_helper_waits_then_reports_in_use(data_dir):
    first = _spawn(data_dir, 1)
    try:
        assert _ask(first, "openCollection")["ok"]
        second = _spawn(data_dir, 1)
        t = time.time()
        r = _ask(second, "openCollection")
        assert time.time() - t >= 0.9
        assert r == {"id": 7, "ok": False, "error": "collection in use by another wordfinch helper"}
        second.stdin.close()
        second.wait(timeout=10)
    finally:
        first.stdin.close()
        first.wait(timeout=10)


def test_helper_exits_at_end_of_input(data_dir):
    p = _spawn(data_dir, 1)
    assert _ask(p, "status")["ok"]
    p.stdin.close()
    assert p.wait(timeout=10) == 0


@pytest.mark.skipif(sys.platform in ("win32", "darwin"), reason="XDG folders: Linux only")
def test_data_from_before_the_rename_is_moved(tmp_path, monkeypatch):
    monkeypatch.delenv("WORDFINCH_DATA", raising=False)
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path))
    old = tmp_path / "glean"
    old.mkdir()
    (old / "collection.anki2").write_text("x")
    from wordfinch_helper import paths
    d = paths.data_dir()
    assert d == tmp_path / "wordfinch"
    assert (d / "collection.anki2").read_text() == "x"
    assert not old.exists()


def test_version_reports_the_helper_and_protocol_versions(data_dir):
    from wordfinch_helper import PROTOCOL, __version__
    from wordfinch_helper.server import Server
    r = Server().handle({"id": 1, "cmd": "version"})
    assert r == {"id": 1, "ok": True, "result": {"version": __version__, "protocol": PROTOCOL}}
    assert PROTOCOL >= 1


def test_media_sync_says_whether_it_still_runs(data_dir):
    # Anki syncs media in the background after the collection: the extension keeps the helper open until it's done
    from wordfinch_helper.server import Server
    r = Server().handle({"id": 1, "cmd": "mediaSync"})
    assert r["ok"], r
    assert r["result"]["active"] is False
