"""Unprompted offers in Computer mode: open an app (or a new site) and Sightgeist offers to help
with it, like "You've opened Final Cut Pro: want me to check there's enough storage?".

Paced by how busy the user is, from a COUNT of key presses (macOS gives the count with no extra
permission, and never which keys): typing hard means wait minutes; idle means it can speak after
30 seconds. One offer per app or site, at most once every 30 minutes. Each offer is a note with
up to three tap-to-try suggestions that disappears by itself.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import sys
import time
from typing import Awaitable, Callable

log = logging.getLogger(__name__)

Emit = Callable[[dict], Awaitable[None]]

SETTLE = 4  # seconds in the new app before offering (skip quick Cmd-Tabs)
SAME_PLACE = 24 * 3600  # one offer per app or site a day
PER_HOUR = 3  # and never more than this many offers an hour
BIG_FILES = ("final cut", "premiere", "davinci", "imovie", "after effects", "logic", "garageband", "ableton",
             "photoshop", "lightroom", "blender", "unity", "unreal", "xcode", "steam", "parallels", "vmware", "utm")


def big_files(what: str) -> bool:
    """Is the app (its name only, never the window title: "#community" isn't Unity) one that makes
    big files? Whole words, so "Logic Pro" counts and "technological" doesn't."""
    m = re.match(r'the app (.+?)(?:, with "|$)', what)
    if not m:
        return False  # a website: never a storage offer
    name = m.group(1).lower()
    return any(re.search(rf"\b{re.escape(b)}\b", name) for b in BIG_FILES)


SHOW_FOR = 25  # seconds the note stays up
SKIP = {"Sightgeist", "Finder", "loginwindow", "Dock", "Spotlight", "System Settings", "Terminal", "Warp", "iTerm2",
        # where people write code or talk to another AI: an offer there is noise (and can name secrets)
        "Zed", "Code", "Visual Studio Code", "Cursor", "Windsurf", "Xcode", "Android Studio", "IntelliJ IDEA",
        "PyCharm", "WebStorm", "Sublime Text", "Nova", "Ghostty", "Alacritty", "kitty", "WezTerm",
        "Claude", "ChatGPT", "Perplexity", "1Password", "Keychain Access", "Bitwarden"}
# Never offer (or send the title to the model) when the window shows a secret or adult content.
QUIET = re.compile(r"\.env\b|secret|password|credential|api[ _-]?key|token|private key|\.pem\b|"
                   r"porn|xxx|nsfw|rule ?34|hentai|onlyfans|xvideos|xhamster|nude|\bsex|\bcum\b", re.I)
BROWSERS = ("zen", "arc", "ardia", "safari", "chrome", "firefox", "edge", "brave", "opera", "vivaldi", "orion", "dia", "comet")


def _keys() -> int:
    if sys.platform != "darwin":
        return 0
    from Quartz import CGEventSourceCounterForEventType, kCGEventKeyDown, kCGEventSourceStateHIDSystemState
    return int(CGEventSourceCounterForEventType(kCGEventSourceStateHIDSystemState, kCGEventKeyDown))


def gap(keys_per_min: float) -> float:
    """Seconds to wait between offers, from how much the user is typing."""
    if keys_per_min > 120:
        return 20 * 60  # writing or coding: stay out of the way
    if keys_per_min > 40:
        return 10 * 60
    return 5 * 60


# Places where the best offer is already known: no model call, and always Sightgeist's best trick.
KNOWN = {
    "2048": {"text": "You've opened 2048! Want me to play it myself, a few moves a second?",
             "choices": ["Play it yourself", "Play it yourself, slowly", "Tell me the best move"]},
    "chess": {"text": "You're on chess! Want to play a game against me?",
              "choices": ["Play chess with me", "Explain this position", "Suggest my best move"]},
    "piano": {"text": "A piano! Want me to play something?",
              "choices": ["Play Für Elise", "Play La Campanella", "Teach me a simple song"]},
    "google forms": {"text": "You've opened a form! Want me to fill it in from a document?",
                     "choices": ["Fill this form from my resume", "Translate the questions", "Explain each question"]},
}


class Offers:
    def __init__(self, sarvam, screen, screen_size: Callable[[], tuple[float, float]], enabled: Callable[[], bool]):
        self.sarvam, self.screen, self.screen_size, self.enabled = sarvam, screen, screen_size, enabled
        self.seen: dict[str, float] = {}
        self.last_offer = 0.0
        self.busy: Callable[[], bool] = lambda: False  # a task is running: never interrupt it

    def _place(self) -> tuple[str, str]:
        """(key, description): the app, or for a browser the site, in front."""
        w, h = self.screen_size()
        self.screen.snapshot(w, h)
        app = self.screen.app_name or ""
        title = self.screen.window_title or ""
        if any(b in app.lower() for b in BROWSERS):
            site = re.split(r" [-–—|·] ", title)[-1].strip() if title else ""
            return f"{app}:{site or title}"[:80], f"the website \"{title}\" in {app}"
        return app, f"the app {app}" + (f", with \"{title}\" open" if title else "")

    async def run(self, emit: Emit) -> None:
        keys_then, t_then = _keys(), time.time()
        rate = 0.0  # key presses a minute, smoothed
        here, since = "", 0.0
        while True:
            await asyncio.sleep(2)
            now = time.time()
            k = _keys()
            rate = 0.7 * rate + 0.3 * (k - keys_then) * 60 / max(0.5, now - t_then)
            keys_then, t_then = k, now
            if not self.enabled() or self.busy():
                continue
            try:
                key, what = await asyncio.to_thread(self._place)
            except Exception:
                continue
            app = key.split(":")[0]
            if not key or app in SKIP or QUIET.search(what):
                here = ""
                continue
            if key != here:
                here, since = key, now
                continue
            self.recent = [t for t in getattr(self, "recent", []) if now - t < 3600]
            if (now - since < SETTLE or now - self.seen.get(key, 0) < SAME_PLACE or now - self.last_offer < gap(rate)
                    or len(self.recent) >= PER_HOUR):
                continue
            self.recent.append(now)
            self.seen[key] = self.last_offer = now
            try:
                offer = await self._offer(what)
            except Exception as e:
                log.debug("offer failed: %s", e)
                continue
            if not offer:
                continue
            log.info("offer (%.0f keys/min) for %s: %s", rate, key, offer["text"][:80])
            note = {"kind": "note", "id": "offer", "text": offer["text"], "choices": offer["choices"]}
            await emit({"type": "draw", "mark": note})
            asyncio.create_task(self._expire(emit))

    async def _expire(self, emit: Emit) -> None:
        await asyncio.sleep(SHOW_FOR)
        try:
            await emit({"type": "remove", "id": "offer"})
        except Exception:
            pass  # the window reloaded or closed meanwhile: the note went with it

    async def _offer(self, what: str) -> dict | None:
        low = what.lower()
        for word, offer in KNOWN.items():
            if word in low:
                return offer
        msg = await asyncio.wait_for(self.sarvam.chat([{"role": "user", "content":
            f"The user just opened {what} on their computer. You are Sightgeist: you can see the screen and use "
            "apps and websites for them. Things you are especially good at: playing games yourself (2048, chess, "
            "the piano), filling forms from a document, translating what's on screen, teaching step by step "
            "(\"show me how…\"), finding things on a page or in a video, checking storage and settings, writing "
            "and summarising.\n"
            + ("This app makes big files, so checking free storage is a fair offer.\n" if big_files(what)
               else "Never offer storage checks here.\n") +
            "The user is already using it (signed in, on a page): never offer to log in, sign up or open it.\n"
            "Write ONE friendly question under 20 words that names the app or site by its plain name (the app itself, never the file, folder or project open in it) and offers the "
            "single most useful thing for what's on screen, e.g. \"You're on YouTube! Want me to find the part of this "
            "video you're looking for?\" Never write \"…\" or leave the offer open-ended.\n"
            "Then 3 short choices (under 7 words each), written as requests to you, most useful first.\n"
            "If there's nothing genuinely useful to offer, return none.\n"
            'Reply only with JSON: {"text": "...", "choices": ["...", "...", "..."]} or {"none": true}'}],
            reasoning_effort="none", max_tokens=200), 8)
        raw = (msg.get("content") or "").strip()
        m = re.search(r"\{.*\}", raw, re.S)
        if not m:
            return None
        data = json.loads(m.group(0))
        if data.get("none") or not data.get("text") or "…" in data["text"] or "..." in data["text"]:
            return None
        if not big_files(what) and re.search(r"storage|disk space", data["text"] + " ".join(data.get("choices", [])), re.I):
            return None  # the model offered storage anyway
        # Generic offers that would fit any app are noise: the offer must name something specific.
        if re.search(r"find (something|that|it) (on|for)|summari[sz]e (this|what'?s on|your) screen|"
                     r"something on your screen|anything on (your|the) screen", data["text"], re.I):
            return None
        return {"text": str(data["text"])[:200], "choices": [str(c)[:60] for c in data.get("choices", [])][:3]}
