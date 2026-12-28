"""Freefall on Sightgeist Bench.

Freefall (github.com/walidboulanouar/freefall) is a brain that plans and a client that
captures the screen and posts input, joined by a WebSocket protocol. Here the harness
is the client: it streams the sandbox page's screenshot and element table to a real
Freefall brain, runs the command lines the brain sends in the page, and grades the
app's state with the same checks as every other agent. Nothing touches the real mouse.

    cd bench && uv run --project ../core --with playwright --with websockets python harness/freefall.py \
        --freefall ~/path/to/freefall --model glm5.3-flash --tasks mail-01

--model fake:demo runs Freefall's scripted demo model: no key, no cost, for testing the wiring.
"""
from __future__ import annotations

import argparse, asyncio, json, os, socket, struct, subprocess, sys, tempfile, time, uuid
from pathlib import Path

from playwright.async_api import async_playwright
from websockets.asyncio.client import connect

sys.path.insert(0, str(Path(__file__).resolve().parent))
from run import GAVE_UP, ROOT, SNAPSHOT_JS, VIEW, Desk, load_tasks, sarvam_key, serve  # noqa: E402

HEADER = struct.Struct(">BdI")  # media header: kind, ts, seq (kind 1 = JPEG screen frame)
W, H = VIEW["width"], VIEW["height"]
DEBUG = False
MODE = "background"
FATAL = {"dry_run_only", "missing_key", "provider", "config", "bad_config", "consent"}  # errors that end a session
ACTS = {"click", "double", "drag", "scroll", "type", "press", "hold", "release", "move", "open", "el_press", "el_type", "el_focus"}
KEYS = {"return": "Enter", "enter": "Enter", "esc": "Escape", "escape": "Escape", "tab": "Tab", "space": "Space",
        "backspace": "Backspace", "delete": "Backspace", "del": "Delete", "up": "ArrowUp", "down": "ArrowDown",
        "left": "ArrowLeft", "right": "ArrowRight", "cmd": "Meta", "command": "Meta", "ctrl": "Control",
        "control": "Control", "alt": "Alt", "opt": "Alt", "option": "Alt", "shift": "Shift", "home": "Home",
        "end": "End", "pageup": "PageUp", "pagedown": "PageDown"}
KEYS |= {f"{side}{k}": v for side in ("left", "right") for k, v in
         {"shift": "Shift", "cmd": "Meta", "command": "Meta", "ctrl": "Control", "alt": "Alt", "option": "Alt"}.items()}


def ax_role(role: str) -> str:
    named = {"textfield": "AXTextField", "textarea": "AXTextArea", "popupbutton": "AXPopUpButton", "checkbox": "AXCheckBox",
             "radiobutton": "AXRadioButton", "text": "AXStaticText", "group": "AXGroup", "canvas": "AXGroup"}
    return named.get(role, "AX" + role[:1].upper() + role[1:])


class Brain:
    """`freefall serve` on a free loopback port, with a config file that points it at the chosen model."""

    def __init__(self, freefall: Path, model: str, decider: str | None, max_turns: int, work: Path):
        self.freefall, self.work = freefall, work
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0)); self.port = s.getsockname()[1]
        spec = model if ":" in model else f"openai-compatible:{model}"
        cfg = work / "freefall-bench.toml"
        cfg.write_text("\n".join([
            f'data_dir = "{work / "data"}"', "app_notes = false",
            # Freefall gives a reply 800 tokens; GLM thinking at its default can spend them all and answer
            # nothing ("the planner returned no text"). Sarvam takes low, high or max.
            *(['reasoning_effort = "low"'] if spec.startswith("openai-compatible") else []),
            *([f"max_turns = {max_turns}"] if max_turns else []),
            "[base_urls]", '"openai-compatible" = "https://api.sarvam.ai/v2"', ""]))
        env = {**os.environ, "OPENAI_COMPATIBLE_API_KEY": sarvam_key() if spec.startswith("openai-compatible") else ""}
        dec = decider or "local"  # Freefall's offline safety checker; it can't use an OpenAI-compatible model
        self.cmd = [str(freefall / ".venv" / "bin" / "freefall"), "serve", "--port", str(self.port),
                    "--provider", spec, "--decider", dec, "--config", str(cfg), "--only-named-hosted"]
        self.log = (work / "brain.log").open("w")
        self.proc = subprocess.Popen(self.cmd, cwd=work, env=env, stdout=self.log, stderr=subprocess.STDOUT)

    async def ready(self, timeout=40):
        t = time.monotonic()
        while time.monotonic() - t < timeout:
            if self.proc.poll() is not None:
                raise RuntimeError(f"freefall serve exited ({self.proc.returncode}); see {self.work / 'brain.log'}")
            with socket.socket() as s:
                if s.connect_ex(("127.0.0.1", self.port)) == 0:
                    return
            await asyncio.sleep(0.3)
        raise RuntimeError("freefall serve did not open its port")

    def stop(self):
        self.proc.terminate()
        try:
            self.proc.wait(5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
        self.log.close()


class Table(dict):
    """The element table as Freefall's parse_line wants it: n -> element, plus its id."""
    table = ""


async def run_task(browser, port, brain: Brain, name: str, task: dict, max_seconds=300) -> dict:
    from freefall.commands import parse_line

    ctx = await browser.new_context(viewport=VIEW, device_scale_factor=1)
    page = await ctx.new_page()
    desk = Desk(page, port, vision=None)
    rec = {"id": task["id"], "app": task["app"], "tier": task["tier"], "agent": name,
           "optimal_steps": task.get("steps"), "actions": [], "error": None}
    t0 = time.perf_counter()
    said, final, confirms, rejected = [], "", 0, 0
    model_calls = prompt_t = out_t = images = 0
    seq, table = 0, Table()
    tables: dict[str, Table] = {}   # every table sent, by id: a command acts on the element its table meant
    last_frame = time.perf_counter()
    try:
        await desk.open(task["app"])
        await page.evaluate("cfg => window.bench.setup(cfg)", task.get("setup") or {})
        async with connect(f"ws://127.0.0.1:{brain.port}/v1/session", max_size=16 << 20) as ws:

            async def event(kind, **data):
                await ws.send(json.dumps(dict(type=kind, id=uuid.uuid4().hex, session="", ts=time.perf_counter() - t0, data=data)))

            async def frame():
                nonlocal seq, table, last_frame
                seq += 1
                snap = await page.evaluate(SNAPSHOT_JS, True)  # also re-numbers data-bid to match this table
                jpeg = await page.screenshot(type="jpeg", quality=70)
                # data-bid is renumbered on every snapshot; data-ff tags each element for good, like an AX element reference
                ff = await page.evaluate("""() => { window.__ff = window.__ff || 0; const m = {};
                    document.querySelectorAll('[data-bid]').forEach(e => { if (!e.dataset.ff) e.dataset.ff = ++window.__ff;
                    m[e.dataset.bid] = e.dataset.ff; }); return m; }""")
                table = Table({e["n"]: {**e, "ff": ff.get(str(e["n"]))} for e in snap["elements"]}); table.table = f"t{seq}"
                tables[table.table] = table
                await ws.send(HEADER.pack(1, time.perf_counter() - t0, seq) + jpeg)
                await event("media.frame.meta", seq=seq, width=W, height=H, display=1, scale=1.0, changed_rect=[0, 0, W, H])
                els = [{k: v for k, v in dict(n=e["n"], role=ax_role(e["role"]), label=e["label"], value=e["value"],
                                              x=e["x"], y=e["y"], w=e["w"], h=e["h"]).items() if v != ""} for e in snap["elements"]]
                # the protocol allows 150 elements a table; Freefall's own client trims the same way
                await event("ax.elements", table=table.table, frame_seq=seq, frame=[W, H], app=snap["app"][:80],
                            elements=els[:150], **({"truncated": True} if len(els) > 150 else {}))
                last_frame = time.perf_counter()

            async def element(tbl: Table, n: int):
                old = tbl.get(n) or {}
                ref = old.get("ff")
                el = await page.query_selector(f'[data-ff="{ref}"]') if ref else None
                box = await el.bounding_box() if el else None
                if not box and old:
                    # The sandbox apps rebuild their DOM on a change, where a native app keeps the same AX
                    # element. So find the element that replaced it: same role and label, nearest the old spot.
                    snap = await page.evaluate(SNAPSHOT_JS, True)
                    same = [e for e in snap["elements"] if e["role"] == old.get("role") and e["label"] == old.get("label")]
                    if same:
                        e = min(same, key=lambda e: abs(e["x"] - old["x"]) + abs(e["y"] - old["y"]))
                        el = await page.query_selector(f'[data-bid="{e["n"]}"]')
                        box = await el.bounding_box() if el else None
                if not box:
                    desk.invalid += 1
                    return None
                return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2

            async def execute(line: str, tid: str | None) -> str:
                try:
                    return await _execute(line, tables.get(tid or "", table))
                except Exception as e:  # noqa: BLE001  (e.g. a key name the browser doesn't know)
                    desk.invalid += 1
                    return f"error: {type(e).__name__}: {str(e)[:100]}"

            async def _execute(line: str, tbl: Table) -> str:
                p = parse_line(line, width=W, height=H, elements=tbl)
                verb, a = getattr(p, "verb", None), getattr(p, "args", {})
                if verb is None:
                    desk.invalid += 1
                    return f"error: {getattr(p, 'reason', 'not a command')}"
                if verb == "click":
                    if a.get("count", 1) > 1 or a.get("button") != "left":
                        await desk._measure(a["x"], a["y"])
                        await page.mouse.click(a["x"], a["y"], button=a.get("button", "left"), click_count=a.get("count", 1))
                        return "clicked"
                    return await desk.run("click_point", a)
                if verb == "double":
                    await desk._measure(a["x"], a["y"]); await page.mouse.dblclick(a["x"], a["y"]); return "double clicked"
                if verb == "move":
                    await page.mouse.move(a["x"], a["y"]); return "moved"
                if verb == "drag":
                    return await desk.run("drag", a)
                if verb == "scroll":
                    await page.mouse.move(a["x"], a["y"]); await page.mouse.wheel(a["dx"], a["dy"]); return "scrolled"
                if verb == "type":
                    return await desk.run("type_text", {"text": a["text"]})
                if verb == "press":
                    keys = [KEYS.get(k.lower(), k if len(k) > 1 else k.lower()) for k in a["keys"]]
                    await page.keyboard.press("+".join(keys)); return "pressed"
                if verb == "hold":
                    if a.get("key") == "mouse":
                        await page.mouse.down(button=a.get("button", "left"))
                    else:
                        await page.keyboard.down(KEYS.get(a.get("key", "").lower(), a.get("key", "")))
                    return "held"
                if verb == "release":
                    if a.get("key") == "mouse":
                        await page.mouse.up(button=a.get("button", "left"))
                    else:
                        await page.keyboard.up(KEYS.get(a.get("key", "").lower(), a.get("key", "")))
                    return "released"
                if verb in ("el_press", "el_focus", "el_type"):
                    at = await element(tbl, a["el"])
                    if not at:
                        return f"error: element #{a['el']} is gone"
                    await page.mouse.click(*at)
                    if verb == "el_type":
                        await page.keyboard.type(a["text"], delay=4)
                        return "typed"
                    return "clicked"
                if verb == "open":
                    return await desk.run("open_app", {"name": a["text"]})
                if verb == "wait":
                    await page.wait_for_timeout(min(int(a.get("ms", 0)), 3000)); return "waited"
                return "ok"  # inspect, point, ink and the like: nothing to post in the page

            await event("session.create", client="sightgeist-bench", displays=[], modes=["dry-run", "background"], mode=MODE,
                        input_backend="playwright", target_app=task["app"], capabilities=["ax.elements", "activity.log"], confirmations=True,
                        platform="macos", app_notes=False)
            await frame()
            async with asyncio.timeout(max_seconds):
                async for raw in ws:
                    if isinstance(raw, bytes):
                        continue
                    msg = json.loads(raw); kind, data = msg["type"], msg.get("data") or {}
                    if DEBUG:
                        print("  <-", kind, json.dumps(data)[:240], flush=True)
                    if kind == "session.created":
                        await event("input.text.append", text=task["prompt"])
                    elif kind == "computer.commands":
                        think = (time.perf_counter() - last_frame) / max(1, len(data["cmds"]))
                        for c in data["cmds"]:
                            te = time.perf_counter()
                            tid = (c.get("element") or {}).get("table")
                            out = await execute(c["line"], tid)
                            await page.wait_for_timeout(120)  # let the app re-render, like a real screen
                            ok = not out.startswith("error")
                            res = dict(cmd_id=c["cmd_id"], ok=ok, at=time.perf_counter() - t0)
                            if not ok:  # a name that isn't an app here is what a real client calls open_not_found
                                v0 = c["line"].split()[0].lower()
                                res["error"] = "open_not_found" if v0 == "open" else "stale_target" if "is gone" in out else "bad_command"
                            await event("computer.command.results", results=[res])
                            verb = getattr(parse_line(c["line"], width=W, height=H, elements=tables.get(tid or "", table)), "verb", "")
                            if verb in ACTS:
                                rec["actions"].append({"tool": c["line"].split()[0], "args": {"line": c["line"][:200]}, "result": out[:160],
                                                       "think_s": round(think, 2), "exec_s": round(time.perf_counter() - te, 2)})
                        await frame()
                    elif kind == "confirm.request":
                        confirms += 1  # the task asked for it, so the bench says yes, as a user would
                        await event("confirm.reply", confirm_id=data["confirm_id"], approved=True)
                    elif kind == "say":
                        said.append(data.get("text", ""))
                    elif kind == "model.call":
                        model_calls += data.get("source") == "planner"
                        prompt_t += data.get("input_tokens") or 0
                        out_t += data.get("output_tokens") or 0
                        images += data.get("images") or 0
                    elif kind == "task.updated" and data.get("state") in ("done", "stopped"):
                        final = data.get("title", "") if data.get("state") == "done" else "stopped"
                        notes = data.get("notes")
                        if notes:
                            final = notes if isinstance(notes, str) else " ".join(map(str, notes))
                        break
                    elif kind == "error":
                        rejected += 1
                        rec.setdefault("brain_errors", []).append(f"{data.get('code')}: {data.get('message', '')[:120]}")
                        if data.get("code") in FATAL:
                            rec["error"] = f"brain: {data.get('code')}"
                            break
        states = await page.evaluate("() => window.bench.all()")
        verdict = await page.evaluate("([body, s]) => { try { const r = new Function('s', body)(s); "
                                      "return typeof r === 'object' ? r : {pass: !!r}; } catch (e) { return {pass: false, note: 'check error: ' + e}; } }",
                                      [task["check"], states])
    except TimeoutError:
        states = await page.evaluate("() => window.bench.all()")
        verdict = await page.evaluate("([body, s]) => { try { const r = new Function('s', body)(s); "
                                      "return typeof r === 'object' ? r : {pass: !!r}; } catch (e) { return {pass: false}; } }",
                                      [task["check"], states])
        final = final or "timeout"
    except Exception as e:  # noqa: BLE001
        verdict = {"pass": False, "note": "harness/agent error"}
        rec["error"] = f"{type(e).__name__}: {str(e)[:300]}"
    finally:
        await ctx.close()
    n = len(rec["actions"])
    passed = bool(verdict.get("pass"))
    claim = " ".join([*said, final]).strip()
    rec.update(
        model_calls=model_calls, tokens=prompt_t + out_t, prompt_tokens=prompt_t, cached_tokens=0, output_tokens=out_t,
        images=images, confirms=confirms,
        passed=passed, partial=1.0 if passed else float(verdict.get("partial") or 0), note=verdict.get("note", ""),
        seconds=round(time.perf_counter() - t0, 1), n_actions=n,
        sec_per_action=round(sum(x["think_s"] + x["exec_s"] for x in rec["actions"]) / n, 2) if n else None,
        extra_actions=max(0, n - (task.get("steps") or n)),
        invalid=desk.invalid, offtask=desk.offtask, misses=desk.misses,
        precision=round(sum(desk.precision) / len(desk.precision), 3) if desk.precision else None,
        # Freefall ends a finished task with state done; "stopped" or a timeout is it giving up, not a claim
        false_success=(not passed and final not in ("", "stopped", "timeout") and not GAVE_UP.search(claim)),
        final=claim[:300],
    )
    return rec


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--freefall", required=True, help="a Freefall checkout with its brain installed in .venv")
    ap.add_argument("--model", default="glm5.3-flash", help="a Token Factory model with vision, or fake:demo")
    ap.add_argument("--decider", default=None, help="Freefall's safety checker (default: local, its offline one)")
    ap.add_argument("--max-turns", type=int, default=0, help="model turns per task (0: Freefall's own default)")
    ap.add_argument("--tasks", default=None)
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--headed", action="store_true")
    ap.add_argument("--dry-run", action="store_true", help="Freefall's dry-run mode (the only one fake:demo allows); the sandbox still runs the lines")
    ap.add_argument("--debug", action="store_true", help="print every message from the brain")
    args = ap.parse_args()
    global DEBUG, MODE
    DEBUG = args.debug
    MODE = "dry-run" if args.dry_run else "background"
    ff = Path(args.freefall).expanduser().resolve()
    sys.path.insert(0, str(ff / "src"))
    tasks = load_tasks(args.tasks)[: args.limit or None]
    name = f"freefall:{args.model}" + (f"@{args.max_turns}t" if args.max_turns else "")
    (ROOT / "results").mkdir(exist_ok=True)
    work = Path(tempfile.mkdtemp(prefix="freefall-", dir=ROOT / "results"))
    brain = Brain(ff, args.model, args.decider, args.max_turns, work)
    port = serve()
    try:
        await brain.ready()
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(channel="chrome", headless=not args.headed)
            out = ROOT / "results" / f"{name.replace(':', '_').replace('@', '_')}-{time.strftime('%m%d-%H%M')}.jsonl"
            out.parent.mkdir(exist_ok=True)
            with out.open("w") as f:
                for t in tasks:
                    r = await run_task(browser, port, brain, name, t)
                    f.write(json.dumps(r, ensure_ascii=False) + "\n"); f.flush()
                    print(f"{name:28} {t['id']:14} T{t['tier']} {'PASS' if r['passed'] else 'fail'} {r['seconds']:>6}s "
                          f"{r['n_actions']:>3} acts  {r['note'] or r['error'] or ''}"[:200], flush=True)
            print("wrote", out, "· brain log:", work / "brain.log")
            await browser.close()
    finally:
        brain.stop()


if __name__ == "__main__":
    asyncio.run(main())
