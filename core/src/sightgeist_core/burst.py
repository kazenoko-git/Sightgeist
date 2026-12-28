"""Burst: play a timed list of key presses and clicks with millisecond timing.

An agent normally takes a second or more per action, since every step is a round trip to the
model. For things that need speed or rhythm (clicking many targets, a piano piece, a quick
known workflow), the model looks once, writes the whole sequence, and this plays it with no
model in the loop. Keys can overlap, so chords work: macOS and Windows have one cursor but
let many keys be down at once.

Each event: {"at": ms from start, "keys": ["c", "e", "g"] or "keys": "a", "hold": ms}
         or {"at": ms, "click": [x, y]}  (screen points)
"""

from __future__ import annotations

import threading
import time

MAX_EVENTS = 4000
MAX_MS = 10 * 60 * 1000  # ten minutes at most
DEFAULT_HOLD = 90  # ms a key stays down if no hold is given
CLICK_HOLD = 25


def plan(events: list, allowed_keys: set[str], screen: tuple[float, float],
         max_events: int = MAX_EVENTS) -> tuple[list, str | None]:
    """Turn events into a sorted timeline of (seconds, kind, arg, down). Returns (timeline, error)."""
    if not isinstance(events, list) or not events:
        return [], "error: give a non-empty list of events"
    if len(events) > max_events:
        return [], f"error: at most {max_events} events per burst"
    timeline = []
    w, h = screen
    for i, e in enumerate(events):
        if not isinstance(e, dict):
            return [], f"error: event {i} isn't an object"
        try:
            at = float(e.get("at", 0))
        except (TypeError, ValueError):
            return [], f"error: event {i} has a bad 'at'"
        if not 0 <= at <= MAX_MS:
            return [], f"error: event {i} is outside 0..{MAX_MS} ms"
        if "click" in e:
            try:
                x, y = (float(v) for v in e["click"])
            except (TypeError, ValueError):
                return [], f"error: event {i}: click needs [x, y]"
            if not (0 <= x <= w and 0 <= y <= h):
                return [], f"error: event {i}: click ({x:.0f}, {y:.0f}) is off the screen"
            timeline += [(at / 1000, "click", (x, y), True), ((at + CLICK_HOLD) / 1000, "click", (x, y), False)]
            continue
        keys = e.get("keys", e.get("key"))
        keys = [keys] if isinstance(keys, str) else keys
        if not keys or not isinstance(keys, list):
            return [], f"error: event {i} needs 'keys' or 'click'"
        try:
            hold = float(e.get("hold", DEFAULT_HOLD))
        except (TypeError, ValueError):
            hold = DEFAULT_HOLD
        hold = min(max(hold, 10), 10_000)
        for k in keys:
            k = str(k).lower()
            if k not in allowed_keys:
                return [], (f"error: event {i}: key {k!r} isn't allowed in a burst (plain keys only: letters, "
                            "digits, punctuation, space, arrows; no modifiers like cmd or ctrl)")
            timeline += [(at / 1000, "key", k, True), ((at + hold) / 1000, "key", k, False)]
    # ups before downs at the same instant, so a repeated note re-strikes cleanly
    timeline.sort(key=lambda t: (t[0], t[3]))
    return timeline, None


def play(timeline: list, act, stop: threading.Event) -> str:
    """Run the timeline against `act` (the platform's actions module). Stops early on `stop`,
    always releasing every key and button it pressed."""
    held: set[str] = set()
    button_down = None
    # The app the keys are for. If another app takes the keyboard (the user clicked Sightgeist's
    # bar to say "stop"), stop: the keys would be typed into it.
    front = getattr(act, "front_pid", lambda: None)
    target, checked = front(), 0.0
    start = time.perf_counter()
    done = 0
    try:
        for t, kind, arg, down in timeline:
            while True:
                now = time.perf_counter()
                left = start + t - now
                if stop.is_set():
                    return f"stopped after {done} of {len(timeline)} events"
                if target and now - checked > 0.1:
                    checked = now
                    if (pid := front()) and pid != target:
                        return (f"stopped after {done} of {len(timeline)} events: the user switched to another "
                                "window (maybe Sightgeist's bar, to talk), so the rest wasn't played")
                if left <= 0:
                    break
                # short naps (so a stop is noticed within 20 ms), then spin the last 5 ms
                time.sleep(min(left - 0.005, 0.02) if left > 0.006 else 0)
            if kind == "key":
                if act.key_event(arg, down):
                    (held.add if down else held.discard)(arg)
            else:
                act.button_event(arg[0], arg[1], down)
                button_down = arg if down else None
            done += 1
    finally:
        for k in list(held):
            act.key_event(k, False)
        if button_down:
            act.button_event(button_down[0], button_down[1], False)
    late = (time.perf_counter() - start) - (timeline[-1][0] if timeline else 0)
    return f"played {sum(1 for e in timeline if e[3])} presses in {timeline[-1][0]:.1f} s (finished {late * 1000:.0f} ms late)"


TOOL = {"type": "function", "function": {"name": "burst", "description":
    "Play a timed sequence of key presses and clicks with exact millisecond timing, with no pause to "
    "think between them. Use it when speed or rhythm matters and you already know every step: clicking "
    "many targets you've located, playing music on a keyboard-mapped piano (chords = several keys in one "
    "event), or a repetitive known workflow. Look at the screen first, then send the whole sequence in "
    "one call. Plain keys only (letters, digits, punctuation, space, arrows), no cmd/ctrl shortcuts; "
    "clicks are screen points from look_closer. Never use it to press a Send, Post, Buy or Delete button: those go through click, after the user says yes. Max 10 minutes. The user can stop it with Option+Esc.",
    "parameters": {"type": "object", "properties": {"events": {"type": "array", "description":
        'e.g. [{"at":0,"keys":"a","hold":200},{"at":250,"keys":["c","e","g"],"hold":400},{"at":700,"click":[512,340]}]',
        "items": {"type": "object", "properties": {
            "at": {"type": "number", "description": "ms from the start"},
            "keys": {"description": "one key, or a list pressed together (a chord)",
                     "anyOf": [{"type": "string"}, {"type": "array", "items": {"type": "string"}}]},
            "hold": {"type": "number", "description": "ms the keys stay down (default 90)"},
            "click": {"type": "array", "items": {"type": "number"}, "description": "[x, y] screen points"}},
            "required": ["at"]}}},
        "required": ["events"]}}}
