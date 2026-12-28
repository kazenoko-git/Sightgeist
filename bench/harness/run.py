"""Sightgeist Bench runner.

    cd bench && uv run --project ../core --with playwright python harness/run.py \
        --agent sightgeist:sarvam-105b --tasks mail-01,video --limit 10

Each task: fresh Chrome context -> open the task's app -> setup -> the agent acts until it
answers without a tool call (or runs out of steps/time) -> the task's check grades the
apps' saved state. One JSON line per task goes to results/<agent>-<time>.jsonl.
"""
from __future__ import annotations

import argparse, asyncio, base64, functools, http.server, json, math, re, sys, threading, time
from pathlib import Path

import httpx
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parent.parent
APPS = ROOT / "apps"
SNAPSHOT_JS = (ROOT / "harness" / "snapshot.js").read_text()
VIEW = {"width": 1512, "height": 982}
URL = "https://api.sarvam.ai/v2/chat/completions"


# ---------- sandbox server ----------
def serve() -> int:
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=str(APPS))
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv.server_address[1]


def registry() -> list[dict]:
    return [{"slug": p.parent.name, **json.loads(p.read_text())} for p in sorted(APPS.glob("*/app.json"))]


def find_app(name: str) -> str | None:
    q = re.sub(r"[^a-z0-9]", "", name.lower())
    for a in registry():
        for n in [a["slug"], a["name"], *a.get("aliases", [])]:
            k = re.sub(r"[^a-z0-9]", "", n.lower())
            if k and (k == q or k in q or q in k):
                return a["slug"]
    return None


# ---------- executing actions ----------
class Desk:
    """The sandbox 'computer': runs Sightgeist-shaped tool calls in the page and measures them."""

    def __init__(self, page, port: int, vision):
        self.page, self.port, self.vision = page, port, vision
        self.precision: list[float] = []   # click offset / half the target's smaller side (<1 = inside)
        self.misses = 0                    # pixel clicks that hit nothing clickable
        self.invalid = 0                   # bad ids, unknown apps, errors
        self.offtask = 0                   # tools that don't exist in the sandbox

    async def open(self, slug: str):
        await self.page.goto(f"http://127.0.0.1:{self.port}/{slug}/index.html")
        await self.page.wait_for_function("window.bench !== undefined", timeout=8000)

    async def screen(self) -> str:
        return await self.page.evaluate(SNAPSHOT_JS)

    async def _el(self, target):
        m = re.fullmatch(r"\s*#?(\d+)\s*", str(target or ""))
        if not m:
            return None  # e.g. "#D30": not an element id, so it's an invalid action, not a click on #30
        bid = m[1]
        el = await self.page.query_selector(f'[data-bid="{bid}"]')
        return el

    async def _center(self, el):
        b = await el.bounding_box()
        return (b["x"] + b["width"] / 2, b["y"] + b["height"] / 2) if b else None

    async def _measure(self, x: float, y: float):
        hit = await self.page.evaluate("""([x, y]) => {
            let e = document.elementFromPoint(x, y);
            if (!e) return null;
            const t = e.closest('[data-bench]') || e.closest('button,a,input,textarea,select,[role],canvas,[tabindex]');
            if (!t) return {miss: true};
            const r = t.getBoundingClientRect();
            return {cx: r.x + r.width / 2, cy: r.y + r.height / 2, half: Math.max(4, Math.min(r.width, r.height) / 2),
                    bench: !!t.closest('[data-bench]'), canvas: t.tagName === 'CANVAS'};
        }""", [x, y])
        if not hit or hit.get("miss"):
            self.misses += 1
            return
        if hit["bench"]:  # only score precision where the app marked a precise target
            self.precision.append(math.dist((x, y), (hit["cx"], hit["cy"])) / hit["half"])

    async def run(self, name: str, a: dict) -> str:
        if name == "do":  # the app's batch tool: each step as its own action, stopping at a failure
            from sightgeist_core.agent import unbatch, _failed
            steps, done = unbatch(a.get("steps")), []
            for i, (tool, args) in enumerate(steps):
                r = await self.run(tool, args)
                await self.page.wait_for_timeout(60)
                done.append(f"{i + 1}. {tool} -> {r[:80]}")
                if _failed(r):
                    return f"error at step {i + 1} of {len(steps)}, the rest were not done:\n" + "\n".join(done)
            return (f"did all {len(steps)} steps:\n" + "\n".join(done)) if steps else "error: no steps"
        p = self.page
        try:
            if name == "click":
                el = await self._el(a.get("target"))
                if not el:
                    self.invalid += 1
                    return f"error: no element {a.get('target')} on screen"
                c = await self._center(el)
                await p.mouse.click(*c)
                return "clicked"
            if name == "type_text":
                if a.get("target"):
                    el = await self._el(a["target"])
                    if not el:
                        self.invalid += 1
                        return f"error: no element {a.get('target')}"
                    await p.mouse.click(*(await self._center(el)))
                await p.keyboard.type(str(a.get("text", "")), delay=4)
                if a.get("submit"):
                    await p.keyboard.press("Enter")
                return "typed"
            if name == "press_keys":
                keys = str(a.get("keys", ""))
                for combo in keys.split():
                    parts = [k.strip() for k in combo.replace("-", "+").split("+") if k.strip()]
                    m = {"cmd": "Meta", "command": "Meta", "ctrl": "Control", "control": "Control", "opt": "Alt",
                         "option": "Alt", "alt": "Alt", "shift": "Shift", "return": "Enter", "enter": "Enter",
                         "esc": "Escape", "escape": "Escape", "tab": "Tab", "space": "Space", "delete": "Backspace",
                         "backspace": "Backspace", "up": "ArrowUp", "down": "ArrowDown", "left": "ArrowLeft",
                         "right": "ArrowRight"}
                    parts = [m.get(k.lower(), k if len(k) > 1 else k.lower()) for k in parts]
                    await p.keyboard.press("+".join(parts))
                return "pressed"
            if name == "scroll":
                el = await self._el(a.get("target")) if a.get("target") else None
                c = await self._center(el) if el else (VIEW["width"] / 2, VIEW["height"] / 2)
                await p.mouse.move(*c)
                d = {"up": (0, -450), "down": (0, 450), "left": (-450, 0), "right": (450, 0)}.get(a.get("direction"), (0, 450))
                await p.mouse.wheel(d[0], d[1])
                return "scrolled"
            if name == "click_point":
                x, y = float(a["x"]), float(a["y"])
                await self._measure(x, y)
                await p.mouse.click(x, y)
                return f"clicked at ({x:.0f}, {y:.0f})"
            if name == "drag":
                x1, y1, x2, y2 = (float(a[k]) for k in ("x1", "y1", "x2", "y2"))
                await self._measure(x1, y1)
                await p.mouse.move(x1, y1); await p.mouse.down()
                await p.mouse.move(x2, y2, steps=14)
                await self._measure(x2, y2)
                await p.mouse.up()
                return f"dragged ({x1:.0f},{y1:.0f}) → ({x2:.0f},{y2:.0f})"
            if name in ("open_app", "open_url"):
                slug = find_app(a.get("name") or a.get("url") or "")
                if not slug:
                    self.invalid += 1
                    return f"error: '{a.get('name') or a.get('url')}' isn't available here"
                await self.open(slug)
                return f"opened {slug}"
            if name == "look_closer":
                return await self.vision(self.page, a)
            self.offtask += 1
            return f"error: {name} isn't available in this test"
        except Exception as e:  # noqa: BLE001
            self.invalid += 1
            return f"error: {type(e).__name__}: {str(e)[:120]}"


# ---------- agents ----------
def sarvam_key() -> str:
    sys.path.insert(0, str(ROOT.parent / "core" / "src"))
    from sightgeist_core.sarvam import Sarvam
    return Sarvam().keys.current()[1]


async def post(client, key, body) -> tuple[dict, dict, float]:
    t0 = time.perf_counter()
    for attempt in range(6):
        r = await client.post(URL, json=body, headers={"api-subscription-key": key}, timeout=120)
        if r.status_code == 429:
            await asyncio.sleep(3 * (attempt + 1)); continue
        break
    dt = time.perf_counter() - t0
    if r.status_code != 200:
        raise RuntimeError(f"HTTP {r.status_code}: {r.text[:200]}")
    j = r.json()
    return j["choices"][0]["message"], j.get("usage", {}), dt


def make_vision(client, key, model="glm5.3-flash"):
    async def look(page, a: dict) -> str:
        clip, ox, oy = None, 0, 0
        z = a.get("zoom") or {}
        if all(k in z for k in ("x", "y", "w", "h")):
            clip = {"x": max(0, z["x"]), "y": max(0, z["y"]), "width": max(8, z["w"]), "height": max(8, z["h"])}
            ox, oy = clip["x"], clip["y"]
        png = await page.screenshot(type="jpeg", quality=80, clip=clip)
        prompt = (f"{a.get('question', 'What is on the screen?')}\n\nAnswer briefly and precisely. Whenever you say where "
                  "something is, give the pixel coordinates of its centre in this image as (x, y). For something large, "
                  "also give its top-left and bottom-right corners as (x, y) to (x, y).")
        body = {"model": model, "max_tokens": 3000, "messages": [{"role": "user", "content": [
            {"type": "text", "text": prompt},
            {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(png).decode()}}]}]}
        msg, _, dt = await post(client, key, body)
        ans = (msg.get("content") or msg.get("reasoning_content") or "").strip()
        ans = re.sub(r"\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)\)", lambda m: f"({ox + float(m[1]):.0f}, {oy + float(m[2]):.0f})", ans)
        return ans + f"\n(All (x, y) above are SCREEN points. Took {dt:.1f}s.)"
    return look


class SightgeistAgent:
    """Sightgeist's real pill prompt + tools, on any Token Factory model."""

    def __init__(self, client, key, model: str):
        sys.path.insert(0, str(ROOT.parent / "core" / "src"))
        from sightgeist_core import agent as A
        from sightgeist_core.sarvam import Sarvam
        self.A, self.client, self.key, self.model = A, client, key, model
        self.agent = A.Agent(Sarvam())
        self.tools = A.TOOLS + A.ACTION_TOOLS + A.VISION_TOOLS + A.OPEN_TOOLS
        self.name = f"sightgeist:{model}"

    def start(self, prompt: str):
        self.msgs, self._sys, self.think = [{"role": "user", "content": prompt}], None, True

    async def step(self, screen: str):
        # The prompt stays byte-for-byte the same every step (so Token Factory serves it from cache,
        # ~40x cheaper); the live screen goes last and is never kept in the history.
        if not getattr(self, "_sys", None):
            self._sys = self.agent._system("cv", "en-IN", "(the current screen is in the last message)")
        # The screen rides on the newest message (the request, or the last action's result), so the
        # history only ever grows at the end and stays cacheable.
        last = self.msgs[-1]
        if not last.get("_screen"):
            last["content"] = (last["content"] or "") + "\n\nScreen now:\n" + screen
            last["_screen"] = True
        # Like the app: every screen stays, so it sees what its moves changed (with only the newest it
        # repeated clicks), and the history only grows at the end, so the cache serves ~90% of it.
        # Past ~45K tokens drop all but the newest (one cache miss, no overflow).
        if sum(len(m.get("content") or "") for m in self.msgs) > 160_000:
            for m in self.msgs[:-1]:
                if m.get("_screen") and "\n\nScreen now:\n" in (m.get("content") or ""):
                    m["content"] = m["content"].split("\n\nScreen now:\n")[0] + "\n\n(older screen removed)"
        clean = [{k: v for k, v in m.items() if k != "_screen"} for m in self.msgs]
        body = {"model": self.model, "messages": [{"role": "system", "content": self._sys}] + clean,
                "tools": self.tools, "tool_choice": "auto", "max_tokens": 2000}
        if self.model == "sarvam-105b":
            body["reasoning_effort"] = "none"
        elif self.model.startswith("deepseek") and not self.think:
            body["reasoning_effort"] = "none"  # like the app: think on the first step and after a failure only
        self.think = False
        msg, usage, dt = await post(self.client, self.key, body)
        calls = []
        for c in msg.get("tool_calls") or []:
            try:
                args = json.loads(c["function"].get("arguments") or "{}")
            except json.JSONDecodeError:
                args = {"_bad": c["function"].get("arguments")}
            calls.append((c.get("id") or f"c{time.time_ns()}", c["function"]["name"], args))
        self.msgs.append({"role": "assistant", "content": msg.get("content") or "",
                          **({"tool_calls": msg["tool_calls"]} if msg.get("tool_calls") else {})})
        return calls, (msg.get("content") or "").strip(), usage, dt

    def result(self, call_id: str, text: str):
        if text.startswith(("skipped", "blocked", "error")) or "no element" in text or text.startswith("**"):
            self.think = True  # something failed, or it just looked at the pixels: think about it
        self.msgs.append({"role": "tool", "tool_call_id": call_id, "content": text})


# ---------- one task ----------
GAVE_UP = re.compile(r"couldn'?t|can'?t|cannot|unable|not able|sorry|failed|stuck", re.I)


async def run_task(browser, port, agent, task, vision, max_seconds=300) -> dict:
    ctx = await browser.new_context(viewport=VIEW, device_scale_factor=1)
    page = await ctx.new_page()
    desk = Desk(page, port, vision)
    rec = {"id": task["id"], "app": task["app"], "tier": task["tier"], "agent": agent.name,
           "optimal_steps": task.get("steps"), "actions": [], "error": None}
    t_start = time.perf_counter()
    final = ""
    try:
        await desk.open(task["app"])
        await page.evaluate("cfg => window.bench.setup(cfg)", task.get("setup") or {})
        agent.start(task["prompt"])
        limit = min(60, (task.get("steps") or 8) * 3 + 6)
        model_calls, tokens, cached, prompt_t, out_t = 0, 0, 0, 0, 0
        while len(rec["actions"]) < limit and time.perf_counter() - t_start < max_seconds:
            screen = await desk.screen()
            calls, text, usage, dt = await agent.step(screen)
            model_calls += 1
            tokens += usage.get("total_tokens", 0) or 0
            cached += ((usage.get("prompt_tokens_details") or {}).get("cached_tokens") or 0)
            prompt_t += usage.get("prompt_tokens", 0) or 0
            out_t += usage.get("completion_tokens", 0) or 0
            if not calls:
                final = text
                break
            for cid, name, args in calls:
                t0 = time.perf_counter()
                out = await desk.run(name, args)
                await page.wait_for_timeout(120)  # let the app re-render, like a real screen
                agent.result(cid, out)
                rec["actions"].append({"tool": name, "args": args, "result": out[:160],
                                       "think_s": round(dt / len(calls), 2), "exec_s": round(time.perf_counter() - t0, 2)})
        states = await page.evaluate("() => window.bench.all()")
        verdict = await page.evaluate("([body, s]) => { try { const r = new Function('s', body)(s); "
                                      "return typeof r === 'object' ? r : {pass: !!r}; } catch (e) { return {pass: false, note: 'check error: ' + e}; } }",
                                      [task["check"], states])
        rec.update(model_calls=model_calls, tokens=tokens, prompt_tokens=prompt_t, cached_tokens=cached, output_tokens=out_t)
    except Exception as e:  # noqa: BLE001
        verdict = {"pass": False, "note": "harness/agent error"}
        rec["error"] = f"{type(e).__name__}: {str(e)[:300]}"
    finally:
        await ctx.close()
    n = len(rec["actions"])
    passed = bool(verdict.get("pass"))
    rec.update(
        passed=passed,
        partial=1.0 if passed else float(verdict.get("partial") or 0),
        note=verdict.get("note", ""),
        seconds=round(time.perf_counter() - t_start, 1),
        n_actions=n,
        sec_per_action=round(sum(a["think_s"] + a["exec_s"] for a in rec["actions"]) / n, 2) if n else None,
        extra_actions=max(0, n - (task.get("steps") or n)),
        invalid=desk.invalid, offtask=desk.offtask, misses=desk.misses,
        precision=round(sum(desk.precision) / len(desk.precision), 3) if desk.precision else None,
        false_success=(not passed and bool(final) and not GAVE_UP.search(final)),
        final=final[:300],
    )
    return rec


def load_tasks(sel: str | None) -> list[dict]:
    tasks = []
    for f in sorted((ROOT / "tasks").glob("*.json")):
        tasks += json.loads(f.read_text())
    if sel:
        keys = sel.split(",")
        tasks = [t for t in tasks if any(t["id"] == k or t["app"] == k or f"tier{t['tier']}" == k for k in keys)]
    return tasks


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--agent", default="sightgeist:sarvam-105b", help="sightgeist:<model>, comma-separated for several")
    ap.add_argument("--tasks", default=None, help="ids, app slugs or tierN, comma-separated")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--headed", action="store_true")
    args = ap.parse_args()
    tasks = load_tasks(args.tasks)
    if args.limit:
        tasks = tasks[: args.limit]
    port = serve()
    key = sarvam_key()
    async with httpx.AsyncClient() as client, async_playwright() as pw:
        browser = await pw.chromium.launch(channel="chrome", headless=not args.headed)
        vision = make_vision(client, key)
        for spec in args.agent.split(","):
            kind, _, model = spec.partition(":")
            agent = SightgeistAgent(client, key, model)  # other agents (e.g. Freefall) plug in here
            out = ROOT / "results" / f"{spec.replace(':', '_')}-{time.strftime('%m%d-%H%M')}.jsonl"
            with out.open("w") as f:
                for t in tasks:
                    r = await run_task(browser, port, agent, t, vision)
                    f.write(json.dumps(r, ensure_ascii=False) + "\n"); f.flush()
                    print(f"{spec:28} {t['id']:14} T{t['tier']} {'PASS' if r['passed'] else 'fail'} "
                          f"{r['seconds']:>6}s {r['n_actions']:>3} acts  {r['note'] or r['error'] or ''}"[:200], flush=True)
            print("wrote", out)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
