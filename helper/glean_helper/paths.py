"""Where the helper keeps its collection and AnkiWeb key."""

import os
from pathlib import Path


def data_dir() -> Path:
    """$GLEAN_DATA, else $XDG_DATA_HOME/glean, else ~/.local/share/glean. Created (mode 0700) if missing."""
    override = os.environ.get("GLEAN_DATA")
    if override:
        d = Path(override)
    else:
        base = os.environ.get("XDG_DATA_HOME") or str(Path.home() / ".local" / "share")
        d = Path(base) / "glean"
    d.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(d, 0o700)
    return d


def collection_path() -> Path:
    return data_dir() / "collection.anki2"


def auth_path() -> Path:
    return data_dir() / "auth.json"
