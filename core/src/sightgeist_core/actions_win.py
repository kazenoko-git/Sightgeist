"""Mouse and keyboard on Windows, with the same functions as actions.py on macOS.

The agent works in logical points (what the page and overlay use). The process is made
DPI-aware so Windows does not silently rescale, and points are turned into physical
pixels here: at 125% display scaling, point (100, 100) is pixel (125, 125).
"""
from __future__ import annotations

import ctypes
import subprocess
import time
import webbrowser
from ctypes import wintypes

user32 = ctypes.windll.user32
try:  # per-monitor aware: coordinates are real pixels, nothing is virtualised
    user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
except Exception:
    pass


_logical = {"w": 0.0}  # the page's screen width in points, from the app's hello


def set_logical_width(w: float) -> None:
    _logical["w"] = float(w or 0)


def scale() -> float:
    """Physical pixels per logical point (1.25 at 125%): real screen width ÷ the page's
    width, the same ratio screenshots are cropped with, so clicks and looks agree."""
    if _logical["w"]:
        return user32.GetSystemMetrics(0) / _logical["w"]
    try:
        return user32.GetDpiForSystem() / 96
    except Exception:
        return 1.0


MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_WHEEL, MOUSEEVENTF_HWHEEL = 0x2, 0x4, 0x800, 0x1000
KEYEVENTF_KEYUP, KEYEVENTF_UNICODE = 0x2, 0x4
INPUT_KEYBOARD = 1


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong))]


class _U(ctypes.Union):
    _fields_ = [("ki", KEYBDINPUT), ("pad", ctypes.c_byte * 32)]


class INPUT(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("u", _U)]


def _move(x: float, y: float) -> None:
    s = scale()
    user32.SetCursorPos(round(x * s), round(y * s))


def click_at(x: float, y: float) -> None:
    _move(x, y)
    time.sleep(0.03)
    user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
    time.sleep(0.03)
    user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)


def drag(x1: float, y1: float, x2: float, y2: float, steps: int = 24) -> None:
    """Press, glide, release: pages see a real drag, not a teleport."""
    _move(x1, y1)
    time.sleep(0.05)
    user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
    time.sleep(0.08)
    for i in range(1, steps + 1):
        t = i / steps
        _move(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)
        time.sleep(0.012)
    time.sleep(0.05)
    user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)


def click(el) -> str:
    """Invoke the element through UI Automation if it supports it, else click its centre."""
    if el.role not in ("Edit", "ComboBox", "Document"):
        try:
            from .perception_win import run_uia
            run_uia(lambda: el.ref.GetInvokePattern().Invoke())
            return f"pressed #{el.id}"
        except Exception:
            pass
    click_at(*el.center)
    return f"clicked #{el.id} at {tuple(int(v) for v in el.center)}"


def focus(el) -> None:
    try:
        from .perception_win import run_uia
        run_uia(el.ref.SetFocus)
    except Exception:
        click_at(*el.center)
    time.sleep(0.05)


def _send(inputs: list[INPUT]) -> None:
    arr = (INPUT * len(inputs))(*inputs)
    user32.SendInput(len(inputs), arr, ctypes.sizeof(INPUT))


def type_text(text: str) -> str:
    """Type any Unicode text (Hindi, Tamil, emoji…) into the focused field."""
    for ch in text:
        units = ch.encode("utf-16-le")
        for i in range(0, len(units), 2):  # emoji are two UTF-16 units
            code = int.from_bytes(units[i:i + 2], "little")
            _send([INPUT(INPUT_KEYBOARD, _U(ki=KEYBDINPUT(0, code, KEYEVENTF_UNICODE, 0, None))),
                   INPUT(INPUT_KEYBOARD, _U(ki=KEYBDINPUT(0, code, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP, 0, None)))])
        time.sleep(0.002)
    return f"typed {len(text)} characters"


KEYS = {
    "return": 0x0D, "enter": 0x0D, "tab": 0x09, "space": 0x20, "delete": 0x08, "backspace": 0x08,
    "escape": 0x1B, "esc": 0x1B, "left": 0x25, "up": 0x26, "right": 0x27, "down": 0x28,
    "home": 0x24, "end": 0x23, "pageup": 0x21, "pagedown": 0x22, "forwarddelete": 0x2E,
    **{c: ord(c.upper()) for c in "abcdefghijklmnopqrstuvwxyz0123456789"},
    **{f"f{i}": 0x6F + i for i in range(1, 13)},
    ",": 0xBC, ".": 0xBE, "/": 0xBF, ";": 0xBA, "'": 0xDE, "-": 0xBD, "=": 0xBB, "[": 0xDB, "]": 0xDD,
}
# "cmd" from Mac habits means Ctrl here (cmd+t → ctrl+t); "win" is the Windows key
MODS = {"cmd": 0x11, "command": 0x11, "ctrl": 0x11, "control": 0x11, "shift": 0x10,
        "alt": 0x12, "option": 0x12, "win": 0x5B}


def press(combo: str) -> str:
    """Press a key combo like "ctrl+t", "return", "alt+f4" ("cmd" is read as Ctrl)."""
    parts = [p.strip().lower() for p in combo.replace("-", "+").split("+") if p.strip()]
    mods = [MODS[p] for p in parts if p in MODS]
    keys = [p for p in parts if p not in MODS]
    if len(keys) != 1 or keys[0] not in KEYS:
        return f"error: unknown key in {combo!r}"
    for m in mods:
        user32.keybd_event(m, 0, 0, 0)
    user32.keybd_event(KEYS[keys[0]], 0, 0, 0)
    time.sleep(0.02)
    user32.keybd_event(KEYS[keys[0]], 0, KEYEVENTF_KEYUP, 0)
    for m in reversed(mods):
        user32.keybd_event(m, 0, KEYEVENTF_KEYUP, 0)
    return f"pressed {combo}"


def scroll(direction: str, amount: int = 5, at: tuple[float, float] | None = None) -> str:
    if at:
        _move(*at)
    notch = 120 * amount
    if direction in ("up", "down"):
        user32.mouse_event(MOUSEEVENTF_WHEEL, 0, 0, notch if direction == "up" else -notch, 0)
    else:
        user32.mouse_event(MOUSEEVENTF_HWHEEL, 0, 0, notch if direction == "right" else -notch, 0)
    return f"scrolled {direction}"


def open_app(name: str) -> str:
    # `start` finds Start-menu apps and registered names ("notepad", "spotify", "ms-settings:")
    # No pipes: the app inherits them and `run` would wait until it is closed (Notepad hung the task).
    try:
        r = subprocess.run(["cmd", "/c", "start", "", name], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=15,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired:
        return f"opened {name}"
    return f"opened {name}" if r.returncode == 0 else f"error: could not open {name}"


def open_url(url: str) -> str:
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    webbrowser.open(url)
    return f"opened {url}"


# ---- raw key and button events, for burst playback (chords: several keys down at once) ----

def front_pid() -> int | None:
    """The app that gets the keyboard right now. None = can't tell."""
    hwnd = user32.GetForegroundWindow()
    if not hwnd:
        return None
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value or None


def key_event(key: str, down: bool) -> bool:
    if key not in KEYS:
        return False
    user32.keybd_event(KEYS[key], 0, 0 if down else KEYEVENTF_KEYUP, 0)
    return True


def button_event(x: float, y: float, down: bool) -> None:
    if down:
        _move(x, y)
    user32.mouse_event(MOUSEEVENTF_LEFTDOWN if down else MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
