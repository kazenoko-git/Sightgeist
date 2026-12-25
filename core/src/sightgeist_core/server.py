"""Local WebSocket server the Tauri app talks to (ws://127.0.0.1:8765/ws).

Client → core:
  {"type": "prompt", "text": "...", "mode": "cv" | "persistent"}
  {"type": "audio",  "audio": "<base64>", "filename": "speech.webm", "mode": ...}
Core → client:
  {"type": "status", "state": "thinking" | "idle"}
  {"type": "transcript", "text": "...", "language": "hi-IN"}
  {"type": "note", "note": {...}} | {"type": "remove", "id": "..."} | {"type": "clear"}
  {"type": "speak", "audio": "<base64 wav>", "format": "wav"}
  {"type": "error", "message": "..."}
"""

from __future__ import annotations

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
                if msg["type"] == "prompt":
                    await agent.turn(msg["text"], mode, emit)
                elif msg["type"] == "audio":
                    text, lang = await sarvam.stt(base64.b64decode(msg["audio"]), msg.get("filename", "speech.webm"))
                    await emit({"type": "transcript", "text": text, "language": lang})
                    if text.strip():
                        await agent.turn(text, mode, emit, spoken=True, language=lang)
            except Exception as e:  # keep the socket alive, tell the UI
                log.exception("turn failed")
                await emit({"type": "error", "message": str(e)[:300]})
                await emit({"type": "status", "state": "idle"})
    except WebSocketDisconnect:
        pass


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    uvicorn.run(app, host=HOST, port=PORT)
