"""Check a built helper the way a browser uses it, then install and uninstall it.

Usage: python scripts/smoke.py path/to/wordfinch-helper[.exe]
Runs in a throwaway home and data folder; exits non-zero on any failure.
"""
import json
import os
import struct
import subprocess
import sys
import tempfile
from pathlib import Path


def frame(obj) -> bytes:
    body = json.dumps(obj).encode()
    return struct.pack("=I", len(body)) + body


def replies(data: bytes) -> list:
    out, i = [], 0
    while i + 4 <= len(data):
        (n,) = struct.unpack("=I", data[i:i + 4])
        out.append(json.loads(data[i + 4:i + 4 + n]))
        i += 4 + n
    return out


def main(exe: str) -> int:
    exe = str(Path(exe).resolve())
    with tempfile.TemporaryDirectory() as tmp:
        home = Path(tmp) / "home"
        home.mkdir()
        env = {**os.environ, "HOME": str(home), "USERPROFILE": str(home), "LOCALAPPDATA": str(home / "Local"),
               "XDG_DATA_HOME": str(home / "data"), "XDG_CONFIG_HOME": str(home / "config")}

        # 1. as a browser starts it: an origin argument, messages on stdin
        reqs = [{"id": 1, "cmd": "version"}, {"id": 2, "cmd": "status"}, {"id": 3, "cmd": "openCollection"},
                {"id": 4, "cmd": "wordStatuses"}, {"id": 5, "cmd": "addNote", "args": {"fields": {"Word": "smoke"}}}]
        run = subprocess.run([exe, "chrome-extension://aajfjahoceomhabkoicfdbecgfeclnmo/"], input=b"".join(map(frame, reqs)),
                             capture_output=True, env=env, timeout=300)
        got = replies(run.stdout)
        print("replies:", json.dumps(got, ensure_ascii=False))
        if run.returncode != 0 or len(got) != len(reqs) or not all(r.get("ok") for r in got):
            print(run.stderr.decode(errors="replace"), file=sys.stderr)
            return 1
        if (home / "Local").exists() == (sys.platform != "win32"):
            print("data went to the wrong place", file=sys.stderr)
            return 1

        # 2. install, then uninstall
        for cmd in ("install", "uninstall"):
            r = subprocess.run([exe, cmd], capture_output=True, env=env, timeout=120, text=True)
            print(r.stdout, r.stderr)
            if r.returncode != 0:
                return 1
            if cmd == "install":
                manifests = list(home.rglob("wordfinch*.json"))
                ok = manifests and all(Path(json.loads(m.read_text())["path"]).exists() for m in manifests)
                if not ok:
                    print("install wrote no usable manifest", file=sys.stderr)
                    return 1
    print("smoke test passed")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
