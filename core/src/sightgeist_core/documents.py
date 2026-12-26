"""Reading documents with Sarvam Document AI (PDFs, scans, photos, Word files; Indian scripts
too), and translating with Mayura. Connectors hand their PDFs here; the agent's own tools too."""

from __future__ import annotations

import os
from pathlib import Path

READABLE = (".pdf", ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".docx")
LANGS = {"hindi": "hi-IN", "english": "en-IN", "bengali": "bn-IN", "gujarati": "gu-IN", "kannada": "kn-IN",
         "malayalam": "ml-IN", "marathi": "mr-IN", "odia": "od-IN", "punjabi": "pa-IN", "tamil": "ta-IN",
         "telugu": "te-IN"}

_sarvam = None  # set by the agent at start


def use(sarvam) -> None:
    global _sarvam
    _sarvam = sarvam


def readable(name: str) -> bool:
    return name.lower().endswith(READABLE)


async def read_bytes(data: bytes, name: str) -> str:
    if _sarvam is None:
        raise RuntimeError("document reading isn't ready")
    if len(data) > 100 * 1024 * 1024:
        return f"{name} is over 100 MB; too big to read."
    text = await _sarvam.read_document(data, name)
    return f"{name} (read with Sarvam Document AI; up to 20 pages):\n{text[:12000]}"


async def read_file(path: str) -> str:
    p = Path(os.path.expanduser(path))
    if not p.is_file():
        return f"error: no file at {p}"
    if p.suffix.lower() in (".txt", ".md", ".csv", ".json"):
        return p.read_text(errors="ignore")[:12000]
    if not readable(p.name):
        return f"error: can't read {p.suffix} files; PDFs, images, Word and text files work"
    return await read_bytes(p.read_bytes(), p.name)


async def translate(text: str, to: str, style: str = "formal", script: str | None = None) -> str:
    target = LANGS.get(to.lower().strip(), to)
    if target not in LANGS.values():
        return f"error: Mayura translates to {', '.join(LANGS)}"
    mode = {"formal": "formal", "casual": "modern-colloquial", "code-mixed": "code-mixed"}.get(style, "formal")
    out, src = await _sarvam.translate(text, target, mode=mode, script=script)
    return f"{out}\n\n(from {src}, translated by Sarvam Mayura)"


def _f(name, desc, props, req):
    return {"type": "function", "function": {"name": name, "description": desc,
            "parameters": {"type": "object", "properties": props, "required": req}}}


TOOLS = [
    _f("translate", "Translate text between English and Indian languages with Sarvam Mayura (handles "
       "Hinglish and other code-mixed text). to: hindi, english, tamil, telugu, kannada, malayalam, "
       "marathi, bengali, gujarati, punjabi or odia. style: formal, casual or code-mixed. "
       "script: roman to write the result in English letters.",
       {"text": {"type": "string"}, "to": {"type": "string"},
        "style": {"type": "string", "enum": ["formal", "casual", "code-mixed"]},
        "script": {"type": "string", "enum": ["roman", "fully-native"]}}, ["text", "to"]),
    _f("read_document", "Read a document on this computer: PDFs, scans and photos of pages, Word files "
       "(any Indian language too), with Sarvam Document AI. Give the file path, e.g. ~/Downloads/notes.pdf. "
       "Takes ~10-30 s; first 20 pages.",
       {"path": {"type": "string"}}, ["path"]),
]
