"""The extensions allowed to start the helper (one list, in ids.json, shared with the flake)."""

import json
from pathlib import Path

_IDS = json.loads((Path(__file__).parent / "ids.json").read_text(encoding="utf-8"))
FIREFOX_IDS: list[str] = list(_IDS["firefox"])
CHROMIUM_IDS: list[str] = list(_IDS["chromium"])
