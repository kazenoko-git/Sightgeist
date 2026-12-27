"""Meeting notes: who said what, a summary, decisions and action items.

Audio comes from a recording the app makes (sent in pieces while it records) or from a file the
user names. It is transcribed by Sarvam's batch speech-to-text (saaras:v4) with speaker
diarization, then Sarvam-105B writes the notes. Notes are saved as Markdown in
~/Documents/Sightgeist Meetings, and the raw recording is deleted once transcribed.
"""

from __future__ import annotations

import asyncio
import io
import logging
import re
import time
import wave
from pathlib import Path

import httpx

from .config import STATE_DIR

log = logging.getLogger(__name__)

REC_DIR = STATE_DIR / "recordings"
NOTES_DIR = Path.home() / "Documents" / "Sightgeist Meetings"
AUDIO = (".wav", ".mp3", ".m4a", ".aac", ".ogg", ".opus", ".flac", ".webm")
MAX_HOURS = 2  # Sarvam's batch limit per file
JOB = "/speech-to-text/job/v1"


# ---- recording pieces from the app ----

def _safe(rec_id: str) -> str:
    return re.sub(r"[^A-Za-z0-9_-]", "", rec_id)[:40] or "rec"


def add_piece(rec_id: str, seq: int, wav: bytes) -> None:
    d = REC_DIR / _safe(rec_id)
    d.mkdir(parents=True, exist_ok=True)
    (d / f"{int(seq):05d}.wav").write_bytes(wav)


def join(rec_id: str) -> tuple[bytes, float]:
    """All pieces as one WAV (they share one format). Returns (wav bytes, seconds)."""
    d = REC_DIR / _safe(rec_id)
    parts = sorted(d.glob("*.wav"))
    if not parts:
        raise ValueError("nothing was recorded")
    out = io.BytesIO()
    frames = 0
    with wave.open(out, "wb") as w:
        for i, p in enumerate(parts):
            with wave.open(str(p), "rb") as r:
                if i == 0:
                    w.setparams(r.getparams())
                    rate = r.getframerate()
                data = r.readframes(r.getnframes())
                frames += r.getnframes()
                w.writeframes(data)
    return out.getvalue(), frames / rate


def discard(rec_id: str) -> None:
    d = REC_DIR / _safe(rec_id)
    for p in d.glob("*.wav"):
        p.unlink()
    if d.exists():
        d.rmdir()


# ---- Sarvam batch speech-to-text with speakers ----

async def transcribe(sarvam, data: bytes, name: str, speakers: int | None = None,
                     progress=None) -> dict:
    """Run one batch job; returns Sarvam's output JSON (transcript, diarized_transcript.entries)."""
    params = {"model": "saaras:v4", "mode": "transcribe", "language_code": "unknown",
              "with_diarization": True}
    if speakers:
        params["num_speakers"] = max(1, min(20, int(speakers)))
    job = await sarvam._post(JOB, json={"job_parameters": params})
    jid = job["job_id"]
    up = await sarvam._post(f"{JOB}/upload-files", json={"job_id": jid, "files": [name]})
    url = up["upload_urls"][name]["file_url"]
    kind = {".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".webm": "audio/webm",
            ".ogg": "audio/ogg", ".opus": "audio/ogg", ".flac": "audio/flac", ".aac": "audio/aac"}
    async with httpx.AsyncClient(timeout=600) as http:
        r = await http.put(url, content=data, headers={"x-ms-blob-type": "BlockBlob",
                                                         "Content-Type": kind.get(Path(name).suffix.lower(), "application/octet-stream")})
        r.raise_for_status()
        await sarvam._post(f"{JOB}/{jid}/start", json={})
        if progress:
            await progress("Transcribing with speakers…")
        t0 = time.time()
        while True:
            await asyncio.sleep(3)
            st = await sarvam._get(f"{JOB}/{jid}/status")
            state = st.get("job_state")
            if state in ("Completed", "PartiallyCompleted"):
                break
            if state == "Failed":
                raise RuntimeError(st.get("error_message") or "transcription failed")
            if time.time() - t0 > 30 * 60:
                raise TimeoutError("transcription took over 30 minutes")
        outs = [o["file_name"] for d in st.get("job_details", []) for o in d.get("outputs", [])]
        if not outs:
            raise RuntimeError(next((d.get("error_message") for d in st.get("job_details", [])
                                     if d.get("error_message")), "no transcript came back"))
        dl = await sarvam._post(f"{JOB}/download-files", json={"job_id": jid, "files": outs[:1]})
        r = await http.get(dl["download_urls"][outs[0]]["file_url"])
        r.raise_for_status()
        return r.json()


def script(result: dict) -> str:
    """'[00:12] Speaker 1: ...' lines, merging consecutive turns by the same speaker."""
    entries = (result.get("diarized_transcript") or {}).get("entries") or []
    if not entries:
        return result.get("transcript", "")
    ids = {}
    lines: list[list] = []
    for e in entries:
        sp = ids.setdefault(e.get("speaker_id", "?"), len(ids) + 1)
        text = (e.get("transcript") or "").strip()
        if not text:
            continue
        if lines and lines[-1][1] == sp:
            lines[-1][2] += " " + text
        else:
            lines.append([e.get("start_time_seconds", 0), sp, text])
    return "\n".join(f"[{int(t) // 60:02d}:{int(t) % 60:02d}] Speaker {sp}: {text}" for t, sp, text in lines)


async def notes(sarvam, data: bytes, name: str, title: str = "", speakers: int | None = None,
                progress=None) -> tuple[str, Path]:
    """Transcribe and write notes. Returns (notes markdown, saved path)."""
    result = await transcribe(sarvam, data, name, speakers, progress)
    talk = script(result)
    if not talk.strip():
        raise RuntimeError("no speech was heard in the recording")
    if progress:
        await progress("Writing the notes…")
    msg = await sarvam.chat([{"role": "user", "content":
        "These are a meeting's or lecture's transcript lines, labelled by speaker (the labels are guesses "
        "from voices; if people's names come up, say who seems to be who). Write notes in Markdown, in the "
        "transcript's main language, with exactly these sections:\n"
        "**Summary**: 2-4 sentences.\n**Decisions**: bullets (or 'None').\n"
        "**Action items**: '- [ ] who: what (by when, if said)' (or 'None').\n"
        "**Open questions**: bullets (or 'None').\n"
        "First line: a short title for the meeting as '# Title'. Don't invent anything that isn't said.\n\n"
        + talk[:24000]}], reasoning_effort="none", max_tokens=2000)
    body = (msg.get("content") or "").strip()
    head = re.match(r"#\s*(.+)", body)
    title = title or (head.group(1).strip() if head else "Meeting")
    if not head:
        body = f"# {title}\n\n{body}"
    NOTES_DIR.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y-%m-%d %H.%M")
    clean = re.sub(r"[^\w\s-]", "", title)[:60].strip() or "Meeting"
    path = NOTES_DIR / f"{stamp} {clean}.md"
    path.write_text(f"{body}\n\n---\n\n## Transcript\n\n{talk}\n", encoding="utf-8")
    return body, path


TOOL = {"type": "function", "function": {"name": "meeting_notes", "description":
    "Make meeting notes from an audio file on this computer (a recorded call, lecture or voice memo: "
    "wav, mp3, m4a, ogg, flac, webm; up to 2 hours): a transcript with who said what, a summary, "
    "decisions and action items, saved in ~/Documents/Sightgeist Meetings. Takes a minute or more. "
    "To record a meeting live, tell the user to press the record button in the chat instead.",
    "parameters": {"type": "object", "properties": {
        "path": {"type": "string", "description": "e.g. ~/Downloads/standup.m4a"},
        "speakers": {"type": "integer", "description": "how many people talk, if known"}},
        "required": ["path"]}}}
