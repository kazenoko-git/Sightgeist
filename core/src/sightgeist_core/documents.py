"""Reading documents with Sarvam Document AI (PDFs, scans, photos, Word files; Indian scripts
too), and translating with Mayura. Connectors hand their PDFs here; the agent's own tools too."""

from __future__ import annotations

import os
from pathlib import Path

READABLE = (".pdf", ".png", ".jpg", ".jpeg", ".tif", ".tiff", ".docx")
LANGS = {"hindi": "hi-IN", "english": "en-IN", "bengali": "bn-IN", "gujarati": "gu-IN", "kannada": "kn-IN",
         "malayalam": "ml-IN", "marathi": "mr-IN", "odia": "od-IN", "punjabi": "pa-IN", "tamil": "ta-IN",
         "telugu": "te-IN"}

MAYURA = set(LANGS.values())
# The other scheduled languages: only Sarvam-Translate covers these.
LANGS |= {"assamese": "as-IN", "bodo": "brx-IN", "dogri": "doi-IN", "konkani": "kok-IN", "kashmiri": "ks-IN",
          "maithili": "mai-IN", "manipuri": "mni-IN", "meitei": "mni-IN", "nepali": "ne-IN", "sanskrit": "sa-IN",
          "santali": "sat-IN", "sindhi": "sd-IN", "urdu": "ur-IN"}
SCRIPTS = MAYURA  # transliteration covers Mayura's languages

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


async def translate(text: str, to: str, style: str = "formal", script: str | None = None,
                    source: str | None = None) -> str:
    target = LANGS.get(to.lower().strip(), to)
    if target not in LANGS.values():
        return f"error: I can translate to {', '.join(sorted(LANGS))}"
    src = LANGS.get((source or "").lower().strip(), source) if source else "auto"
    # Mayura when both ends are its languages (it does styles and scripts); else Sarvam-Translate.
    wide = target not in MAYURA or (src != "auto" and src not in MAYURA)
    model = "sarvam-translate:v1" if wide else "mayura:v1"
    mode = {"formal": "formal", "casual": "modern-colloquial", "code-mixed": "code-mixed"}.get(style, "formal")
    out, src = await _sarvam.translate(text, target, source=src, mode=mode, script=script, model=model)
    return f"{out}\n\n(from {src}, translated by Sarvam {'Translate' if wide else 'Mayura'})"


async def transliterate(text: str, to: str, spoken: bool = False) -> str:
    target = LANGS.get(to.lower().strip(), to)
    if target not in SCRIPTS:
        return "error: transliteration covers " + ", ".join(k for k, v in LANGS.items() if v in SCRIPTS)
    return await _sarvam.transliterate(text, target, spoken=spoken)


def _f(name, desc, props, req):
    return {"type": "function", "function": {"name": name, "description": desc,
            "parameters": {"type": "object", "properties": props, "required": req}}}


TOOLS = [
    _f("translate", "Translate text between English and all 22 scheduled Indian languages (Sarvam Mayura, "
       "and Sarvam-Translate for the rest; handles Hinglish). to: a language name, e.g. hindi, tamil, "
       "assamese, urdu, santali, sanskrit, nepali, konkani, english. from: only when the text is in one of "
       "assamese, bodo, dogri, konkani, kashmiri, maithili, manipuri, nepali, sanskrit, santali, sindhi, urdu. "
       "style: formal, casual or code-mixed. script: roman to write the result in English letters.",
       {"text": {"type": "string"}, "to": {"type": "string"}, "from": {"type": "string"},
        "style": {"type": "string", "enum": ["formal", "casual", "code-mixed"]},
        "script": {"type": "string", "enum": ["roman", "fully-native"]}}, ["text", "to"]),
    _f("transliterate", "Write the same words in another script, not a translation: Hindi typed in English "
       "letters ('kal milte hain') to Devanagari, or Tamil script to English letters. to: the language whose "
       "script to use (hindi, tamil, ..., or english for Latin letters). Use before type_text when the user "
       "wants text typed in a native script.",
       {"text": {"type": "string"}, "to": {"type": "string"}, "spoken": {"type": "boolean"}}, ["text", "to"]),
    _f("read_document", "Read a document on this computer: PDFs, scans and photos of pages, Word files "
       "(any Indian language too), with Sarvam Document AI. Give the file path, e.g. ~/Downloads/notes.pdf. "
       "Takes ~10-30 s; first 20 pages.",
       {"path": {"type": "string"}}, ["path"]),
]
