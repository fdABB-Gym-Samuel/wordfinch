"""Where the helper keeps its collection and AnkiWeb key."""

import os
import sys
from pathlib import Path


def data_dir_for(platform: str, home: Path, env: dict) -> Path:
    """$WORDFINCH_DATA, else the platform's place for app data:
    Windows %LOCALAPPDATA%\\wordfinch, macOS ~/Library/Application Support/wordfinch,
    else $XDG_DATA_HOME/wordfinch or ~/.local/share/wordfinch."""
    if env.get("WORDFINCH_DATA"):
        return Path(env["WORDFINCH_DATA"])
    if platform == "win32":
        return Path(env.get("LOCALAPPDATA") or home / "AppData" / "Local") / "wordfinch"
    if platform == "darwin":
        return home / "Library" / "Application Support" / "wordfinch"
    return Path(env.get("XDG_DATA_HOME") or home / ".local" / "share") / "wordfinch"


def data_dir() -> Path:
    """The data directory, created (mode 0700) if missing."""
    d = data_dir_for(sys.platform, Path.home(), dict(os.environ))
    if not d.exists() and not os.environ.get("WORDFINCH_DATA") and sys.platform not in ("win32", "darwin"):
        old = d.parent / "glean"   # the name before the rename
        if old.is_dir():
            old.rename(d)
    d.mkdir(mode=0o700, parents=True, exist_ok=True)
    if sys.platform != "win32":
        os.chmod(d, 0o700)
    return d


def collection_path() -> Path:
    return data_dir() / "collection.anki2"


def auth_path() -> Path:
    return data_dir() / "auth.json"
