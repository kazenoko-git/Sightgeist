"""Guess the language of typed text from its script, so replies match it.

Speech gets its language from saaras STT; typed text has none, and the model
otherwise drifts toward whatever language earlier messages used.
"""

# Unicode block start/end → (BCP-47 code, name)
_SCRIPTS = [
    (0x0900, 0x097F, "hi-IN", "Hindi"),  # Devanagari (also Marathi; Hindi is the safe default)
    (0x0980, 0x09FF, "bn-IN", "Bengali"),
    (0x0A00, 0x0A7F, "pa-IN", "Punjabi"),
    (0x0A80, 0x0AFF, "gu-IN", "Gujarati"),
    (0x0B00, 0x0B7F, "od-IN", "Odia"),
    (0x0B80, 0x0BFF, "ta-IN", "Tamil"),
    (0x0C00, 0x0C7F, "te-IN", "Telugu"),
    (0x0C80, 0x0CFF, "kn-IN", "Kannada"),
    (0x0D00, 0x0D7F, "ml-IN", "Malayalam"),
]

NAMES = {code: name for *_, code, name in _SCRIPTS} | {"en-IN": "English"}


def detect(text: str) -> str:
    """Return a BCP-47 code. Latin script → en-IN (romanised Hindi is handled by the prompt)."""
    counts: dict[str, int] = {}
    latin = 0
    for ch in text:
        o = ord(ch)
        if ch.isascii() and ch.isalpha():
            latin += 1
            continue
        for lo, hi, code, _ in _SCRIPTS:
            if lo <= o <= hi:
                counts[code] = counts.get(code, 0) + 1
                break
    if counts:
        code, n = max(counts.items(), key=lambda kv: kv[1])
        if n >= latin:
            return code
    return "en-IN"
