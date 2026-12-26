"""Reads the app the user is working in through Windows UI Automation: the same Screen
and Element as perception.py on macOS, so the agent sees one format on both systems.

UI Automation gives physical pixels; they are divided by the display scale so the agent
gets logical points, like everywhere else.
"""
from __future__ import annotations

import ctypes
import logging
import threading
import time
from dataclasses import dataclass

from concurrent.futures import ThreadPoolExecutor

import uiautomation as auto

from .actions_win import scale

log = logging.getLogger(__name__)
user32 = ctypes.windll.user32

CLICKABLE = {"Button", "Hyperlink", "MenuItem", "CheckBox", "RadioButton", "TabItem", "ListItem",
             "TreeItem", "SplitButton", "DataItem", "MenuBar"}
EDITABLE = {"Edit", "ComboBox", "Slider", "Document", "Spinner"}
TEXTUAL = {"Text", "Header", "HeaderItem", "Image"}

MAX_ELEMENTS = 160
MAX_DEPTH = 40
MAX_NODES = 4000
OWN = {"sightgeist.exe", "sightgeist-core.exe"}


@dataclass
class Element:
    id: int
    role: str
    label: str
    value: str
    x: float
    y: float
    w: float
    h: float
    ref: object  # the UI Automation control, for Invoke/SetFocus

    @property
    def center(self) -> tuple[float, float]:
        return self.x + self.w / 2, self.y + self.h / 2

    def line(self) -> str:
        text = self.label or self.value
        val = f' ="{self.value[:40]}"' if self.value and self.label else ""
        return f'#{self.id} {self.role.lower()} "{text[:70]}"{val} ({int(self.x)},{int(self.y)},{int(self.w)},{int(self.h)})'


def _process_name(hwnd) -> str:
    pid = ctypes.c_ulong()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    h = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid.value)  # QUERY_LIMITED_INFORMATION
    if not h:
        return ""
    buf, size = ctypes.create_unicode_buffer(512), ctypes.c_ulong(512)
    ok = ctypes.windll.kernel32.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(size))
    ctypes.windll.kernel32.CloseHandle(h)
    return buf.value.rsplit("\\", 1)[-1].lower() if ok else ""


# UI Automation is COM: its objects only work on the thread that made them. Every call
# (reading, Invoke, SetFocus) goes through this one long-lived thread.
def _init_thread() -> None:
    import comtypes
    comtypes.CoInitialize()  # once, for the thread's whole life (never uninitialised)


_uia = ThreadPoolExecutor(max_workers=1, thread_name_prefix="uia", initializer=_init_thread)


def run_uia(fn, *args):
    return _uia.submit(fn, *args).result()


# The pill takes focus while the user types, so remember the last window that was NOT ours.
_last = {"hwnd": None}


def start_front_tracking() -> None:
    def loop():
        while True:
            hwnd = user32.GetForegroundWindow()
            if hwnd and _process_name(hwnd) not in OWN:
                _last["hwnd"] = hwnd
            time.sleep(0.3)
    threading.Thread(target=loop, daemon=True).start()


def _title(hwnd) -> str:
    buf = ctypes.create_unicode_buffer(512)
    user32.GetWindowTextW(hwnd, buf, 512)
    return buf.value


def other_apps(exclude: str = "") -> list[str]:
    names: list[str] = []

    @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
    def each(hwnd, _):
        if user32.IsWindowVisible(hwnd) and _title(hwnd):
            n = _process_name(hwnd).removesuffix(".exe")
            if n and n + ".exe" not in OWN and n != exclude and n not in names and n not in ("explorer", "textinputhost"):
                names.append(n)
        return True
    user32.EnumWindows(each, 0)
    return names[:12]


class Screen:
    def __init__(self) -> None:
        self.elements: dict[int, Element] = {}
        self.app_name = ""
        self.window_title = ""
        self.hwnd = None
        self.taken_at = 0.0

    def snapshot(self, screen_w: float = 99999, screen_h: float = 99999) -> str:
        return run_uia(self._snapshot, screen_w, screen_h)

    def _snapshot(self, screen_w, screen_h) -> str:
        hwnd = _last["hwnd"] or user32.GetForegroundWindow()
        if not hwnd:
            return "(no app in front)"
        self.hwnd = hwnd
        self.app_name = _process_name(hwnd).removesuffix(".exe") or "?"
        self.window_title = _title(hwnd)
        s = scale()
        found: list[Element] = []
        seen = 0
        start = time.perf_counter()

        def walk(ctrl, depth: int) -> None:
            nonlocal seen
            if depth > MAX_DEPTH or seen > MAX_NODES or len(found) >= MAX_ELEMENTS:
                return
            seen += 1
            role = ctrl.ControlTypeName.removesuffix("Control")
            if role in CLICKABLE or role in EDITABLE or role in TEXTUAL:
                r = ctrl.BoundingRectangle
                x, y, w, h = r.left / s, r.top / s, (r.right - r.left) / s, (r.bottom - r.top) / s
                if w >= 4 and h >= 4 and x + w > 0 and y + h > 0 and x < screen_w and y < screen_h \
                        and not ctrl.IsOffscreen:
                    label = (ctrl.Name or "").strip().replace("\n", " ")
                    value = ""
                    if role in EDITABLE:
                        try:
                            value = (ctrl.GetValuePattern().Value or "").strip().replace("\n", " ")[:200]
                        except Exception:
                            pass
                    if label or value or role in CLICKABLE:
                        found.append(Element(len(found) + 1, role, label, value, x, y, w, h, ref=ctrl))
            try:
                for child in ctrl.GetChildren():
                    walk(child, depth + 1)
            except Exception:
                pass

        walk(auto.ControlFromHandle(hwnd), 0)
        self.elements = {e.id: e for e in found}
        self.taken_at = time.time()
        log.info("snapshot %s: %d elements from %d nodes in %.0f ms",
                 self.app_name, len(found), seen, (time.perf_counter() - start) * 1000)

        focus_line = ""
        try:
            f = auto.GetFocusedControl()
            hit = next((e for e in found if f and e.ref == f), None)
            if hit:
                focus_line = f"\nFocused (typing goes here): #{hit.id}"
        except Exception:
            pass
        head = f'App: {self.app_name} — window: "{self.window_title}"{focus_line}'
        others = other_apps(exclude=self.app_name)
        if others:
            head += "\nOther open apps (switch with open_app): " + ", ".join(others)
        if not found:
            return head + "\n(no readable elements: this app may not support UI Automation)"
        return head + "\n" + "\n".join(e.line() for e in found)

    def signature(self) -> tuple:
        """Cheap fingerprint (window, title, focused control) to notice when nothing changed."""
        hwnd = _last["hwnd"] or user32.GetForegroundWindow()
        def focused():
            f = auto.GetFocusedControl()
            return (f.ControlTypeName, f.Name) if f else None
        try:
            fv = run_uia(focused)
        except Exception:
            fv = None
        return (hwnd, _title(hwnd), fv)

    def activate(self) -> None:
        """Bring the app we read to the front, so keys go to it, not the pill."""
        if self.hwnd and user32.GetForegroundWindow() != self.hwnd:
            user32.keybd_event(0x12, 0, 0, 0)  # a tapped Alt lets SetForegroundWindow through
            user32.keybd_event(0x12, 0, 2, 0)
            user32.SetForegroundWindow(self.hwnd)
            time.sleep(0.15)

    def get(self, ref) -> Element | None:
        try:
            return self.elements.get(int(str(ref).lstrip("#")))
        except ValueError:
            return None
