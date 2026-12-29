"""Render scenes frame by frame: each frame is drawn by the scene's seek(t) in Chrome and
captured at 1920x1080, then piped into ffmpeg. Writes build/clips/<scene>.mp4 and
build/clips/<scene>.json (its length and audio cues, for mix.py).

    cd video && uv run --project ../core --with playwright python render/render.py rohan meena
    ... render.py rohan --still 3.5,8      # just a few frames, as build/stills/rohan-3.5.jpg
"""
from __future__ import annotations

import argparse, asyncio, functools, http.server, json, os, subprocess, threading, time
from pathlib import Path

from playwright.async_api import async_playwright

V = Path(__file__).resolve().parent.parent
ROOT = V.parent
FPS = 30


def serve() -> int:
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            super().end_headers()
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv.server_address[1]


async def render(browser, port: int, name: str, stills: list[float] | None, quality: int, nocap: bool = False):
    vert = name.endswith("_v")   # a vertical scene (1080x1920): scenes/<name>.js lays itself out for it
    ctx = await browser.new_context(viewport={"width": 864, "height": 1536} if vert else {"width": 1536, "height": 864}, device_scale_factor=1.25)
    page = await ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    await page.goto(f"http://127.0.0.1:{port}/video/render/player.html?scene={name}")
    info = await page.evaluate("init()")
    if nocap:  # the clean picture for YouTube: captions go in as .srt files instead
        await page.evaluate("document.body.classList.add('nocap')")
    if errors:
        print(name, "errors:", errors[:5])
    clips = V / "build" / ("clips-nocap" if nocap else "clips")
    clips.mkdir(parents=True, exist_ok=True)
    (clips / f"{name}.json").write_text(json.dumps(info, ensure_ascii=False, indent=1))
    if stills is not None:
        out = V / "build" / "stills"
        out.mkdir(parents=True, exist_ok=True)
        n = int(round(max(stills) * FPS)) + 1
        want = {int(round(s * FPS)) for s in stills}
        for i in range(n):  # every frame up to the last still, so eased things are where they'd be
            await page.evaluate(f"seek({i / FPS})")
            if i in want:
                await page.screenshot(path=str(out / f"{name}-{i / FPS:.1f}.jpg"), type="jpeg", quality=85)
        if os.environ.get("PROBE"): print(await page.evaluate("""() => allAnims().map(a => [a.animationName || a.transitionProperty || '?', Math.round(a.currentTime), a.effect?.getComputedTiming?.().progress, a.effect?.target?.className?.baseVal ?? a.effect?.target?.className])"""))
        await ctx.close()
        print(name, "stills done", errors[:3])
        return
    n = int(round(info["dur"] * FPS))
    ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg", "-i", "-",
                           "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", "-preset", "medium", "-r", str(FPS),
                           str(clips / f"{name}.mp4")], stdin=subprocess.PIPE)
    t0 = time.time()
    for i in range(n):
        await page.evaluate(f"seek({i / FPS})")
        ff.stdin.write(await page.screenshot(type="jpeg", quality=quality))
        if i % 150 == 0:
            print(f"{name}: {i}/{n} frames, {time.time() - t0:.0f}s", flush=True)
    ff.stdin.close()
    # every caption the scene showed, in its own seconds, for the .srt files (render/cut.py)
    (clips / f"{name}.caps.json").write_text(json.dumps(await page.evaluate("window.__caps || []"), ensure_ascii=False, indent=1))
    ff.wait()
    await ctx.close()
    print(f"{name}: done, {n} frames in {time.time() - t0:.0f}s", errors[:3], flush=True)


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scenes", nargs="+")
    ap.add_argument("--still", default=None)
    ap.add_argument("--quality", type=int, default=93)
    ap.add_argument("--jobs", type=int, default=3)
    ap.add_argument("--nocap", action="store_true", help="render without burned-in captions, into build/clips-nocap")
    a = ap.parse_args()
    stills = [float(x) for x in a.still.split(",")] if a.still else None
    port = serve()
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome", args=["--force-color-profile=srgb", "--hide-scrollbars"])
        sem = asyncio.Semaphore(a.jobs)
        async def one(s):
            async with sem:
                await render(browser, port, s, stills, a.quality, a.nocap)
        await asyncio.gather(*(one(s) for s in a.scenes))
        await browser.close()

asyncio.run(main())
