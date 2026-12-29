"""More real Sightgeist replies for the demo video: the scenes that need more than one turn.

Same set-up as talk.py (a fresh core, a clean page as its screen, clicking and typing switched
off), but one agent keeps talking across turns, so the second reply follows the first:

  piano2   "Can you play the piano?" then "Für Elise, please!": play_midi really finds and
           reads the piece and plans every key press; instead of pressing keys on this Mac,
           the plan is saved (out/piano2/timeline.json) and the video's piano plays it.
  teen2    the low-mood chat, then the call that follows it.
  ring     "Remind me at 4 to call the client", then the reminder fires (its time moved to
           now) and what Sightgeist says when you answer its call.

    cd video && SIGHTGEIST_STATE=$(mktemp -d) uv run --project ../core --with playwright python talk2.py [scene ...]
"""
from __future__ import annotations

import asyncio, base64, json, os, sys, time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "core" / "src"))
assert "SIGHTGEIST_STATE" in os.environ, "run with a fresh SIGHTGEIST_STATE"

from sightgeist_core import agent as A  # noqa: E402
from sightgeist_core import burst, proactive  # noqa: E402
from sightgeist_core.sarvam import Sarvam  # noqa: E402
from sightgeist_core import perception  # noqa: E402
perception.trusted = lambda prompt=False: True

SNAPSHOT_JS = (ROOT / "bench" / "harness" / "snapshot.js").read_text()
VIEW = {"width": 1512, "height": 982}

# id: (page, [(request, mode)], language)
SCENES = {
    "piano2": ("blank.html", [("Can you play the piano?", "cv"), ("Für Elise, please!", "cv")], "en-IN"),
    "teen2": ("blank.html", [("I've been feeling really low lately. Can I just talk to you?", "persistent"),
                             ("It's just school, and everything. I feel kind of alone.", "persistent")], "en-IN"),
    "ring": ("inbox.html", [("Remind me at 4 to call the client.", "cv")], "en-IN"),
}


class PageScreen:
    def __init__(self, text: str, app: str, title: str):
        self.text, self.app_name, self.window_title = text, app, title
        self.elements = {}
    def snapshot(self, w=0, h=0): return self.text
    def signature(self): return (self.text[:200],)
    def activate(self): pass
    def get(self, ref): return None
    def page_text(self): return [self.text]


def no_actions(log: list):
    from types import SimpleNamespace
    def stub(name):
        def f(*a, **k):
            log.append({"action": name, "args": [str(x)[:120] for x in a]})
            return "done"
        return f
    return SimpleNamespace(**{n: stub(n) for n in [
        "click_at", "drag", "click", "focus", "type_text", "press", "scroll", "open_app", "open_url",
        "front_pid", "key_event", "button_event", "_mouse"]})


async def scene(name: str, browser) -> None:
    page_file, turns, lang = SCENES[name]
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

    # The piano: everything real up to the key presses; the plan is kept instead of played.
    played: dict = {}
    async def yes(*a, **k): return "front"
    agent._open_tab = yes
    async def front(*a, **k): return True
    agent._front_is = front
    def keep(timeline, act, stop):
        played["timeline"] = timeline
        return f"played {sum(1 for e in timeline if e[3])} presses in {timeline[-1][0]:.1f} s (finished 0 ms late)"
    burst.play = keep

    events: list = []
    n = 0

    async def emit(e: dict) -> None:
        nonlocal n
        if e.get("type") == "speak" and e.get("audio"):
            n += 1
            (out / f"reply-{n}.wav").write_bytes(base64.b64decode(e["audio"]))
            e = {**e, "audio": f"reply-{n}.wav"}
        events.append({**e, "t": round(time.time(), 2)})

    requests = []
    for text, mode in turns:
        events.append({"type": "turn", "request": text, "mode": mode})
        requests.append(text)
        await agent.turn(text, mode, emit, spoken=True, language=lang, screen=snap, speak=True)

    if name == "ring":  # the reminder's time comes (moved to now), it rings, and you answer
        st = proactive._state()
        for r in st.get("reminders", []):
            r["at"] = time.time() - 1
        proactive._save(st)
        nudges: list = []
        async def got(e): nudges.append(e); events.append({**e, "t": round(time.time(), 2)})
        await proactive.due(got)
        for e in nudges:
            if e.get("urgent"):
                line = f"{e['title'].lstrip('⏰').strip()}. {e.get('text', '')}"
                events.append({"type": "answered", "line": line})
                await agent.speak(line, "en-IN", emit)

    if played:
        (out / "timeline.json").write_text(json.dumps(played["timeline"]))
    (out / "events.json").write_text(json.dumps({"requests": requests, "language": lang, "events": events,
                                                 "blocked_actions": log}, ensure_ascii=False, indent=1))
    print(f"== {name}: {n} clips, {len(log)} blocked actions, timeline: {len(played.get('timeline', []))}")
    for e in events:
        if e.get("type") in ("reply", "turn", "answered", "nudge") or (e.get("type") == "draw"):
            print("   ", e.get("type"), json.dumps(e.get("text") or e.get("request") or e.get("line") or e.get("mark", {}).get("text"), ensure_ascii=False)[:300])


async def main():
    names = sys.argv[1:] or list(SCENES)
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome")
        for name in names:
            try:
                await scene(name, browser)
            except Exception as e:  # noqa: BLE001
                import traceback; traceback.print_exc()
                print(f"== {name}: failed: {type(e).__name__}: {e}")
        await browser.close()

asyncio.run(main())
