"""Stand-ins for the macOS-only modules (perception, actions, vision) on other systems.

Layer 1 of the Windows port: chat, voice, memory, search, and opening apps and links
work; seeing and controlling the screen answers with a clear "not yet" instead of
crashing the core. Windows versions replace these one at a time.
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
import webbrowser
from types import SimpleNamespace

NOT_YET = "error: seeing and controlling the screen is not available on this system yet (Mac only for now)."


class Screen:
    app_name = ""
    window_title = ""

    def snapshot(self, screen_w: float = 0, screen_h: float = 0) -> str:
        return "(screen reading is not available on this system yet: answer from the conversation, or open apps and links)"

    def signature(self) -> tuple:
        return ()

    def activate(self) -> None:
        pass

    def get(self, ref):
        return None


def open_app(name: str) -> str:
    try:
        if sys.platform == "win32":
            # `start` resolves Start-menu names and registered apps ("notepad", "spotify:")
            subprocess.run(["cmd", "/c", "start", "", name], check=True, capture_output=True)
        else:
            subprocess.run(["xdg-open", name], check=True, capture_output=True)
        return f"opened {name}"
    except Exception:
        return f"error: could not open {name}"


def open_url(url: str) -> str:
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    webbrowser.open(url)
    return f"opened {url}"


def _not_yet(*_a, **_k) -> str:
    return NOT_YET


actions = SimpleNamespace(open_app=open_app, open_url=open_url, click=_not_yet, click_at=_not_yet,
                          drag=_not_yet, focus=_not_yet, press=_not_yet, scroll=_not_yet, type_text=_not_yet)


async def _look(*_a, **_k) -> str:
    return NOT_YET


class _NoScreenRecording(RuntimeError):
    pass


class _SecretOnScreen(RuntimeError):
    pass


vision = SimpleNamespace(look=_look, NoScreenRecording=_NoScreenRecording, SecretOnScreen=_SecretOnScreen, guard=None, _POINT=re.compile(r"\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)\)"))
