"""Thin async client for the Sarvam APIs we use.

- chat():  sarvam-105b, OpenAI-style, with tool calling
- decide(): sarvam-prism, calibrated yes/no / choice / score decisions
- stt():   saaras:v4 speech-to-text (+ language detection)
- tts():   bulbul:v4-flash text-to-speech

Every request goes through _post(), which handles key failover.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx

from .config import SARVAM_BASE_URL
from .keys import KeyManager

log = logging.getLogger(__name__)

CHAT_MODEL = "sarvam-105b"
PRISM_MODEL = "sarvam-prism"
STT_MODEL = "saaras:v4"
TTS_MODEL = "bulbul:v4-flash"

# Bulbul speaks 11 languages; anything else falls back to Indian English.
TTS_LANGUAGES = {"bn-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN", "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN"}
# One voice for every language, so Sightgeist always sounds like the same person
# (Bulbul v4 voices speak all 11 languages).
SPEAKER = "simran_en_customer"


class SarvamError(RuntimeError):
    def __init__(self, status: int, body: str):
        super().__init__(f"Sarvam API {status}: {body[:300]}")
        self.status, self.body = status, body


class Sarvam:
    def __init__(self, keys: KeyManager | None = None) -> None:
        self.keys = keys or KeyManager()
        self.http = httpx.AsyncClient(base_url=SARVAM_BASE_URL, timeout=60)

    async def close(self) -> None:
        await self.http.aclose()

    async def _post(self, path: str, **kwargs: Any) -> dict:
        """POST with the current key; on out-of-credit, switch key and retry."""
        while True:
            name, key = self.keys.current()  # raises NoKeysLeft when none remain
            r = await self.http.post(path, headers={"api-subscription-key": key}, **kwargs)
            if r.is_success:
                return r.json()
            if self.keys.is_out_of_credit(r.status_code, r.text):
                log.warning("%s is out of credit, switching key", name)
                self.keys.mark_exhausted(name)
                continue
            raise SarvamError(r.status_code, r.text)

    # ---- LLM -------------------------------------------------------------

    async def chat(
        self,
        messages: list[dict],
        tools: list[dict] | None = None,
        reasoning_effort: str | None = "none",
        max_tokens: int = 2048,
        model: str = CHAT_MODEL,
    ) -> dict:
        """Return choices[0].message: {content, reasoning_content, tool_calls}."""
        body: dict[str, Any] = {"model": model, "messages": messages, "max_tokens": max_tokens}
        if tools:
            body["tools"] = tools
            body["tool_choice"] = "auto"
        # Reasoning is ON by default on sarvam-105b and eats max_tokens. Only the
        # string "none" turns it off (JSON null does not). Use "low"+ for planning.
        # None = don't send it (other Token Factory models accept different values).
        if reasoning_effort is not None:
            body["reasoning_effort"] = reasoning_effort
        data = await self._post("/v2/chat/completions", json=body)
        return data["choices"][0]["message"]

    # ---- Prism -----------------------------------------------------------

    async def decide(self, state: Any, questions: dict[str, dict]) -> dict[str, dict]:
        """Ask Prism; returns its `answers` map keyed by question id."""
        data = await self._post(
            "/v2/systemone",
            json={"model": PRISM_MODEL, "state": state, "questions": questions},
        )
        return data["answers"]

    # ---- Speech ----------------------------------------------------------

    async def stt(self, audio: bytes, filename: str = "speech.wav", language: str = "unknown") -> tuple[str, str]:
        """Return (transcript, language_code)."""
        data = await self._post(
            "/speech-to-text",
            files={"file": (filename, audio)},
            data={"model": STT_MODEL, "mode": "transcribe", "language_code": language},
        )
        return data["transcript"], data.get("language_code") or "en-IN"

    async def tts(self, text: str, language: str = "en-IN", speaker: str | None = None) -> str:
        """Return base64 WAV audio."""
        lang = language if language in TTS_LANGUAGES else "en-IN"
        data = await self._post(
            "/text-to-speech",
            json={
                "text": text[:2500],
                "language_code": lang,
                "model": TTS_MODEL,
                "speaker": speaker or SPEAKER,
                "speech_sample_rate": 24000,
            },
        )
        return data["audios"][0]
