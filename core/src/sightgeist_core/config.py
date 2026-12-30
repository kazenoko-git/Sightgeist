"""Settings: the repo-root .env when run from source (never committed), else
~/.sightgeist/.env, where the app saves the key the user pastes on first launch."""

from pathlib import Path
import os

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[3]
load_dotenv(ROOT / ".env")

SARVAM_BASE_URL = "https://api.sarvam.ai"
HOST = os.getenv("SIGHTGEIST_HOST", "127.0.0.1")
PORT = int(os.getenv("SIGHTGEIST_PORT", "8765"))
# The app makes a random token each launch and hands it to the core it starts; /ws then refuses
# anyone without it. A core started by hand has none, and only checks where a connection comes from.
TOKEN = os.getenv("SIGHTGEIST_TOKEN", "")

# Local state (which key is exhausted, memory db, ...). Gitignored.
STATE_DIR = Path(os.getenv("SIGHTGEIST_STATE", Path.home() / ".sightgeist"))
STATE_DIR.mkdir(parents=True, exist_ok=True)
USER_ENV = STATE_DIR / ".env"
load_dotenv(USER_ENV)  # never overrides the repo .env (load_dotenv keeps existing values)

# Release builds bake in the sign-in client IDs (core/src/sightgeist_core/builtin.py, written by
# CI, never committed); anything set above wins.
try:
    from .builtin import DEFAULTS
    for _k, _v in DEFAULTS.items():
        os.environ.setdefault(_k, _v)
except ImportError:
    pass


def save_key(name: str, value: str) -> None:
    """Store a key in ~/.sightgeist/.env (only readable by this user) and use it now."""
    lines = [l for l in (USER_ENV.read_text().splitlines() if USER_ENV.exists() else [])
             if not l.startswith(name + "=")]
    USER_ENV.write_text("\n".join(lines + [f"{name}={value}"]) + "\n")
    try:
        USER_ENV.chmod(0o600)
    except OSError:
        pass
    os.environ[name] = value
