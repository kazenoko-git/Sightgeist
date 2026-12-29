"""Sightgeist's chess moves for the video, from its own engine (app/src/engine.ts: chess.js +
Stockfish 19 Lite, the same call chess_turn makes: 900 ms, skill 20). The child's moves are set
here; every Black move is the engine's answer. Needs the app's Vite on :1433.

    cd video && uv run --project ../core --with playwright python chess_moves.py
"""
import asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright

KID = ["e4", "Bc4", "Qh5", "Qxf7#", "Qf3", "Nc3", "d3", "Bg5", "Nd5", "Nxf6+", "Qxf6", "O-O-O", "h4"]

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(channel="chrome")
        page = await b.new_page()
        await page.goto("http://localhost:1433/")
        moves, log = [], []
        for want in KID:
            if len(log) >= 8: break
            ans = await page.evaluate("async (m) => (await import('/src/engine.ts')).ask({id:'x', moves:m, ms:900, skill:20})", moves + [want])
            if (ans.get("used") or []) != moves + [want]:
                continue  # not legal here: the child tries their next idea
            moves.append(want)
            if ans.get("over"):
                log.append({"white": want, "over": ans["over"]}); break
            best = ans["best"]
            moves.append(best["san"])
            log.append({"white": want, "black": best["san"], "from": best["from"], "to": best["to"], "eval": ans.get("eval")})
            print(want, best["san"], ans.get("eval"))
        fin = await page.evaluate("async (m) => (await import('/src/engine.ts')).ask({id:'y', moves:m, ms:300, skill:20})", moves)
        out = Path(__file__).parent / "out" / "chess" / "moves.json"
        out.write_text(json.dumps({"moves": moves, "turns": log, "fen": fin.get("fen")}, indent=1))
        print(moves, fin.get("fen"))
        await b.close()

asyncio.run(main())
