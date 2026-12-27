"""Sarvam API key rotation.

Keys are used in order: SARVAM_B_KEY (small old balance) first, then
SARVAM_A_KEY. When a key runs out of credit it is marked exhausted on disk,
so we don't waste a request on it every launch.
"""

import json
import os

from .config import STATE_DIR

# SARVAM_API_KEY: the one key a downloaded app's user pastes on first launch
ORDER = ["SARVAM_B_KEY", "SARVAM_A_KEY", "SARVAM_API_KEY"]
_STATE = STATE_DIR / "keys.json"

# Words Sarvam-style errors use when the balance is gone.
_CREDIT_WORDS = ("credit", "quota", "balance", "insufficient", "exhaust")


class NoKeysLeft(RuntimeError):
    pass


class KeyManager:
    def __init__(self) -> None:
        self._exhausted: set[str] = set()
        if _STATE.exists():
            self._exhausted = set(json.loads(_STATE.read_text()).get("exhausted", []))

    def current(self) -> tuple[str, str]:
        """Return (name, key) of the first usable key."""
        for name in ORDER:
            key = os.getenv(name, "").strip()
            if key and name not in self._exhausted:
                return name, key
        raise NoKeysLeft("All Sarvam keys are exhausted or missing")

    def has_any(self) -> bool:
        try:
            self.current()
            return True
        except NoKeysLeft:
            return False

    def mark_exhausted(self, name: str) -> None:
        self._exhausted.add(name)
        _STATE.write_text(json.dumps({"exhausted": sorted(self._exhausted)}))

    def reset(self) -> None:
        self._exhausted.clear()
        _STATE.unlink(missing_ok=True)

    @staticmethod
    def is_out_of_credit(status: int, body: str) -> bool:
        if status == 402:
            return True
        # 429 is "too many requests at once": slow down, the credit is still there.
        if status == 403:
            text = body.lower()
            return any(w in text for w in _CREDIT_WORDS)
        return False
