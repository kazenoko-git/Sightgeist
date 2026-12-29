"""A picture of the real site (site/public, served locally) for the discovery scene, as a
Windows visitor sees it, plus where its Download button is. Writes build/site.png, build/site.json.

    cd video && uv run --project ../core --with playwright python render/site_shot.py
"""
import asyncio, functools, http.server, json, threading
from pathlib import Path
from playwright.async_api import async_playwright

V = Path(__file__).resolve().parent.parent
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Q, directory=str(V.parent / "site" / "public")))
threading.Thread(target=srv.serve_forever, daemon=True).start()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome")
        ctx = await b.new_context(viewport={"width": 1536, "height": 744}, device_scale_factor=1.25,
                                  user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36")
        page = await ctx.new_page()
        await page.goto(f"http://127.0.0.1:{srv.server_address[1]}/index.html")
        await page.wait_for_timeout(1500)
        await page.evaluate("document.querySelectorAll('video').forEach(v => { v.pause(); v.currentTime = 0.5; })")
        await page.wait_for_timeout(500)
        await page.screenshot(path=str(V / "build" / "site.png"))
        box = await page.locator("#download").bounding_box()
        text = await page.locator("#download").inner_text()
        (V / "build" / "site.json").write_text(json.dumps({"download": box, "text": text}))
        print(box, text)
        await b.close()

asyncio.run(main())
