"""One assistant brain shared by both modes.

A turn: (speech → text) → Prism decides how to reply → sarvam-105b with tools
→ events for the UI (notes on the overlay, spoken audio).
"""

from __future__ import annotations

import json
import logging
from typing import Awaitable, Callable

from .language import NAMES, detect
from .sarvam import Sarvam

log = logging.getLogger(__name__)

Emit = Callable[[dict], Awaitable[None]]

SYSTEM = """You are Sightgeist, a fast, friendly desktop assistant.
Reply in the language given as "Reply language" below. Earlier messages in other languages do not matter. If the user writes Hindi in Latin letters (Hinglish), reply in Hinglish.
Keep replies short: a note on screen should be 1-3 lines.
You show text by calling show_note. You can remove notes with remove_note or clear_notes when asked.
Reply language: {language}.
Mode right now: {mode}. In "cv" mode you can see and control the screen; in "persistent" mode you cannot see the screen.
Screen state (cv mode only, may be empty):
{screen}"""

TOOLS = [
    {"type": "function", "function": {
        "name": "show_note",
        "description": "Write a note on the user's screen. Give x,y only to place it somewhere specific (logical screen pixels); otherwise it is placed automatically.",
        "parameters": {"type": "object", "properties": {
            "text": {"type": "string"},
            "id": {"type": "string", "description": "Optional id, to replace or remove this note later"},
            "x": {"type": "number"}, "y": {"type": "number"},
        }, "required": ["text"]},
    }},
    {"type": "function", "function": {
        "name": "remove_note",
        "description": "Remove one note from the screen by id.",
        "parameters": {"type": "object", "properties": {"id": {"type": "string"}}, "required": ["id"]},
    }},
    {"type": "function", "function": {
        "name": "clear_notes",
        "description": "Remove every note from the screen.",
        "parameters": {"type": "object", "properties": {}},
    }},
]

MAX_STEPS = 4


class Agent:
    def __init__(self, sarvam: Sarvam) -> None:
        self.sarvam = sarvam
        # Shared across both modes: one conversation, one memory.
        self.history: list[dict] = []

    async def wants_voice(self, text: str, spoken: bool) -> bool:
        """Prism: should this reply be spoken? Default follows how the user asked."""
        answers = await self.sarvam.decide(
            {"user_message": text, "user_spoke": spoken},
            {"voice": {"type": "noul", "instructions":
                "Should the assistant answer out loud? Yes if the user spoke, unless they ask for text only. "
                "If the user typed, yes only if they explicitly ask to be spoken to."}},
        )
        return answers["voice"]["noul"] >= 0.5

    async def turn(self, text: str, mode: str, emit: Emit, spoken: bool = False,
                   language: str | None = None, screen: str = "") -> None:
        # Typed text: guess from its script. Speech: STT already told us.
        language = language or detect(text)
        await emit({"type": "status", "state": "thinking"})
        voice = await self.wants_voice(text, spoken)

        self.history.append({"role": "user", "content": text})
        messages = [{"role": "system", "content": SYSTEM.format(language=NAMES.get(language, language), mode=mode, screen=screen or "(none)")},
                    *self.history[-20:]]

        said: list[str] = []
        used_tools = False
        for _ in range(MAX_STEPS):
            msg = await self.sarvam.chat(messages, tools=TOOLS)
            calls = msg.get("tool_calls") or []
            messages.append({"role": "assistant", "content": msg.get("content"), "tool_calls": calls or None})
            if not calls:
                # After tools ran, the closing text is just a recap ("done!"):
                # don't put it on screen too.
                if msg.get("content") and not used_tools:
                    said.append(msg["content"].strip())
                    if not voice:
                        await emit({"type": "note", "note": {"text": msg["content"].strip()}})
                break
            used_tools = True
            for call in calls:
                result = await self._run_tool(call, emit, said, voice)
                messages.append({"role": "tool", "tool_call_id": call["id"], "content": result})

        reply = "\n".join(s for s in said if s)
        if reply:
            self.history.append({"role": "assistant", "content": reply})
        if voice and reply:
            await emit({"type": "speak", "audio": await self.sarvam.tts(reply, language), "format": "wav"})
        await emit({"type": "status", "state": "idle"})

    async def _run_tool(self, call: dict, emit: Emit, said: list[str], voice: bool) -> str:
        name = call["function"]["name"]
        try:
            args = json.loads(call["function"].get("arguments") or "{}")
        except json.JSONDecodeError:
            return "error: arguments were not valid JSON"
        if name == "show_note":
            said.append(args.get("text", ""))
            await emit({"type": "note", "note": {k: v for k, v in args.items() if k in ("text", "id", "x", "y")}})
            return "shown"
        if name == "remove_note":
            await emit({"type": "remove", "id": args.get("id", "")})
            return "removed"
        if name == "clear_notes":
            await emit({"type": "clear"})
            return "cleared"
        return f"error: unknown tool {name}"
