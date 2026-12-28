"""Do things on the screen: click, type, press keys, scroll, open apps.

Prefers Accessibility actions (AXPress, setting focus) because they hit the
exact element even if it moved; falls back to real mouse/keyboard events at
the element's centre.
"""

from __future__ import annotations

import subprocess
import sys
import time

from ApplicationServices import (
    AXUIElementCopyAttributeValue,
    AXUIElementCreateSystemWide,
    AXUIElementGetPid,
    AXUIElementPerformAction,
    AXUIElementSetAttributeValue,
    kAXErrorSuccess,
)
from Quartz import (
    CGEventCreateKeyboardEvent,
    CGEventCreateMouseEvent,
    CGEventCreateScrollWheelEvent,
    CGEventKeyboardSetUnicodeString,
    CGEventPost,
    CGEventSetFlags,
    kCGEventFlagMaskAlternate,
    kCGEventFlagMaskCommand,
    kCGEventFlagMaskControl,
    kCGEventFlagMaskShift,
    kCGEventLeftMouseDown,
    kCGEventLeftMouseDragged,
    kCGEventLeftMouseUp,
    kCGEventMouseMoved,
    kCGHIDEventTap,
    kCGMouseButtonLeft,
    kCGScrollEventUnitLine,
)

from .perception import Element

# macOS virtual key codes for keys the model may ask for
KEYS = {
    "return": 36, "enter": 36, "tab": 48, "space": 49, "delete": 51, "backspace": 51,
    "escape": 53, "esc": 53, "left": 123, "right": 124, "down": 125, "up": 126,
    "home": 115, "end": 119, "pageup": 116, "pagedown": 121, "forwarddelete": 117,
    **{c: k for c, k in zip("asdfhgzxcvbqweryt123465=97-80]ou[ip", [
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22,
        23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35])},
    "l": 37, "j": 38, "k": 40, "n": 45, "m": 46, ",": 43, ".": 47, "/": 44, ";": 41, "'": 39,
}
MODS = {
    "cmd": kCGEventFlagMaskCommand, "command": kCGEventFlagMaskCommand,
    "shift": kCGEventFlagMaskShift, "alt": kCGEventFlagMaskAlternate,
    "option": kCGEventFlagMaskAlternate, "ctrl": kCGEventFlagMaskControl,
    "control": kCGEventFlagMaskControl,
}


def _mouse(kind, x, y):
    CGEventPost(kCGHIDEventTap, CGEventCreateMouseEvent(None, kind, (x, y), kCGMouseButtonLeft))


def click_at(x: float, y: float) -> None:
    _mouse(kCGEventMouseMoved, x, y)
    time.sleep(0.03)
    _mouse(kCGEventLeftMouseDown, x, y)
    time.sleep(0.03)
    _mouse(kCGEventLeftMouseUp, x, y)


def drag(x1: float, y1: float, x2: float, y2: float, steps: int = 24) -> None:
    """Press at (x1, y1), glide to (x2, y2), release: like a hand, so web pages
    (chess boards, sliders, kanban cards) see a real drag, not a teleport."""
    _mouse(kCGEventMouseMoved, x1, y1)
    time.sleep(0.05)
    _mouse(kCGEventLeftMouseDown, x1, y1)
    time.sleep(0.08)  # many pages only start a drag after a short hold
    for i in range(1, steps + 1):
        t = i / steps
        _mouse(kCGEventLeftMouseDragged, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)
        time.sleep(0.012)
    time.sleep(0.05)
    _mouse(kCGEventLeftMouseUp, x2, y2)


def click(el: Element) -> str:
    """Press the element through Accessibility, or click its centre."""
    if el.role not in ("AXTextField", "AXTextArea", "AXSearchField", "AXComboBox"):
        if AXUIElementPerformAction(el.ref, "AXPress") == kAXErrorSuccess:
            return f"pressed #{el.id}"
    click_at(*el.center)
    return f"clicked #{el.id} at {tuple(int(v) for v in el.center)}"


def focus(el: Element) -> None:
    if AXUIElementSetAttributeValue(el.ref, "AXFocused", True) != kAXErrorSuccess:
        click_at(*el.center)
    time.sleep(0.05)


def type_text(text: str) -> str:
    """Type any Unicode text (Hindi, Tamil, emoji...) into the focused field."""
    for chunk in (text[i:i + 20] for i in range(0, len(text), 20)):
        for down in (True, False):
            ev = CGEventCreateKeyboardEvent(None, 0, down)
            CGEventKeyboardSetUnicodeString(ev, len(chunk), chunk)
            CGEventPost(kCGHIDEventTap, ev)
        time.sleep(0.01)
    return f"typed {len(text)} characters"


def press(combo: str) -> str:
    """Press a key combo like "cmd+t", "return", "cmd+shift+4"."""
    parts = [p.strip().lower() for p in combo.replace("-", "+").split("+") if p.strip()]
    flags, key = 0, None
    for p in parts:
        if p in MODS:
            flags |= MODS[p]
        else:
            key = p
    if key not in KEYS:
        return f"error: unknown key {key!r}"
    for down in (True, False):
        ev = CGEventCreateKeyboardEvent(None, KEYS[key], down)
        if flags:
            CGEventSetFlags(ev, flags)
        CGEventPost(kCGHIDEventTap, ev)
        time.sleep(0.02)
    return f"pressed {combo}"


def scroll(direction: str, amount: int = 5, at: tuple[float, float] | None = None) -> str:
    if at:
        _mouse(kCGEventMouseMoved, *at)
    dy = {"up": amount, "down": -amount}.get(direction, 0)
    dx = {"left": amount, "right": -amount}.get(direction, 0)
    CGEventPost(kCGHIDEventTap, CGEventCreateScrollWheelEvent(None, kCGScrollEventUnitLine, 2, dy, dx))
    return f"scrolled {direction}"


# What people call an app vs. its name on a Mac ("open the camera" -> Photo Booth).
MAC_NAMES = {"camera": "Photo Booth", "webcam": "Photo Booth", "settings": "System Settings",
             "system preferences": "System Settings", "app store": "App Store", "browser": "Safari",
             "files": "Finder", "file explorer": "Finder", "explorer": "Finder", "word": "Microsoft Word",
             "excel": "Microsoft Excel", "powerpoint": "Microsoft PowerPoint", "vscode": "Visual Studio Code",
             "vs code": "Visual Studio Code", "chrome": "Google Chrome", "teams": "Microsoft Teams"}


def open_app(name: str) -> str:
    if sys.platform == "darwin":
        name = MAC_NAMES.get(name.strip().lower().removeprefix("the ").removesuffix(" app"), name)
    r = subprocess.run(["open", "-a", name], capture_output=True, text=True)
    return f"opened {name}" if r.returncode == 0 else f"error: could not open {name}"


def open_url(url: str) -> str:
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    subprocess.run(["open", url])
    return f"opened {url}"


# ---- raw key and button events, for burst playback (chords: several keys down at once) ----

def front_pid() -> int | None:
    """The app that gets the keyboard right now (safe off the main thread). None = can't tell."""
    err, app = AXUIElementCopyAttributeValue(AXUIElementCreateSystemWide(), "AXFocusedApplication", None)
    if err != kAXErrorSuccess or app is None:
        return None
    err, pid = AXUIElementGetPid(app, None)
    return pid if err == kAXErrorSuccess else None


def key_event(key: str, down: bool) -> bool:
    if key not in KEYS:
        return False
    ev = CGEventCreateKeyboardEvent(None, KEYS[key], down)
    CGEventSetFlags(ev, 0)  # arrows come marked as Fn; fast Fn taps open the emoji picker
    CGEventPost(kCGHIDEventTap, ev)
    return True


def button_event(x: float, y: float, down: bool) -> None:
    if down:
        _mouse(kCGEventMouseMoved, x, y)
    _mouse(kCGEventLeftMouseDown if down else kCGEventLeftMouseUp, x, y)
