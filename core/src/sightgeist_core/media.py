"""Media keys: play/pause, next, previous for whatever is playing (Resonance or YouTube in a
browser, Apple Music, Spotify's free app...), exactly like the keyboard's own media keys.
No sign-in. Mac and Windows."""

from __future__ import annotations

import sys

# macOS NX_KEYTYPE_* codes and Windows virtual keys
_MAC = {"play_pause": 16, "next": 17, "previous": 18}
_WIN = {"play_pause": 0xB3, "next": 0xB0, "previous": 0xB1}


def _mac(key: int) -> None:
    from AppKit import NSEvent  # noqa: PLC0415
    from Quartz import CGEventPost, kCGHIDEventTap  # noqa: PLC0415
    for flags, state in ((0xA00, 0xA), (0xB00, 0xB)):  # key down, key up
        ev = NSEvent.otherEventWithType_location_modifierFlags_timestamp_windowNumber_context_subtype_data1_data2_(
            14, (0, 0), flags, 0, 0, None, 8, (key << 16) | (state << 8), -1)
        CGEventPost(kCGHIDEventTap, ev.CGEvent())


def _win(vk: int) -> None:
    import ctypes  # noqa: PLC0415
    user32 = ctypes.windll.user32
    user32.keybd_event(vk, 0, 1, 0)      # KEYEVENTF_EXTENDEDKEY, down
    user32.keybd_event(vk, 0, 1 | 2, 0)  # up


def press(action: str) -> str:
    if action not in _MAC:
        return "error: action must be play_pause, next or previous"
    if sys.platform == "darwin":
        _mac(_MAC[action])
    elif sys.platform == "win32":
        _win(_WIN[action])
    else:
        return "error: media keys work on Mac and Windows only"
    return f"pressed the {action.replace('_', '/')} media key"


TOOL = {"type": "function", "function": {"name": "media_key",
    "description": "Press a media key for whatever is playing on this computer (any music or video player, "
                   "including ones in the browser). play_pause toggles; you can't tell which state results, "
                   "so don't claim it is now playing or paused.",
    "parameters": {"type": "object", "properties": {
        "action": {"type": "string", "enum": ["play_pause", "next", "previous"]}}, "required": ["action"]}}}
