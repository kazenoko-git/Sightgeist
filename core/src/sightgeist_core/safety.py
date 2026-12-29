"""Secrets never leave the computer.

Everything Sightgeist sends to a model (the screen's elements, what the user said, memory, tool
results) passes through redact() first: API keys, tokens, private keys, passwords and the values in
.env-style lines become [hidden secret]. A window that shows a secret is never screenshotted for the
vision model, a secret is never typed, spoken or remembered.
"""

from __future__ import annotations

import copy
import re

HIDDEN = "[hidden secret]"

# Known key shapes. Each is specific enough not to hit ordinary words.
_KEYS = [
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)",
    r"\bsk-(?:proj-|ant-|or-)?[A-Za-z0-9_-]{20,}",          # OpenAI, Anthropic, OpenRouter
    r"\bsk_(?:live|test)_[A-Za-z0-9]{16,}",                  # Stripe
    r"\b(?:rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}",
    r"\bgh[pousr]_[A-Za-z0-9]{30,}",                         # GitHub
    r"\bgithub_pat_[A-Za-z0-9_]{40,}",
    r"\bglpat-[A-Za-z0-9_-]{20,}",                           # GitLab
    r"\bxox[abprs]-[A-Za-z0-9-]{10,}",                       # Slack
    r"\bAKIA[0-9A-Z]{16}\b",                                 # AWS access key id
    r"\bAIza[0-9A-Za-z_-]{35}\b",                            # Google API key
    r"\bya29\.[0-9A-Za-z_-]{20,}",                           # Google OAuth token
    r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}",  # JWT
    r"\bhf_[A-Za-z0-9]{30,}",                                # Hugging Face
    r"\bgsk_[A-Za-z0-9]{40,}",                               # Groq
    r"\bsg_[A-Za-z0-9]{24,}",
    r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_[A-Za-z0-9]{16,}",  # Sarvam-style
]
_KEY = re.compile("|".join(_KEYS))
_BEARER = re.compile(r"(?i)(\bbearer\s+)(?!\[hidden)([A-Za-z0-9._~+/=-]{16,})")

# NAME=value or NAME: value where the name says it's a secret (.env files, config, shell exports).
_ASSIGN = re.compile(
    r"(?m)\b((?:export\s+)?[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|AUTH(?!OR))[A-Z0-9_]*"
    r"\s*[:=]\s*)(['\"]?)(?!\[hidden)([^\s'\"#,]{6,})\2")
# the same in lower or camel case, but only for names that can only mean a secret (JSON, YAML, code)
_ASSIGN_LOWER = re.compile(
    r"(?i)(\b[\"']?(?:api[_-]?key|apikey|secret|secret[_-]?key|client[_-]?secret|access[_-]?token|refresh[_-]?token|"
    r"auth[_-]?token|bearer|password|passwd|private[_-]?key)[\"']?\s*[:=]\s*)(['\"]?)(?!\[hidden)([^\s'\"#,]{6,})\2")
# "password: hunter22", "api key is abc123..." in plain words
_SAID = re.compile(r"(?i)\b((?:password|passcode|api[ _-]?key|secret key|access token)\s*(?:is|:|=)\s*)(?!\[hidden)(\S{6,})")
# Connection strings with a password in them: scheme://user:pass@host
_URL_PASS = re.compile(r"(\b[a-z][a-z0-9+.-]*://[^\s:/@]+:)([^\s@/]{3,})(@)", re.I)


def redact(text: str) -> str:
    """The text with every secret replaced by [hidden secret]."""
    if not text or not isinstance(text, str):
        return text
    text = _KEY.sub(HIDDEN, text)
    text = _BEARER.sub(lambda m: m.group(1) + HIDDEN, text)
    for p in (_ASSIGN, _ASSIGN_LOWER):
        text = p.sub(lambda m: m.group(1) + m.group(2) + HIDDEN + m.group(2), text)
    text = _SAID.sub(lambda m: m.group(1) + HIDDEN, text)
    return _URL_PASS.sub(lambda m: m.group(1) + HIDDEN + m.group(3), text)


def has_secret(text: str) -> bool:
    return bool(text) and isinstance(text, str) and redact(text) != text


def redact_messages(messages: list[dict]) -> list[dict]:
    """A copy of chat messages with secrets hidden in every text part (images are left alone:
    the screenshot guard keeps secret windows out of them)."""
    out = []
    for m in messages:
        m = copy.copy(m)
        c = m.get("content")
        if isinstance(c, str):
            m["content"] = redact(c)
        elif isinstance(c, list):
            m["content"] = [{**p, "text": redact(p["text"])} if isinstance(p, dict) and p.get("type") == "text"
                            and isinstance(p.get("text"), str) else p for p in c]
        if m.get("tool_calls"):
            m["tool_calls"] = [{**t, "function": {**t["function"], "arguments": redact(t["function"].get("arguments", ""))}}
                               if isinstance(t, dict) and isinstance(t.get("function"), dict) else t
                               for t in m["tool_calls"]]
        out.append(m)
    return out


# Windows whose pixels are secret by nature, whatever their text says.
_SECRET_APPS = {"1password", "1password 7", "bitwarden", "keychain access", "passwords", "keepassxc", "dashlane",
                "lastpass", "enpass", "proton pass", "nordpass", "credential manager"}
_SECRET_TITLE = re.compile(r"(^|[\s/\\·—-])\.env(\.[a-z]+)?\b|\.pem\b|\.key\b|id_rsa|id_ed25519|credentials(\.json)?\b|"
                           r"secrets?\.(json|ya?ml|toml)\b|\.npmrc\b|\.pypirc\b|\.netrc\b|keystore", re.I)


def secret_window(app: str, title: str, screen_text: str = "") -> str | None:
    """Why this window must not be screenshotted, or None. screen_text is the element list the
    model would have seen: a secret in it is on the pixels too."""
    if (app or "").strip().lower() in _SECRET_APPS:
        return f"{app} holds passwords"
    if _SECRET_TITLE.search(title or ""):
        return f'the window "{title}" is a secrets file'
    if has_secret(screen_text):
        return "a key or password is showing on screen"
    return None
