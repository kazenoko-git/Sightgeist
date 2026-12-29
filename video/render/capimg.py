"""Caption pictures for the vertical cut: each line as a transparent PNG, the same style as the
burned-in captions (lib2.js captions), larger, to overlay below the picture.

    used by render/cut.py vertical (needs playwright: uv run --project ../core --with playwright)
"""
from __future__ import annotations

import asyncio, html, json
from pathlib import Path

FONT = Path(__file__).resolve().parent.parent / "build" / "fonts" / "Inter-Variable.ttf"
PAGE = """<html><head><style>
@font-face { font-family: Inter; src: url('file://%s'); font-weight: 100 900; }
body { margin: 0; background: transparent; width: 1080px; }
#c { display: inline-block; max-width: 980px; padding: 10px 20px; text-align: center; position: relative; left: 50%%; transform: translateX(-50%%); }
.m { font: 700 46px/1.25 Inter, -apple-system, 'Kohinoor Devanagari', 'Tamil Sangam MN', 'Kohinoor Bangla', sans-serif;
  text-shadow: 0 0 3px #000, 0 0 3px #000, 0 0 4px #000, 0 0 6px rgba(0,0,0,.9), 0 3px 12px rgba(0,0,0,.6); }
.e { font: 600 24px/1.3 Inter, -apple-system, sans-serif; color: #d6d6dc; margin-top: 4px;
  text-shadow: 0 0 3px #000, 0 0 3px #000, 0 0 5px rgba(0,0,0,.9), 0 2px 8px rgba(0,0,0,.6); }
</style></head><body><div id="c"></div></body></html>"""


async def _render(rows, out: Path):
    from playwright.async_api import async_playwright
    out.mkdir(parents=True, exist_ok=True)
    paths = []
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome")
        page = await b.new_page(viewport={"width": 1080, "height": 400})
        await page.set_content(PAGE % FONT)
        for i, (s, e, text, en, sg) in enumerate(rows):
            inner = f'<div class="m" style="color:{"#ffa463" if sg else "#fff"}">{html.escape(text)}</div>' + (f'<div class="e">{html.escape(en)}</div>' if en else "")
            await page.evaluate("h => document.getElementById('c').innerHTML = h", inner)
            await page.evaluate("document.fonts.ready")
            f = out / f"{i:03d}.png"
            await page.locator("#c").screenshot(path=str(f), omit_background=True)
            paths.append(f)
        await b.close()
    return paths


def render_caps(rows, out: Path):
    return asyncio.run(_render(rows, out))
