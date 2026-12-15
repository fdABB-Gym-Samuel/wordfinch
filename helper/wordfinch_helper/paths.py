"""Where the helper keeps its collection and AnkiWeb key."""

import os
from pathlib import Path


def data_dir() -> Path:
    """$WORDFINCH_DATA, else $XDG_DATA_HOME/wordfinch, else ~/.local/share/wordfinch. Created (mode 0700) if missing."""
    override = os.environ.get("WORDFINCH_DATA")
    if override:
        d = Path(override)
    else:
        base = os.environ.get("XDG_DATA_HOME") or str(Path.home() / ".local" / "share")
        d = Path(base) / "wordfinch"
        old = Path(base) / "glean"   # the name before the rename
        if not d.exists() and old.is_dir():
            old.rename(d)
    d.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(d, 0o700)
    return d


def collection_path() -> Path:
    return data_dir() / "collection.anki2"


def auth_path() -> Path:
    return data_dir() / "auth.json"
