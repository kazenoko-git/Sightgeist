"""See the screen without pixels: read the frontmost app through macOS Accessibility.

Every useful element (buttons, fields, links, text, ...) gets a short id like
#12 with its exact frame in logical screen pixels. The model reads a compact
text list and answers "click #12"; we already know where #12 is.

Needs screen-control permission for the app that runs the core. On macOS
27.3+ that is System Settings → Privacy & Security → System & App Protection
Override (the Accessibility pane only lists designated assistive apps, and
the prompt option no longer shows a dialog, so add the app with +).
"""

from __future__ import annotations

import logging
import os
import time
from dataclasses import dataclass

from AppKit import NSApplicationActivateIgnoringOtherApps, NSRunningApplication, NSWorkspace
from Quartz import CGWindowListCopyWindowInfo, kCGNullWindowID, kCGWindowListExcludeDesktopElements, kCGWindowListOptionOnScreenOnly
from CoreFoundation import CFEqual
from ApplicationServices import (
    AXIsProcessTrusted,
    AXIsProcessTrustedWithOptions,
    AXUIElementCopyAttributeValue,
    AXUIElementCreateApplication,
    AXValueGetValue,
    kAXErrorSuccess,
    kAXTrustedCheckOptionPrompt,
    kAXValueCGPointType,
    kAXValueCGSizeType,
)

log = logging.getLogger(__name__)

# Roles worth showing the model. Containers are walked but not listed.
CLICKABLE = {
    "AXButton", "AXLink", "AXMenuItem", "AXMenuBarItem", "AXCheckBox", "AXRadioButton",
    "AXPopUpButton", "AXMenuButton", "AXTab", "AXDisclosureTriangle", "AXCell", "AXRow",
    "AXSegmentedControl", "AXIncrementor", "AXColorWell", "AXDockItem",
}
EDITABLE = {"AXTextField", "AXTextArea", "AXSearchField", "AXComboBox", "AXSlider"}
TEXTUAL = {"AXStaticText", "AXHeading", "AXImage"}

MAX_ELEMENTS = 160   # keep the prompt small and fast
MAX_DEPTH = 40
MAX_NODES = 4000     # hard stop for huge trees (Electron apps, long web pages)
OWN_APPS = {"sightgeist", "Sightgeist"}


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
    ref: object  # the AXUIElement, for AX actions
    ctx: str = ""    # the heading it sits under, for buttons whose own label says little ("8", "Yes")
    state: str = ""  # checked / unchecked, for checkboxes and radio buttons

    @property
    def center(self) -> tuple[float, float]:
        return self.x + self.w / 2, self.y + self.h / 2

    def line(self) -> str:
        kind = self.role.removeprefix("AX").lower()
        text = self.label or self.value
        val = f' ="{self.value[:40]}"' if self.value and self.label else ""
        state = f" [{self.state}]" if self.state else ""
        ctx = f' under "{self.ctx[:50]}"' if self.ctx else ""
        return f'#{self.id} {kind} "{text[:70]}"{val}{state}{ctx} ({int(self.x)},{int(self.y)},{int(self.w)},{int(self.h)})'


def trusted(prompt: bool = False) -> bool:
    """Is the Accessibility permission granted? prompt=True shows the macOS dialog."""
    if prompt:
        return bool(AXIsProcessTrustedWithOptions({kAXTrustedCheckOptionPrompt: True}))
    return bool(AXIsProcessTrusted())


def _attr(el, name):
    err, value = AXUIElementCopyAttributeValue(el, name, None)
    return value if err == kAXErrorSuccess else None


def _frame(el) -> tuple[float, float, float, float] | None:
    pos, size = _attr(el, "AXPosition"), _attr(el, "AXSize")
    if pos is None or size is None:
        return None
    ok1, p = AXValueGetValue(pos, kAXValueCGPointType, None)
    ok2, s = AXValueGetValue(size, kAXValueCGSizeType, None)
    if not (ok1 and ok2):
        return None
    return p.x, p.y, s.width, s.height


def _text(v) -> str:
    if v is None:
        return ""
    s = str(v).strip().replace("\n", " ")
    return s[:200]


# The app the user was really using, as macOS (LaunchServices) sees it. Polled in
# the background because once you click the pill, Sightgeist is "in front".
# The window list alone got this wrong (it picked a Claude window over Télos).
_last_used: dict = {"pid": None}


def _poll_front() -> None:
    import re
    import subprocess
    while True:
        try:
            asn = subprocess.run(["lsappinfo", "front"], capture_output=True, text=True, timeout=2).stdout.strip()
            info = subprocess.run(["lsappinfo", "info", "-only", "pid", asn],
                                  capture_output=True, text=True, timeout=2).stdout
            m = re.search(r"pid\D*(\d+)", info)
            if m:
                app = NSRunningApplication.runningApplicationWithProcessIdentifier_(int(m.group(1)))
                if app is not None and (app.localizedName() or "") not in OWN_APPS and app.activationPolicy() == 0:
                    _last_used["pid"] = app.processIdentifier()
        except Exception:
            pass
        time.sleep(0.4)


def start_front_tracking() -> None:
    import threading
    threading.Thread(target=_poll_front, daemon=True, name="front-app").start()


def _find_web(window, budget: int = 400):
    """The page inside a browser window (its AXWebArea), found breadth-first, or None."""
    queue, n = [window], 0
    while queue and n < budget:
        el = queue.pop(0)
        n += 1
        if (_attr(el, "AXRole") or "") == "AXWebArea":
            return el
        queue.extend(_attr(el, "AXChildren") or [])
    return None


def frontmost_app():
    """The app the user is using, skipping Sightgeist itself."""
    pid = _last_used["pid"]
    if pid is not None:
        app = NSRunningApplication.runningApplicationWithProcessIdentifier_(pid)
        if app is not None and not app.isTerminated():
            return app
    return _frontmost_from_windows()


def _frontmost_from_windows():
    """The app the user is looking at, skipping Sightgeist itself.

    Uses the on-screen window list (ordered front to back) instead of
    NSWorkspace.frontmostApplication: when you type in the pill, Sightgeist is
    "frontmost", but the app you mean is the top window underneath it.
    """
    windows = CGWindowListCopyWindowInfo(
        kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID) or []
    for w in windows:
        if w.get("kCGWindowLayer", 1) != 0:  # 0 = normal app windows (not menu bar, dock, overlays)
            continue
        owner = w.get("kCGWindowOwnerName", "")
        if owner in OWN_APPS:
            continue
        app = NSRunningApplication.runningApplicationWithProcessIdentifier_(w.get("kCGWindowOwnerPID"))
        if app is not None and app.activationPolicy() == 0:
            return app
    return NSWorkspace.sharedWorkspace().frontmostApplication()


def other_apps(exclude: str = "") -> list[str]:
    """Names of other apps with windows on screen, front to back."""
    windows = CGWindowListCopyWindowInfo(
        kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID) or []
    names: list[str] = []
    for w in windows:
        name = w.get("kCGWindowOwnerName", "")
        if w.get("kCGWindowLayer", 1) == 0 and name and name not in OWN_APPS and name != exclude and name not in names:
            names.append(name)
    return names[:10]


class Screen:
    """The latest snapshot, so actions can find elements by id."""

    def __init__(self) -> None:
        self.elements: dict[int, Element] = {}
        self.app_name = ""
        self.window_title = ""
        self.taken_at = 0.0
        self.app = None  # NSRunningApplication of the last snapshot

    def snapshot(self, screen_w: float = 99999, screen_h: float = 99999) -> str:
        """Read the frontmost app and return the text the model sees."""
        if not trusted():
            self.elements = {}
            import sys as _sys
            who = ("Sightgeist" if getattr(_sys, "frozen", False)
                   else "the terminal app that started Sightgeist (Warp, Terminal...)")
            return ("(Screen access is OFF: Sightgeist needs the Accessibility permission to read and control "
                    f"apps. Tell the user, in one short line: open Settings → Get started in the chat, or turn on {who} "
                    "under System Settings → Privacy & Security → Accessibility, then restart Sightgeist.)")

        app = frontmost_app()
        if app is None:
            return "(no app in front)"
        self.app = app
        self.app_name = app.localizedName() or "?"
        root = AXUIElementCreateApplication(app.processIdentifier())
        window = _attr(root, "AXFocusedWindow") or _attr(root, "AXMainWindow")
        self.window_title = _text(_attr(window, "AXTitle")) if window is not None else ""

        found: list[Element] = []
        walk_limit = [MAX_ELEMENTS]
        seen = 0
        start = time.perf_counter()

        def visible(f):
            x, y, w, h = f
            return w >= 4 and h >= 4 and x + w > 0 and y + h > 0 and x < screen_w and y < screen_h

        heading = [""]  # the last real line of text read: what a short button belongs to

        def walk(el, depth: int, skip=None, inside: bool = False) -> None:
            nonlocal seen
            if depth > MAX_DEPTH or seen > MAX_NODES or len(found) >= min(MAX_ELEMENTS, walk_limit[0]):
                return
            seen += 1
            role = _attr(el, "AXRole") or ""
            if skip is not None and role == "AXWebArea" and CFEqual(el, skip):
                return  # already read first
            if role in CLICKABLE or role in EDITABLE or role in TEXTUAL:
                f = _frame(el)
                if f and visible(f):
                    label = _text(_attr(el, "AXTitle")) or _text(_attr(el, "AXDescription")) \
                        or _text(_attr(el, "AXLabel")) or _text(_attr(el, "AXHelp"))
                    value = _text(_attr(el, "AXValue")) if role in EDITABLE or role in TEXTUAL else ""
                    if role in TEXTUAL and inside:
                        pass  # a button's own text: the button already says it
                    elif role == "AXStaticText" and not value and not label:
                        pass
                    elif role in TEXTUAL and not (label or value):
                        pass
                    else:
                        state = ""
                        if role in ("AXCheckBox", "AXRadioButton"):
                            v = _attr(el, "AXValue")
                            state = "checked" if v in (1, True, "1") else "unchecked" if v in (0, False, "0") else ""
                        short = len((label or value).strip()) <= 3
                        ctx = heading[0] if role in CLICKABLE and short else ""
                        found.append(Element(len(found) + 1, role, label, value, *f, ref=el, ctx=ctx, state=state))
                    if role in TEXTUAL and not inside and len((label or value).strip()) > 3:
                        heading[0] = (label or value).strip()
            labelled = role in CLICKABLE and bool(_text(_attr(el, "AXTitle")) or _text(_attr(el, "AXDescription")))
            for child in _attr(el, "AXChildren") or []:
                walk(child, depth + 1, skip, inside or labelled)

        # the menu bar is useful too ("File", "Edit", ...), but only its top level
        menubar = _attr(root, "AXMenuBar")
        if window is not None:
            # A browser: the page comes first. Its own sidebar and toolbars (40 tabs in Zen or Arc)
            # would otherwise fill the element cap before a single field of the form you're on.
            web = _find_web(window)
            if web is not None:
                walk(web, 0)
            walk(window, 0, web)
        # Other windows of the same app too (a browser's little popup window, a dialog, a palette):
        # what the user points at is often in one of those, not the focused one.
        # Only small ones, and only a few elements each: full-size windows behind the front one just
        # flood the list (and shift every id) with things the user can't see.
        main = _frame(window) if window is not None else None
        self.window_frame = main
        main_area = (main[2] * main[3]) if main else 0
        for other in (_attr(root, "AXWindows") or [])[:6]:
            if window is not None and CFEqual(other, window):
                continue
            f = _frame(other)
            if not f or (main_area and f[2] * f[3] > 0.4 * main_area):
                continue
            cap = len(found) + 25
            before = len(found)
            walk_limit[0] = cap
            walk(other, 0)
            walk_limit[0] = MAX_ELEMENTS
            log.info("popup window: +%d elements", len(found) - before)
        if menubar is not None:
            for item in (_attr(menubar, "AXChildren") or [])[1:12]:
                f = _frame(item)
                if f and len(found) < MAX_ELEMENTS:
                    found.append(Element(len(found) + 1, "AXMenuBarItem", _text(_attr(item, "AXTitle")), "", *f, ref=item))

        # Which element has keyboard focus? Lets the model see that a click on a
        # field worked, instead of clicking it again and again.
        focused = _attr(root, "AXFocusedUIElement")
        focus_line = ""
        if focused is not None:
            hit = next((e for e in found if e.ref == focused), None)
            if hit:
                focus_line = f"\nFocused (typing goes here): #{hit.id}"
            else:
                role = _attr(focused, "AXRole") or ""
                if role in EDITABLE:
                    focus_line = f'\nFocused (typing goes here): {role.removeprefix("AX").lower()} ' \
                                 f'"{_text(_attr(focused, "AXTitle") or _attr(focused, "AXDescription"))}"'

        self.elements = {e.id: e for e in found}
        self.taken_at = time.time()
        log.info("snapshot %s: %d elements from %d nodes in %.0f ms",
                 self.app_name, len(found), seen, (time.perf_counter() - start) * 1000)

        head = f'App: {self.app_name} — window: "{self.window_title}"{focus_line}'
        others = other_apps(exclude=self.app_name)
        if others:
            head += "\nOther open apps (switch with open_app): " + ", ".join(others)
        if not found:
            return head + "\n(no readable elements: this app may not support Accessibility)"
        return head + "\n" + "\n".join(e.line() for e in found)

    def page_text(self, max_nodes: int = 6000) -> list[str]:
        """All text in the front window, in reading order, with no element cap and no visibility
        filter (a chess move list scrolled half out of view still counts). Read-only."""
        app = frontmost_app()
        if app is None or not trusted():
            return []
        root = AXUIElementCreateApplication(app.processIdentifier())
        window = _attr(root, "AXFocusedWindow") or _attr(root, "AXMainWindow")
        out: list[str] = []
        seen = 0

        def walk(el, depth: int) -> None:
            nonlocal seen
            if depth > 60 or seen > max_nodes:
                return
            seen += 1
            role = _attr(el, "AXRole") or ""
            if role in ("AXStaticText", "AXCell", "AXButton", "AXGroup", "AXLink"):
                t = _text(_attr(el, "AXValue")) or (_text(_attr(el, "AXTitle")) if role != "AXGroup" else "")
                if t:
                    out.append(t)
            for child in _attr(el, "AXChildren") or []:
                walk(child, depth + 1)
        if window is not None:
            walk(window, 0)
        return out

    def signature(self) -> tuple:
        """Cheap fingerprint of what the user sees: app, window title, focused element.

        Compared before/after an action to tell the model when nothing changed.
        """
        app = frontmost_app()
        if app is None or not trusted():
            return ()
        root = AXUIElementCreateApplication(app.processIdentifier())
        window = _attr(root, "AXFocusedWindow") or _attr(root, "AXMainWindow")
        focused = _attr(root, "AXFocusedUIElement")
        f = _frame(focused) if focused is not None else None
        return (app.localizedName(), _text(_attr(window, "AXTitle")) if window is not None else "",
                _attr(focused, "AXRole") if focused is not None else None,
                _text(_attr(focused, "AXValue")) if focused is not None else "",
                tuple(int(v) for v in f) if f else None)

    def activate(self) -> None:
        """Bring the app we are looking at to the front, so keystrokes go to it, not the pill."""
        if self.app is not None and not self.app.isActive():
            self.app.activateWithOptions_(NSApplicationActivateIgnoringOtherApps)
            time.sleep(0.15)

    def get(self, ref: str | int) -> Element | None:
        try:
            return self.elements.get(int(str(ref).lstrip("#")))
        except ValueError:
            return None


if __name__ == "__main__":  # quick manual check: uv run python -m sightgeist_core.perception
    logging.basicConfig(level=logging.INFO)
    print("trusted:", trusted(prompt=True), "pid", os.getpid())
    time.sleep(2)
    print(Screen().snapshot())
