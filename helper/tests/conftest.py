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
    monkeypatch.setenv("GLEAN_DATA", str(d))
    from glean_helper import paths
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
    from glean_helper.server import Server
    s = Server()
    yield s
    s.close()


def call(server, cmd, **args):
    return server.handle({"id": 1, "cmd": cmd, "args": args})
