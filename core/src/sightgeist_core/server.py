"""Local WebSocket server the Tauri app talks to (ws://127.0.0.1:8765/ws).

Client → core:
  {"type": "prompt", "text": "...", "mode": "cv" | "persistent", "speak": bool}
  {"type": "audio",  "audio": "<base64 wav>", "filename": "speech.wav", "mode": ..., "speak": bool}
  {"type": "hello",  "screen": [w, h]}        screen size in logical px
  {"type": "set_key", "key": "..."}             Sarvam key pasted on first launch (saved to ~/.sightgeist/.env)
  {"type": "closed", "id": "..."}             the user closed a mark
Core → client:
  {"type": "status", "state": "thinking" | "idle"}
  {"type": "transcript", "text": "...", "language": "hi-IN"}
  {"type": "reply", "text": "...", "after_tools": bool, "spoken": bool}
  {"type": "draw", "mark": {...}} | {"type": "update", "patch": {...}}
  {"type": "remove", "id": "..."} | {"type": "clear"}
  {"type": "speak", "audio": "<base64 wav>", "format": "wav"}
  {"type": "error", "message": "..."}
"""

from __future__ import annotations

import asyncio
import sys
import base64
import logging

import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

from .agent import Agent
from .config import HOST, PORT
from .sarvam import Sarvam

log = logging.getLogger("sightgeist")
app = FastAPI(title="Sightgeist core")
sarvam = Sarvam()
agent = Agent(sarvam)


@app.on_event("startup")
async def _simplify_memory() -> None:
    # keep long-term memory short, in the background (never delays the first answer)
    asyncio.create_task(agent.simplify())


@app.get("/health")
async def health() -> dict:
    return {"ok": True, "key": sarvam.keys.current()[0]}


@app.websocket("/ws")
async def ws(socket: WebSocket) -> None:
    await socket.accept()

    async def emit(event: dict) -> None:
        await socket.send_json(event)

    try:
        while True:
            msg = await socket.receive_json()
            mode = msg.get("mode", "cv")
            try:
                if msg["type"] == "hello":
                    agent.screen_size = tuple(msg.get("screen", agent.screen_size))
                    if sys.platform == "win32":
                        from .actions_win import set_logical_width
                        set_logical_width(agent.screen_size[0])
                    if not sarvam.keys.has_any():
                        await emit({"type": "need_key"})
                elif msg["type"] == "set_key":
                    key = (msg.get("key") or "").strip()
                    if key:
                        from .config import save_key
                        save_key("SARVAM_API_KEY", key)
                        sarvam.keys.reset()
                    await emit({"type": "key_saved"} if sarvam.keys.has_any() else {"type": "need_key"})
                elif msg["type"] == "closed":
                    agent.forget_mark(msg.get("id", ""))
                elif msg["type"] == "prompt":
                    await agent.turn(msg["text"], mode, emit, speak=bool(msg.get("speak")))
                elif msg["type"] == "audio":
                    text, lang = await sarvam.stt(base64.b64decode(msg["audio"]), msg.get("filename", "speech.webm"))
                    await emit({"type": "transcript", "text": text, "language": lang})
                    if text.strip():
                        await agent.turn(text, mode, emit, spoken=True, language=lang, speak=bool(msg.get("speak")))
            except Exception as e:  # keep the socket alive, tell the UI
                log.exception("turn failed")
                await emit({"type": "error", "message": str(e)[:300]})
                await emit({"type": "status", "state": "idle"})
    except WebSocketDisconnect:
        pass


def main() -> None:
    # Also log to ~/.sightgeist/core.log: a packaged app has no terminal to read.
    from logging.handlers import RotatingFileHandler
    from .config import STATE_DIR
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(level=logging.INFO, handlers=[
        logging.StreamHandler(),
        RotatingFileHandler(STATE_DIR / "core.log", maxBytes=2_000_000, backupCount=1, encoding="utf-8")])
    # remember the app the user was in, since the pill takes focus while they type
    if sys.platform == "darwin":
        from .perception import start_front_tracking
        start_front_tracking()
    elif sys.platform == "win32":
        from .perception_win import start_front_tracking
        start_front_tracking()
    uvicorn.run(app, host=HOST, port=PORT)
