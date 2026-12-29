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

import re

from . import safety

import asyncio

import httpx

from .config import SARVAM_BASE_URL
from .keys import KeyManager

log = logging.getLogger(__name__)

CHAT_MODEL = "sarvam-105b"
# Acting on screen (the pill): DeepSeek V4.1 Flash 1214 won Sightgeist Bench (43/49 tasks vs 15/49 for 105B,
# Dec 2026), at about the same cost thanks to cached input. Conversation stays on Sarvam 105B.
ACT_MODEL = "deepseekv4.1-flash-1214"
PRISM_MODEL = "sarvam-prism"
STT_MODEL = "saaras:v4"
TTS_MODEL = "bulbul:v4-flash"

# Bulbul speaks 11 languages; anything else falls back to Indian English.
TTS_LANGUAGES = {"bn-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN", "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN"}
# One voice for every language, so Sightgeist always sounds like the same person
# (Bulbul v4 voices speak all 11 languages).
SPEAKER = "shubh_enhi_ads"


# When a model is rate-limited, try these in order (all on Token Factory, all with tool calling).
FALLBACK = {
    "sarvam-105b": ["deepseekv4.1-flash-1214", "glm5.3-flash"],
    "deepseekv4.1-flash-1214": ["deepseekv4.1-flash-1017", "glm5.3-flash"],  # bench order: 2nd and 3rd
    "glm5.3-flash": ["deepseekv4.1-flash-1214", "gemma4"],
}
SEES = {"glm5.3-flash", "deepseekv4.1-flash-1214", "gemma4"}  # take images
# Each model's reasoning levels: map ours onto what it accepts.
EFFORTS = {
    "deepseekv4.1-flash-1214": {"medium": "high"},
    "glm5.3-flash": {"none": "low", "medium": "high"},
}


def _has_images(messages: list[dict]) -> bool:
    return any(isinstance(m.get("content"), list) and any(p.get("type") == "image_url" for p in m["content"])
               for m in messages)


class SarvamError(RuntimeError):
    def __init__(self, status: int, body: str):
        super().__init__(f"Sarvam API {status}: {body[:300]}")
        self.status, self.body = status, body


class RateLimited(SarvamError):
    """429 that didn't clear after a few short waits."""


class Sarvam:
    def __init__(self, keys: KeyManager | None = None) -> None:
        self.keys = keys or KeyManager()
        self.http = httpx.AsyncClient(base_url=SARVAM_BASE_URL, timeout=60)

    async def close(self) -> None:
        await self.http.aclose()

    async def _post(self, path: str, retries: int = 4, **kwargs: Any) -> dict:
        """POST with the current key; on out-of-credit, switch key and retry."""
        busy = 0
        while True:
            name, key = self.keys.current()  # raises NoKeysLeft when none remain
            r = await self.http.post(path, headers={"api-subscription-key": key}, **kwargs)
            if r.is_success:
                return r.json()
            if r.status_code == 429:  # too many at once: wait a little and try again
                if busy >= retries:
                    raise RateLimited(r.status_code, r.text)
                busy += 1
                await asyncio.sleep(0.5 * 2 ** busy)
                continue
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
        messages = safety.redact_messages(messages)  # no key or password ever reaches a model
        body: dict[str, Any] = {"model": model, "messages": messages, "max_tokens": max_tokens}
        if tools:
            body["tools"] = tools
            body["tool_choice"] = "auto"
        # Reasoning is ON by default on sarvam-105b and eats max_tokens. Only the
        # string "none" turns it off (JSON null does not). Use "low"+ for planning.
        # None = don't send it (other Token Factory models accept different values).
        if reasoning_effort is not None:
            body["reasoning_effort"] = reasoning_effort
        # Sarvam rate-limits per model: if this one stays busy, the same request goes to the
        # next Token Factory model that can do the job, so the user still gets an answer.
        chain = [model] + [m for m in FALLBACK.get(model, []) if not (_has_images(messages) and m not in SEES)]
        for i, m in enumerate(chain):
            body["model"] = m
            if m != model:
                body.pop("reasoning_effort", None)
                if reasoning_effort is not None and m in EFFORTS:
                    body["reasoning_effort"] = EFFORTS[m].get(reasoning_effort, reasoning_effort)
            try:
                data = await self._post("/v2/chat/completions", retries=2 if i < len(chain) - 1 else 4, json=body)
            except RateLimited:
                if i == len(chain) - 1:
                    raise
                log.warning("%s is busy (429): using %s for this request", m, chain[i + 1])
                continue
            return data["choices"][0]["message"]

    # ---- Prism -----------------------------------------------------------

    async def decide(self, state: Any, questions: dict[str, dict]) -> dict[str, dict]:
        """Ask Prism; returns its `answers` map keyed by question id."""
        data = await self._post(
            "/v2/systemone",
            json={"model": PRISM_MODEL, "state": safety.redact_data(state), "questions": questions},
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

    async def _get(self, path: str, **kwargs: Any) -> dict:
        name, key = self.keys.current()
        r = await self.http.get(path, headers={"api-subscription-key": key}, **kwargs)
        if not r.is_success:
            raise SarvamError(r.status_code, r.text)
        return r.json()

    # ---- Dictate: speech to clean, typed-ready text ---------------------

    async def dictate(self, audio: bytes, filename: str = "speech.wav") -> tuple[str, str]:
        """Saaras hears it, Sarvam 105B tidies it (fillers, self-corrections, punctuation).
        Clips up to 30 s. Returns (text, language)."""
        # translit: Indian languages come out in English letters ("Kal subah 10 baje..."), which
        # any app, search box or other model reads; English stays English.
        d = await self._post("/v2/dictate", files={"file": (filename, audio, "audio/wav")},
                             data={"mode": "translit"})
        return (d.get("text") or d.get("transcript") or "").strip(), d.get("language_code") or "en-IN"

    # ---- Mayura: translation --------------------------------------------

    async def translate(self, text: str, target: str, source: str = "auto", mode: str = "formal",
                        script: str | None = None, model: str = "mayura:v1") -> tuple[str, str]:
        """Translate with Mayura (12 languages, styles, scripts; 1000 characters a call) or
        Sarvam-Translate (all 22 scheduled languages, formal only; 2000 a call). Longer text
        goes in pieces. Returns (translation, detected source language)."""
        text = safety.redact(text)
        size = 1900 if model == "sarvam-translate:v1" else 950
        if model == "sarvam-translate:v1" and source == "auto":  # it needs the source named
            source = await self.identify(text[:1000]) or "en-IN"
        pieces, buf = [], ""
        for para in text.split("\n"):
            while len(para) > size:  # one huge paragraph: cut at a space
                cut = para.rfind(" ", 0, size) if " " in para[:size] else size
                pieces.append(para[:cut]); para = para[cut:].lstrip()
            if len(buf) + len(para) + 1 > size:
                pieces.append(buf); buf = ""
            buf = f"{buf}\n{para}" if buf else para
        if buf:
            pieces.append(buf)
        out, detected = [], source
        for piece in pieces:
            body = {"input": piece, "source_language_code": source, "target_language_code": target,
                    "model": model, "mode": mode if model == "mayura:v1" else "formal"}
            if script and model == "mayura:v1":
                body["output_script"] = script
            d = await self._post("/translate", json=body)
            out.append(d["translated_text"])
            detected = d.get("source_language_code") or detected
        return "\n".join(out), detected

    async def transliterate(self, text: str, target: str, source: str = "auto",
                            spoken: bool = False) -> str:
        """Same words, another script: 'kal milte hain' -> 'कल मिलते हैं' (or back to English letters)."""
        text = safety.redact(text)
        out = []
        for i in range(0, len(text), 900):
            d = await self._post("/transliterate", json={
                "input": text[i:i + 900], "source_language_code": source, "target_language_code": target,
                "spoken_form": spoken and target != "en-IN"})
            out.append(d["transliterated_text"])
        return "".join(out)

    async def identify(self, text: str) -> str | None:
        """Sarvam's text language identification: a code like 'mr-IN', or None."""
        try:
            d = await self._post("/text-lid", json={"input": safety.redact(text)[:1000]})
            return d.get("language_code")
        except Exception as e:
            log.warning("text-lid failed: %s", e)
            return None

    # ---- Document AI: read PDFs and scans --------------------------------

    async def read_document(self, data: bytes, filename: str, language: str = "indic") -> str:
        """Parse a PDF/image/docx (up to 20 pages) to Markdown with Sarvam Vision. It's a job:
        submit, poll until done, then fetch the ZIP and take the Markdown out of it."""
        import asyncio, io, zipfile
        job = await self._post("/doc-ai/v1/job/parse", files={"file": (filename, data)},
                               data={"language": language, "output_format": "md"})
        jid = job["job_id"]
        for _ in range(90):  # ~3 minutes
            await asyncio.sleep(2)
            st = (await self._get(f"/doc-ai/v1/job/{jid}/status")).get("status")
            if st in ("completed", "partially_completed"):
                break
            if st in ("failed", "rejected"):
                raise SarvamError(422, f"Document AI could not read it ({st})")
        else:
            raise SarvamError(504, "Document AI took too long")
        url = (await self._get(f"/doc-ai/v1/job/{jid}/download-url"))["url"]
        async with httpx.AsyncClient(timeout=60) as http:
            z = (await http.get(url)).content
        try:
            with zipfile.ZipFile(io.BytesIO(z)) as zf:
                mds = sorted(n for n in zf.namelist() if n.endswith(".md"))
                text = "\n\n".join(zf.read(n).decode(errors="ignore") for n in mds)
        except zipfile.BadZipFile:
            text = z.decode(errors="ignore")
        text = re.sub(r"!\[[^\]]*\]\(data:[^)]*\)", "[image]", text)  # drop embedded pictures
        return text.strip() or "(no text found)"

    async def tts(self, text: str, language: str = "en-IN", speaker: str | None = None) -> str:
        """Return base64 WAV audio."""
        text = safety.redact(text)  # never read a secret aloud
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
