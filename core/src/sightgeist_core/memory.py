"""Elephant: long-term memory across sessions, kept on this Mac.

SQLite with full-text search (FTS5). Facts are written in the background after
a reply and recalled in parallel with Prism at the start of a turn.
"""

from __future__ import annotations

import re
import sqlite3
import threading
import time

from .config import STATE_DIR

DB = STATE_DIR / "memory.sqlite"
_lock = threading.Lock()


def _db() -> sqlite3.Connection:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB, check_same_thread=False)
    con.execute("CREATE VIRTUAL TABLE IF NOT EXISTS facts USING fts5(text, created UNINDEXED)")
    # simplify() never destroys: replaced facts are kept here
    con.execute("CREATE TABLE IF NOT EXISTS archive (text TEXT, created REAL, archived REAL)")
    return con


_con = _db()


def remember(text: str, share: bool = True) -> int:
    """share: also copy it to the user's Sightgeist account (when signed in)."""
    text = text.strip()
    if not text:
        return 0
    from . import safety
    if safety.has_secret(text) or safety.HIDDEN in text:  # a key or password is never kept
        return 0
    with _lock:
        # skip exact duplicates
        if _con.execute("SELECT rowid FROM facts WHERE text = ?", (text,)).fetchone():
            return 0
        cur = _con.execute("INSERT INTO facts(text, created) VALUES (?, ?)", (text, time.time()))
        _con.commit()
    if share:
        from . import account
        account.share_fact(text)
    return cur.lastrowid or 0


def forget(query: str) -> list[str]:
    """Delete facts matching the query; returns what was removed."""
    hits = search(query, 20, all_words=True)  # AND: "forget browser" must not wipe every fact
    with _lock:
        for rowid, _ in hits:
            _con.execute("DELETE FROM facts WHERE rowid = ?", (rowid,))
        _con.commit()
    return [t for _, t in hits]


def search(query: str, k: int = 6, all_words: bool = False) -> list[tuple[int, str]]:
    words = [w for w in re.findall(r"\w+", query.lower()) if len(w) > 2]
    if not words:
        return []
    q = (" AND " if all_words else " OR ").join(f'"{w}"' for w in words[:20])
    with _lock:
        try:
            return _con.execute("SELECT rowid, text FROM facts WHERE facts MATCH ? ORDER BY rank LIMIT ?",
                                (q, k)).fetchall()
        except sqlite3.OperationalError:
            return []


def recent(k: int = 30) -> list[str]:
    with _lock:
        return [r[0] for r in _con.execute("SELECT text FROM facts ORDER BY created DESC LIMIT ?", (k,))]


def all_facts() -> list[str]:
    with _lock:
        return [r[0] for r in _con.execute("SELECT text FROM facts ORDER BY created")]


def replace_all(new: list[str]) -> None:
    """Swap the whole memory for a simplified set; the old facts go to the archive."""
    now = time.time()
    with _lock:
        _con.execute("INSERT INTO archive SELECT text, created, ? FROM facts", (now,))
        _con.execute("DELETE FROM facts")
        for t in dict.fromkeys(x.strip() for x in new if x.strip()):
            _con.execute("INSERT INTO facts(text, created) VALUES (?, ?)", (t, now))
        _con.commit()


def listed() -> list[dict]:
    """Every fact with its id, newest first (for the Settings memory viewer)."""
    with _lock:
        return [{"id": r, "text": t} for r, t in
                _con.execute("SELECT rowid, text FROM facts ORDER BY created DESC")]


def delete(rowid: int) -> bool:
    """Forget one fact the user removed in Settings (archived, like simplify())."""
    with _lock:
        cur = _con.execute("INSERT INTO archive SELECT text, created, ? FROM facts WHERE rowid = ?", (time.time(), rowid))
        _con.execute("DELETE FROM facts WHERE rowid = ?", (rowid,))
        _con.commit()
        return cur.rowcount > 0
