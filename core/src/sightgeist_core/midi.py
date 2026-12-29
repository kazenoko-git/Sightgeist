"""MIDI file -> burst events for the Sightgeist piano page (sightgeist.wingit.tech/piano).

The page plays three octaves from 36 plain keys and slides them an octave with the arrow keys,
so every note of an 88-key piece becomes: (arrow presses if it's outside the current three
octaves) + one key press, all at the note's exact time. Keep MAP and the starting octave in
step with site/public/piano.html.
"""

from __future__ import annotations

import io
import re
import os
from pathlib import Path

import httpx
import mido

MAP = "1234567890qwertyuiopasdfghjklzxcvbnm"
START_LOW = 48  # C3, where the page starts
LOW_MIN, LOW_MAX = 24, 72  # the lowest key can sit on C1..C5 (page: same bounds)
MAX_BYTES = 2 * 1024 * 1024
MAX_NOTES = 40000
PIANO_URL = "https://sightgeist.wingit.tech/piano"


async def fetch(source: str) -> bytes:
    """A MIDI file from a URL or a path on this computer; checks it really is one."""
    if source.startswith(("http://", "https://")):
        async with httpx.AsyncClient(timeout=20, follow_redirects=True,
                                     headers={"User-Agent": "Mozilla/5.0 Sightgeist"}) as http:
            r = await http.get(source)
            r.raise_for_status()
            data = r.content[:MAX_BYTES + 1]
            if not data.startswith(b"MThd"):  # a download page: follow the .mid links on it
                for link in _mid_links(r.text, str(r.url))[:6]:
                    try:
                        r2 = await http.get(link, headers={"Referer": str(r.url)})
                    except httpx.HTTPError:
                        continue
                    if r2.status_code == 200 and r2.content.startswith(b"MThd"):
                        data = r2.content[:MAX_BYTES + 1]
                        break
    else:
        p = Path(os.path.expanduser(source))
        if not p.is_file():
            p = local(source) or p
        if not p.is_file():
            raise ValueError(f"no file at {p}")
        data = p.read_bytes()[:MAX_BYTES + 1]
    if len(data) > MAX_BYTES:
        raise ValueError("that file is over 2 MB; not a normal MIDI file")
    if not data.startswith(b"MThd"):
        raise ValueError("that isn't a MIDI file (it doesn't start with MThd); find a direct .mid link")
    return data


def _mid_links(html: str, base: str) -> list[str]:
    """Links on a page that look like MIDI downloads, likeliest first."""
    from urllib.parse import urljoin
    hrefs = re.findall(r'href=["\']([^"\']+)', html, re.I)
    seen, out = set(), []
    for h in hrefs:
        u = urljoin(base, h.replace("&amp;", "&"))
        score = 2 if re.search(r"\.midi?($|[?#])", u, re.I) else 1 if re.search(r"download|/dl/|get", u, re.I) else 0
        if score and u not in seen and u.startswith("http"):
            seen.add(u); out.append((score, u))
    return [u for _, u in sorted(out, key=lambda t: -t[0])]


def _norm(t: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", re.sub(r"\.midi?$", "", t.lower()))


_FILLER = {"by", "the", "a", "an", "of", "s", "on", "piano", "song", "music", "play", "midi", "mid", "version", "full"}


def _words(t: str) -> set[str]:
    """The words that name a piece: "Vivaldi's Winter" and "Winter by Vivaldi" -> {vivaldi, winter}."""
    t = re.sub(r"\.midi?$", "", t.lower()).replace("'s", " ").replace("’s", " ")
    return {w for w in re.split(r"[^a-z0-9]+", t) if w and w not in _FILLER}


def local(name: str) -> Path | None:
    """A .mid file on this computer whose name matches (Downloads, Desktop, Documents): the same
    letters, or every word of the request in the file's name, in any order."""
    want = _norm(Path(os.path.expanduser(name)).name)
    if not want:
        return None
    words = _words(Path(os.path.expanduser(name)).name)
    close: list[tuple[int, int, Path]] = []  # (words the request didn't say, order found, file)
    for folder in ("Downloads", "Desktop", "Documents"):
        root = Path.home() / folder
        for depth in ("*", "*/*", "*/*/*"):
            for f in root.glob(depth):
                if f.suffix.lower() in (".mid", ".midi") and f.is_file():
                    n = _norm(f.name)
                    if n == want:
                        return f
                    if want in n or (words and words <= _words(f.name)):
                        close.append((len(_words(f.name) - words), len(close), f))
    return min(close)[2] if close else None


async def find(piece: str) -> tuple[bytes, str]:
    """Find a piece by name on BitMidi (a free MIDI library); returns (data, page url)."""
    from urllib.parse import quote_plus
    if (f := local(piece)):  # the user's own file comes first
        return f.read_bytes()[:MAX_BYTES], str(f)
    words = [w for w in re.findall(r"[a-z0-9]+", piece.lower()) if w not in ("the", "of", "a", "midi", "piano")]
    async with httpx.AsyncClient(timeout=20, follow_redirects=True,
                                 headers={"User-Agent": "Mozilla/5.0 Sightgeist"}) as http:
        r = await http.get("https://bitmidi.com/search?q=" + quote_plus(piece))
        r.raise_for_status()
        slugs = list(dict.fromkeys(re.findall(r'href="(/[a-z0-9-]+-mid)"', r.text)))
        slugs.sort(key=lambda sl: -sum(w in sl for w in words))  # most words of the name first
        for sl in slugs[:5]:
            if sum(w in sl for w in words) < max(1, -(-len(words) * 2 // 3)):  # most of the name must match
                break
            page = await http.get("https://bitmidi.com" + sl)
            for link in re.findall(r'href="(/uploads/\d+\.mid)"', page.text)[:1]:
                f = await http.get("https://bitmidi.com" + link)
                if f.status_code == 200 and f.content.startswith(b"MThd"):
                    return f.content[:MAX_BYTES], "https://bitmidi.com" + sl
    raise ValueError(f"couldn't find {piece!r} on this computer or on BitMidi; try web_search for a direct .mid link")


def notes(data: bytes) -> list[tuple[float, float, int]]:
    """(start s, length s, note) for every note in the piece, drums skipped."""
    mid = mido.MidiFile(file=io.BytesIO(data), clip=True)  # files from online sequencers often have stray bytes
    out, open_ = [], {}
    t = 0.0
    for msg in mid:  # merged tracks, times already in seconds
        t += msg.time
        if msg.type not in ("note_on", "note_off") or getattr(msg, "channel", 0) == 9:
            continue
        key = (msg.channel, msg.note)
        if msg.type == "note_on" and msg.velocity > 0:
            if key in open_:
                s = open_.pop(key); out.append((s, t - s, msg.note))
            open_[key] = t
        elif key in open_:
            s = open_.pop(key); out.append((s, t - s, msg.note))
    out += [(s, 0.3, n) for (_, n), s in open_.items()]
    out.sort()
    return out


def to_events(ns: list[tuple[float, float, int]], speed: float = 1.0) -> list[dict]:
    """Burst events that play these notes on the piano page."""
    events, low = [], START_LOW
    last_on: dict[str, float] = {}  # key -> when it was last struck, to keep holds from overlapping
    spans = []
    for s, length, n in ns[:MAX_NOTES]:
        while n < LOW_MIN:  # the lowest/highest notes of an 88-key piano: an octave in
            n += 12
        while n >= LOW_MAX + 36:
            n -= 12
        at = s * 1000 / speed
        if not low <= n < low + 36:  # slide the three octaves so this note sits in the middle one
            target = min(max(LOW_MIN, (n // 12) * 12 - 12), LOW_MAX)
            steps = (target - low) // 12
            for _ in range(abs(steps)):
                events.append({"at": at, "keys": "right" if steps > 0 else "left", "hold": 10})
            low = target
        k = MAP[n - low]
        spans.append((k, at, max(30.0, length * 1000 / speed)))
        events.append({"at": at, "keys": k, "hold": spans[-1][2]})
        last_on[k] = at
    # a key struck again before its hold ends: shorten the earlier hold so the re-strike sounds
    nxt: dict[str, float] = {}
    for e in reversed(events):
        k = e["keys"]
        if k in ("left", "right"):
            continue
        if k in nxt:
            e["hold"] = max(10.0, min(e["hold"], nxt[k] - e["at"] - 3))
        nxt[k] = e["at"]
    return events


TOOL = {"type": "function", "function": {"name": "play_midi", "description":
    "Play a piano piece YOURSELF, note by note, on the Sightgeist piano page, with exact timing (uses burst). "
    "Use this, not a video or music app, ONLY when the user says to play something on the piano or keys (any other "
    "request to play a song means listen to it, in a music app or on YouTube), or asks "
    "you to play a piece while the 'Sightgeist piano' page is on screen. "
    "Just give the piece's name (it checks the user's Downloads, Desktop and Documents first, then a MIDI library; no web_search, never browse MIDI sites); or a .mid URL or file "
    "path if the user gave one. This opens the piano page itself (https://sightgeist.wingit.tech/piano, the only Sightgeist piano; never open_url it or guess another address) and plays the whole piece; the user can stop "
    "it with Option+Esc. speed: 1 is the original tempo.",
    "parameters": {"type": "object", "properties": {
        "piece": {"type": "string", "description": "the piece's name, e.g. 'Flight of the Bumblebee'"},
        "source": {"type": "string", "description": "optional: a .mid URL or file path instead of a name"},
        "speed": {"type": "number", "description": "tempo multiplier, default 1"}},
        "required": []}}}
