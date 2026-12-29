"""Helpers that only watch and understand: they never click or type.

- Screen watcher: every couple of seconds it compares a tiny screenshot with the last one. When the
  screen has changed (a new page, a video moving on, a game board), the vision model describes it
  in two sentences. The main agent reads this running log, so it already knows what's going on.
- Goal tracker: after each message, one fast call keeps a one-line "what the user is trying to get
  done", across messages ("plan the trip" -> "book the hotel" -> "and the train").
- Watch jobs: the main agent can ask a helper to keep looking at something and keep a note on screen
  up to date ("score this rock-paper-scissors game", "tell me when the build finishes"). Each round
  asks the vision model the question; when the answer changes, the note changes.
"""

from __future__ import annotations

import asyncio
import base64
import io
import logging
import time
from collections import deque
from typing import Awaitable, Callable

from . import vision

log = logging.getLogger(__name__)

Emit = Callable[[dict], Awaitable[None]]

EVERY = 3.0  # seconds between tiny-screenshot comparisons
CHANGED = 0.06  # mean pixel difference (0..1) that counts as "the screen changed"
QUIET = 90  # describe at least this often while something keeps changing a little


def _tiny(b64: str):
    from PIL import Image
    img = Image.open(io.BytesIO(base64.b64decode(b64))).convert("L").resize((64, 40))
    return list(img.getdata())


def _diff(a, b) -> float:
    if not a or not b:
        return 1.0
    return sum(abs(x - y) for x, y in zip(a, b)) / (255 * len(a))


class Watchers:
    def __init__(self, sarvam, screen_size: Callable[[], tuple[float, float]]):
        self.sarvam = sarvam
        self.screen_size = screen_size
        self.log: deque[tuple[float, str]] = deque(maxlen=8)
        self.goal = ""
        self.jobs: dict[str, asyncio.Task] = {}
        self._last = None
        self._said_at = 0.0
        self.off = False  # no Screen Recording: stop trying

    # ---- screen watcher ----

    async def run(self) -> None:
        while True:
            await asyncio.sleep(EVERY)
            if self.off:
                continue
            try:
                # compared here first; checked for secrets only if it is going to be sent
                b64, _ = await asyncio.to_thread(vision.capture, None, self.screen_size(), False)
            except vision.NoScreenRecording:
                self.off = True
                continue
            except Exception as e:
                log.debug("watcher capture failed: %s", e)
                continue
            tiny = await asyncio.to_thread(_tiny, b64)
            d = _diff(tiny, self._last)
            now = time.time()
            if d < CHANGED and not (d > 0.01 and now - self._said_at > QUIET):
                continue
            if now - self._said_at < 8:  # describe at most every 8 s, so it never crowds the main agent
                continue
            self._last, self._said_at = tiny, now
            if vision.guard and await asyncio.to_thread(vision.guard):
                continue  # a password or key is showing: this picture goes nowhere
            try:
                text = await self._describe(b64)
            except Exception as e:
                log.debug("watcher describe failed: %s", e)
                continue
            if text:
                self.log.append((now, text))
                log.info("watcher: %s", text[:160].replace("\n", " "))

    async def _describe(self, b64: str) -> str:
        msg = await self.sarvam.chat([{"role": "user", "content": [
            {"type": "text", "text": "In two short sentences: what app or page is in front and what's on it (names, "
             "numbers, what's playing or happening), and what the person seems to be doing. Plain text."},
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}}]}],
            model=vision.VISION_MODEL, reasoning_effort=None, max_tokens=600)
        return ((msg.get("content") or "").strip() or (msg.get("reasoning_content") or "").strip()[-300:])[:400]

    # ---- goal tracker ----

    async def update_goal(self, text: str, last_reply: str = "") -> None:
        try:
            msg = await asyncio.wait_for(self.sarvam.chat([{"role": "user", "content":
                f"The user's goal so far: {self.goal or '(none yet)'}\n"
                + (f"The assistant last said: {last_reply[:300]}\n" if last_reply else "")
                + f"The user now says: {text[:500]}\n"
                "In one line, under 20 words: what is the user trying to get done overall? If this starts "
                "something unrelated, give the new goal. Only the line."}], reasoning_effort="none", max_tokens=60), 6)
            g = (msg.get("content") or "").strip().split("\n")[0]
            if g:
                self.goal = g[:200]
        except Exception as e:
            log.debug("goal tracker failed: %s", e)

    # ---- what the main agent reads ----

    def context(self) -> str:
        parts = []
        if self.goal:
            parts.append(f"What the user is trying to get done: {self.goal}")
        if self.log:
            now = time.time()
            parts.append("What a helper watching the screen saw recently (oldest first):\n" + "\n".join(
                f"- {int(now - t)}s ago: {s}" for t, s in self.log))
        if self.jobs:
            parts.append("Watch jobs running: " + ", ".join(self.jobs))
        return "\n".join(parts)

    # ---- watch jobs ----

    async def watch(self, question: str, mark: str | None, minutes: float, update: Callable[[str, str], Awaitable[None]],
                    every: float = 1.5) -> str:
        """Keep asking `question` about the screen; when the answer changes, update the note `mark`."""
        if self.off:
            return "error: Screen Recording is off, so a helper can't watch the screen."
        key = mark or f"watch{len(self.jobs) + 1}"
        if key in self.jobs:
            self.jobs[key].cancel()

        async def loop() -> None:
            last, end = "", time.time() + minutes * 60
            try:
                while time.time() < end:
                    try:
                        ans = await vision.look(self.sarvam, f"{question}\nReply with only the answer in under 15 "
                                                "words (for a score, just the score line), no coordinates.", None,
                                                self.screen_size())
                    except Exception as e:
                        log.debug("watch round failed: %s", e)
                        await asyncio.sleep(every)
                        continue
                    ans = ans.split("\n(All (x, y)")[0].strip()
                    if ans and ans != last:
                        last = ans
                        await update(key, ans)
                    await asyncio.sleep(every)
            finally:
                self.jobs.pop(key, None)
        self.jobs[key] = asyncio.create_task(loop())
        return f"watching (job {key}) for up to {minutes:g} min; the note updates by itself. Call stop_watching to end it."

    def stop(self, key: str | None = None) -> str:
        keys = [key] if key else list(self.jobs)
        for k in keys:
            t = self.jobs.pop(k, None)
            if t:
                t.cancel()
        return "stopped" if keys else "nothing was being watched"


TOOLS = [
    {"type": "function", "function": {"name": "watch", "description":
        "Hand a helper something to keep an eye on while you carry on: it looks at the screen again and again "
        "(about every 2 s) and keeps a note up to date with its answer. Use it for live things: a score in a game "
        "on camera or on screen, a timer, a build or download finishing, a value that changes. First draw the "
        "note (draw), then call watch with that note's id. The helper only looks; it never clicks.",
        "parameters": {"type": "object", "properties": {
            "question": {"type": "string", "description": "what to read each time, e.g. 'Who won the last round of rock-paper-scissors, and what is the score Ryan vs Luke?'"},
            "mark": {"type": "string", "description": "id of the note to keep updated"},
            "minutes": {"type": "number", "description": "how long to keep watching (default 3)"}},
            "required": ["question"]}}},
    {"type": "function", "function": {"name": "stop_watching", "description": "Stop a watch job (or all of them).",
        "parameters": {"type": "object", "properties": {"mark": {"type": "string"}}}}},
]
