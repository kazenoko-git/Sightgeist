"""Real Sightgeist replies for the demo video's second cut: multi-turn, with a screen that
answers to clicks.

Same set-up as talk.py (a fresh core, its clicking and typing switched off and logged), with
three things the first runs lacked:
  - the screen text starts with the header the real Windows perception writes
    ("App: chrome — window: …"), and its elements can be found by id, so a click on one
    is a real, logged action instead of an "unknown element" error;
  - a click on an element listed in a scene's `on_click` swaps the screen to another page,
    the way the browser would (e.g. clicking the Docs tab brings the doc to the front);
  - a turn can be on a call (persistent mode, on_call), as the app sends call audio; and
    a reminder it sets can be fired and answered, as main.ts does ("say" the line in en-IN).

    cd video && SIGHTGEIST_STATE=$(mktemp -d) uv run --project ../core --with playwright python talk3.py <scene> [...]

Writes out/<scene>/: screen-N.png, events.json (every event, and every screen it saw),
reply-N.wav.
"""
from __future__ import annotations

import asyncio, base64, json, os, re, sys, time
from pathlib import Path
from types import SimpleNamespace

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "core" / "src"))
assert "SIGHTGEIST_STATE" in os.environ, "run with a fresh SIGHTGEIST_STATE"

from sightgeist_core import agent as A  # noqa: E402
from sightgeist_core import proactive  # noqa: E402
from sightgeist_core.sarvam import Sarvam  # noqa: E402
from sightgeist_core import perception, vision  # noqa: E402
perception.trusted = lambda prompt=False: True
SHOT = {"png": None}  # what look_closer sees: the scene page in front, never this Mac's screen


def page_capture(region, screen_size):
    import io
    from PIL import Image
    img = Image.open(SHOT["png"]).convert("RGB")
    if region:
        x, y, w, h = region
        img = img.crop((round(x), round(y), round(x + w), round(y + h)))
    img.thumbnail((vision.MAX_SIDE, vision.MAX_SIDE))
    x, y, w, _ = region or (0, 0, screen_size[0], screen_size[1])
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85)
    return base64.b64encode(buf.getvalue()).decode(), (x, y, w / img.width)


vision.capture = page_capture

SNAPSHOT_JS = (ROOT / "bench" / "harness" / "snapshot.js").read_text()
VIEW = {"width": 1536, "height": 816}  # a 1536x864 Windows screen minus the taskbar

# scene: page, app, turns [(request, mode, on_call)], language, on_click {label substring: page}, ring
SCENES = {
    "rohan3": dict(page="rohan-site.html", app="chrome", lang="hi-IN",
                   turns=[("तुम क्या-क्या कर सकते हो?", "cv", False),
                          ("मेरी Q3 रिपोर्ट में कुछ मदद कर सकते हो?", "cv", False),
                          # Hinglish: the tools regex only offers set_reminder on "remind…" (a Hindi-only
                          # "याद दिला देना" got no reminder tool in the first take, out/rohan3-take1)
                          ("4 बजे मुझे client को call करने का remind करा देना।", "cv", False)],
                   on_click={"Q3 Regional Sales Review": "rohan-doc.html"}, ring=True),
    # the piano, on a child's screen: everything real up to the key presses; the plan is kept
    "piano3": dict(page="blank.html", app="chrome", lang="en-IN", piano=True,
                   turns=[("Can you play the piano?", "cv", False), ("Vivaldi's Winter, please!", "cv", False)]),
    # the trailer's own opening: Sightgeist is asked to run it (third cut); the MIDI is the owner's file
    "piano5": dict(page="blank.html", app="chrome", lang="en-IN", piano=True,
                   turns=[("Check lights, camera, then play Vivaldi's Winter on the piano at 0.6x speed.", "cv", False)]),
    "piano4": dict(page="blank.html", app="chrome", lang="en-IN", piano=True,
                   # the file plays fast at its own tempo; the owner's own fix was asking for 0.6x
                   turns=[("Check lights, camera, then play Vivaldi's Winter on the piano.", "cv", False),
                          ("That's a bit fast. Play it again at 0.6x speed.", "cv", False)]),
    "ananya": dict(page="mail-bn.html", app="chrome", lang="bn-IN", turns=[("তুমি কী কী করতে পারো?", "cv", False)]),
    "aditya": dict(page="sheet-mr.html", app="chrome", lang="mr-IN", turns=[("तू काय काय करू शकतोस?", "cv", False)]),
    "student": dict(page="notes.html", app="chrome", lang="en-IN",
                    turns=[("I have my physics exam tomorrow and I don't get this derivation at all. Can you explain it?", "cv", False),
                           ("Can we do this on a call?", "cv", False),
                           ("Okay. But why does sin theta just become theta?", "persistent", True),
                           ("So the mass cancels out, and that's why it's not in the formula?", "persistent", True)]),
}


def parse(snap: str) -> dict:
    els = {}
    for line in snap.splitlines():
        m = re.match(r'#(\d+) (\S+) "(.*?)"(?: ="(.*?)")? \((-?\d+),(-?\d+),(\d+),(\d+)\)', line)
        if m:
            i, role, label, value, x, y, w, h = m.groups()
            x, y, w, h = map(float, (x, y, w, h))
            els[int(i)] = SimpleNamespace(id=int(i), role=role, label=label, value=value or "", x=x, y=y, w=w, h=h,
                                          center=(x + w / 2, y + h / 2), ref=None, ctx="", state="")
    return els


class PageScreen:
    """The agent's screen: a page's element list under the real perception's header."""
    def __init__(self, shots: dict, app: str, page: str, out: Path):
        self.shots, self.app_name, self.out = shots, app, out
        self.show(page)
    def show(self, page: str):
        self.page = page
        SHOT["png"] = str(self.out / f"screen-{page.removesuffix('.html')}.png")
        title, snap = self.shots[page]
        self.window_title = title
        body = snap.split("\n", 1)[1] if "\n" in snap else ""
        self.text = f'App: {self.app_name} — window: "{title}"\n' + body
        self.elements = parse(body)
    def snapshot(self, w=0, h=0): return self.text
    def signature(self): return (self.page, self.text[:200])
    def activate(self): pass
    def get(self, ref):
        try:
            return self.elements.get(int(str(ref).lstrip("#")))
        except ValueError:
            return None
    def page_text(self): return [self.text]


async def run(name: str, browser) -> None:
    sc = SCENES[name]
    out = HERE / "out" / name
    out.mkdir(parents=True, exist_ok=True)
    pages = {sc["page"], *sc.get("on_click", {}).values()}
    shots = {}
    for i, pg in enumerate(sorted(pages)):
        ctx = await browser.new_context(viewport=VIEW, device_scale_factor=1)
        page = await ctx.new_page()
        await page.goto((HERE / "pages" / pg).as_uri())
        snap = await page.evaluate(SNAPSHOT_JS)
        await page.screenshot(path=str(out / f"screen-{pg.removesuffix('.html')}.png"))
        shots[pg] = (await page.title(), snap)
        await ctx.close()

    log: list = []
    screen = PageScreen(shots, sc["app"], sc["page"], out)
    seen_pages = [sc["page"]]

    def stub(nm):
        def f(*a, **k):
            log.append({"action": nm, "args": [str(getattr(x, "label", x))[:120] for x in a], "t": round(time.time(), 2)})
            if nm == "click" and a:
                for key, pg in sc.get("on_click", {}).items():
                    if key in (getattr(a[0], "label", "") or ""):
                        screen.show(pg)
                        seen_pages.append(pg)
                        log[-1]["screen_now"] = pg
            return "done"
        return f
    A.actions = SimpleNamespace(**{n: stub(n) for n in [
        "click_at", "drag", "click", "focus", "type_text", "press", "scroll", "open_app", "open_url",
        "front_pid", "key_event", "button_event", "_mouse"]})
    agent = A.Agent(Sarvam())
    agent.screen = screen
    agent.screen_size = (VIEW["width"], VIEW["height"])

    played: dict = {}
    if sc.get("piano"):
        from sightgeist_core import burst
        async def yes(*a, **k): return "front"
        async def front(*a, **k): return True
        agent._open_tab, agent._front_is = yes, front
        def keep(timeline, act, stop):
            played["timeline"] = timeline
            played.setdefault("runs", []).append(round(timeline[-1][0], 2))
            return f"played {sum(1 for e in timeline if e[3])} presses in {timeline[-1][0]:.1f} s (finished 0 ms late)"
        burst.play = keep
        from sightgeist_core import midi
        _local = midi.local
        def local(name):  # which file the plan came from, for the record
            f = _local(name)
            played.setdefault("sources", []).append([name, str(f) if f else None])
            return f
        midi.local = local

    events: list = []
    n = 0
    t0 = time.time()

    async def emit(e: dict) -> None:
        nonlocal n
        if e.get("type") == "speak" and e.get("audio"):
            n += 1
            (out / f"reply-{n}.wav").write_bytes(base64.b64decode(e["audio"]))
            e = {**e, "audio": f"reply-{n}.wav"}
        events.append({**e, "t": round(time.time() - t0, 2), "screen": screen.page})

    for text, mode, call in sc["turns"]:
        events.append({"type": "turn", "request": text, "mode": mode, "call": call, "t": round(time.time() - t0, 2)})
        agent.on_call = call
        await agent.turn(text, mode, emit, spoken=True, language=sc["lang"], screen=screen.text, speak=True)

    if sc.get("ring"):  # the reminder's time comes (moved to now); answered as main.ts does
        st = proactive._state()
        for r in st.get("reminders", []):
            r["at"] = time.time() - 1
        proactive._save(st)
        nudges: list = []
        async def got(e): nudges.append(e); events.append({**e, "t": round(time.time() - t0, 2)})
        await proactive.due(got)
        for e in nudges:
            if e.get("urgent"):
                title = re.sub(r"^\W+\s*", "", e["title"])
                line = f"{title}. {e['text']}" if e.get("text") else title
                events.append({"type": "answered", "line": line})
                await agent.speak(line[:600], "en-IN", emit)

    if played:
        (out / "timeline.json").write_text(json.dumps(played.get("timeline", [])))
        (out / "sources.json").write_text(json.dumps({"files": played.get("sources", []), "run_lengths_s": played.get("runs", [])}, indent=1))
    (out / "events.json").write_text(json.dumps({"requests": [t[0] for t in sc["turns"]], "language": sc["lang"], "events": events,
                                                 "blocked_actions": log, "screens": seen_pages}, ensure_ascii=False, indent=1))
    print(f"== {name}: {n} clips, {len(log)} blocked actions, screens {seen_pages}")
    for e in events:
        if e.get("type") in ("reply", "turn", "answered", "nudge", "draw", "cursor"):
            print("   ", e["type"], json.dumps(e.get("text") or e.get("request") or e.get("line") or e.get("label") or e.get("mark", {}).get("text"), ensure_ascii=False)[:500])
    for a in log:
        print("    action", a)


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome")
        for name in sys.argv[1:]:
            try:
                await run(name, browser)
            except Exception as e:  # noqa: BLE001
                import traceback; traceback.print_exc()
                print(f"== {name}: failed: {type(e).__name__}: {e}")
        await browser.close()

asyncio.run(main())
