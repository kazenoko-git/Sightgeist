"""Settings loaded from the repo-root .env (never committed)."""

from pathlib import Path
import os

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[3]
load_dotenv(ROOT / ".env")

SARVAM_BASE_URL = "https://api.sarvam.ai"
HOST = os.getenv("SIGHTGEIST_HOST", "127.0.0.1")
PORT = int(os.getenv("SIGHTGEIST_PORT", "8765"))

# Local state (which key is exhausted, memory db, ...). Gitignored.
STATE_DIR = Path(os.getenv("SIGHTGEIST_STATE", Path.home() / ".sightgeist"))
STATE_DIR.mkdir(parents=True, exist_ok=True)
