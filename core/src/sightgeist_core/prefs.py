"""User preferences the assistant learns, e.g. "always use yellow notes"."""

import json

from .config import STATE_DIR

_FILE = STATE_DIR / "prefs.json"


def load() -> dict:
    return json.loads(_FILE.read_text()) if _FILE.exists() else {}


def save(prefs: dict) -> None:
    _FILE.write_text(json.dumps(prefs, ensure_ascii=False, indent=2))
