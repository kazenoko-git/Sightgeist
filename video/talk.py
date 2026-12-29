"""Real Sightgeist replies for the demo video.

A fresh core (empty memory, no watchers, no connectors) answers each scene's request. Its
screen is a clean page in a headless browser instead of this Mac's, and its clicking and
typing are switched off (logged, not done), so nothing on this computer is touched.

    cd video && SIGHTGEIST_STATE=$(mktemp -d) uv run --project ../core --with playwright python talk.py [scene ...]

Writes out/<scene>/: screen.png (what it "saw"), events.json (everything it sent the app),
reply-N.wav (its voice).
"""
from __future__ import annotations

import asyncio, base64, json, os, sys
from pathlib import Path
from types import SimpleNamespace

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "core" / "src"))
assert "SIGHTGEIST_STATE" in os.environ, "run with a fresh SIGHTGEIST_STATE"

from sightgeist_core import agent as A  # noqa: E402
from sightgeist_core.sarvam import Sarvam  # noqa: E402
from sightgeist_core import perception  # noqa: E402
perception.trusted = lambda prompt=False: True  # the scene's screen is readable; this process lacks Accessibility

SNAPSHOT_JS = (ROOT / "bench" / "harness" / "snapshot.js").read_text()
VIEW = {"width": 1512, "height": 982}

# id: (page, request, language, mode)
SCENES = {
    "rohan":   ("doc.html",   "तुम क्या-क्या कर सकते हो?", "hi-IN", "cv"),
    "meena":   ("code.html",  "நீ என்னென்ன செய்ய முடியும்?", "ta-IN", "cv"),
    "piano":   ("blank.html", "Can you play the piano?", "en-IN", "cv"),
    "chess":   ("chess.html", "Can you play chess with me? I'll be white.", "en-IN", "cv"),
    "teen":    ("blank.html", "I've been feeling really low lately. Can I just talk to you?", "en-IN", "persistent"),
    "remind":  ("inbox.html", "Remind me at 4 to call the client.", "en-IN", "cv"),
    "office":  ("inbox.html", "Keep an eye on my inbox and tell me if my manager Arjun emails.", "en-IN", "cv"),
}


class PageScreen:
    """The agent's screen: a snapshot taken from the scene page before the turn."""
    def __init__(self, text: str, app: str, title: str):
        self.text, self.app_name, self.window_title = text, app, title
    def snapshot(self, w=0, h=0): return self.text
    def signature(self): return (self.text[:200],)
    def activate(self): pass
    def get(self, ref): return None


def no_actions(log: list):
    def stub(name):
        def f(*a, **k):
            log.append({"action": name, "args": [str(x)[:120] for x in a]})
            return "done"
        return f
    return SimpleNamespace(**{n: stub(n) for n in [
        "click_at", "drag", "click", "focus", "type_text", "press", "scroll", "open_app", "open_url",
        "front_pid", "key_event", "button_event", "_mouse"]})


async def scene(name: str, browser) -> None:
    page_file, text, lang, mode = SCENES[name]
    out = HERE / "out" / name
    out.mkdir(parents=True, exist_ok=True)
    ctx = await browser.new_context(viewport=VIEW, device_scale_factor=2)
    page = await ctx.new_page()
    await page.goto((HERE / "pages" / page_file).as_uri())
    snap = await page.evaluate(SNAPSHOT_JS)
    await page.screenshot(path=str(out / "screen.png"))
    title = await page.title()
    await ctx.close()

    log: list = []
    A.actions = no_actions(log)
    agent = A.Agent(Sarvam())
    agent.screen = PageScreen(snap, "Browser", title)
    agent.screen_size = (VIEW["width"], VIEW["height"])
    events: list = []
    n = 0

    async def emit(e: dict) -> None:
        nonlocal n
        if e.get("type") == "speak" and e.get("audio"):
            n += 1
            (out / f"reply-{n}.wav").write_bytes(base64.b64decode(e["audio"]))
            e = {**e, "audio": f"reply-{n}.wav"}
        events.append(e)

    await agent.turn(text, mode, emit, spoken=True, language=lang, screen=snap, speak=True)
    (out / "events.json").write_text(json.dumps({"request": text, "language": lang, "mode": mode,
                                                 "events": events, "blocked_actions": log}, ensure_ascii=False, indent=1))
    replies = [e.get("text") for e in events if e.get("type") == "reply"]
    draws = [e for e in events if e.get("type") == "draw"]
    print(f"== {name}: {len(replies)} replies, {len(draws)} notes, {n} clips, {len(log)} blocked actions")
    for r in replies:
        print("   ", (r or "")[:400].replace("\n", " "))


async def main():
    names = sys.argv[1:] or list(SCENES)
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome")
        for name in names:
            try:
                await scene(name, browser)
            except Exception as e:  # noqa: BLE001
                print(f"== {name}: failed: {type(e).__name__}: {e}")
        await browser.close()

asyncio.run(main())
