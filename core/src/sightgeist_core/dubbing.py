"""Dub a video or audio file into Indian languages with Sarvam's Content Studio (Dubbing API).

"Dub this video into Hindi": the file is the one named, else the one selected in Finder, else the
newest video in Downloads, Desktop or Movies. Dubbing costs money per minute and per language, so
the first call only returns the price; the agent asks the user, and a second call with
confirmed=true starts it. The job runs in the background like any other: a task line in the chat,
the dubbed files in ~/Downloads/Sightgeist, and a notice on the phone.
"""

from __future__ import annotations

import asyncio
import logging
import math
import subprocess
import sys
import time
from pathlib import Path
from typing import Awaitable, Callable

import httpx

log = logging.getLogger(__name__)
Emit = Callable[[dict], Awaitable[None]]

RATE = 40  # ₹ per source minute per target language (API, editor_flow off)
OUT = Path.home() / "Downloads" / "Sightgeist"
MEDIA = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".flv", ".wmv", ".wav", ".mp3", ".m4a"}
LANGS = {"hindi": "hi-IN", "english": "en-IN", "bengali": "bn-IN", "bangla": "bn-IN", "gujarati": "gu-IN",
         "kannada": "kn-IN", "malayalam": "ml-IN", "marathi": "mr-IN", "odia": "or-IN", "oriya": "or-IN",
         "punjabi": "pa-IN", "tamil": "ta-IN", "telugu": "te-IN", "assamese": "as-IN"}
NAMES = {v: k.title() for k, v in LANGS.items() if k not in ("bangla", "oriya")}


def _codes(langs: list[str]) -> list[str]:
    out = []
    for l in langs:
        c = LANGS.get(l.strip().lower(), l.strip())
        if c in NAMES and c not in out:
            out.append(c)
    return out


def _finder_selection() -> Path | None:
    if sys.platform != "darwin":
        return None
    r = subprocess.run(["osascript", "-e", 'tell application "Finder" to get POSIX path of (item 1 of (get selection) as alias)'],
                       capture_output=True, text=True, timeout=5)
    p = Path(r.stdout.strip()) if r.returncode == 0 and r.stdout.strip() else None
    return p if p and p.suffix.lower() in MEDIA else None


def find(path: str = "") -> Path | None:
    if path:
        p = Path(path).expanduser()
        return p if p.is_file() else None
    sel = _finder_selection()
    if sel:
        return sel
    found = [f for d in ("Downloads", "Desktop", "Movies") for f in (Path.home() / d).glob("*")
             if f.suffix.lower() in MEDIA and f.is_file()]
    return max(found, key=lambda f: f.stat().st_mtime, default=None)


def seconds(p: Path) -> float | None:
    """Length from Spotlight's metadata (no ffmpeg needed)."""
    if sys.platform == "darwin":
        r = subprocess.run(["mdls", "-raw", "-name", "kMDItemDurationSeconds", str(p)], capture_output=True, text=True)
        try:
            return float(r.stdout.strip())
        except ValueError:
            pass
        r = subprocess.run(["afinfo", str(p)], capture_output=True, text=True)  # not indexed: read the audio track
        for line in r.stdout.splitlines():
            if "duration:" in line:
                try:
                    return float(line.split("duration:")[1].split()[0])
                except (ValueError, IndexError):
                    pass
    return None


def price(secs: float, n: int) -> int:
    return math.ceil(math.ceil(secs) * n * RATE / 60)


def _run(keys, media: Path, codes: list[str]) -> list[Path]:
    from sarvamai import SarvamAI
    for _ in range(3):
        name, key = keys.current()
        client = SarvamAI(api_subscription_key=key)
        try:
            job = client.dubbing.create(source_language_code="auto", target_language_codes=codes,
                                        export_options=["video", "srt"] if media.suffix.lower() not in (".wav", ".mp3", ".m4a")
                                        else ["audio", "srt"], voice_cloning=True, job_name=media.stem[:60])
        except Exception as e:
            if "402" in str(e):  # this key is out of credit: the next one
                keys.mark_exhausted(name)
                continue
            raise
        break
    else:
        raise RuntimeError("no Sarvam key with credit left")
    jid = job.data.job_id
    client.dubbing.upload(job.data.upload_url, str(media))
    log.info("dubbing job %s: %s into %s", jid, media.name, codes)
    try:
        client.dubbing.start(job_id=jid)
    except Exception as e:  # the SDK rejects the server's reply ({"task_submitted": true}, no job_id) though it started
        if "task_submitted" not in str(e):
            raise
    return _finish(client, jid, media)


def _finish(client, jid: str, media: Path) -> list[Path]:
    deadline = time.time() + 75 * 60
    status = ""
    while time.time() < deadline:
        live = client.dubbing.get_live_status(job_id=jid)
        status = str(getattr(getattr(live, "data", None), "status", "") or "")  # the outer status is the request's
        if status in ("completed", "partial_failure", "failed", "deleted"):
            break
        time.sleep(10)
    if status not in ("completed", "partial_failure"):
        err = getattr(getattr(live, "data", None), "error_message", None)
        raise RuntimeError(f"dubbing {status or 'timed out'}{': ' + err if err else ''}")
    files: list[Path] = []
    for _ in range(60):  # exports finish a little after the job
        ex = client.dubbing.get_export_status(job_id=jid, limit=100)
        items = getattr(getattr(ex, "data", None), "exports", None) or []
        items = [i for i in items if not getattr(i, "is_stale", False)]
        if items and all(getattr(i, "status", "") in ("completed", "failed") for i in items):
            break
        time.sleep(5)
    OUT.mkdir(parents=True, exist_ok=True)
    for i in items:
        url = getattr(i, "download_url", None)
        if getattr(i, "status", "") != "completed" or not url:
            continue
        kind = getattr(i, "export_type", "video")
        ext = {"video": ".mp4", "audio": ".mp3", "srt": ".srt", "vtt": ".vtt", "audio_vocals": ".wav"}.get(kind, "")
        lang = NAMES.get(getattr(i, "target_language", ""), getattr(i, "target_language", ""))
        path = OUT / f"{media.stem} ({lang}){ext}"
        with httpx.stream("GET", url, timeout=300, follow_redirects=True) as r:
            r.raise_for_status()
            with open(path, "wb") as f:
                for chunk in r.iter_bytes():
                    f.write(chunk)
        files.append(path)
    return files


async def dub(keys, args: dict, emit: Emit) -> str:
    media = find(args.get("path", ""))
    if not media:
        return ("error: no video found. Ask the user to select it in Finder or say its name/path. "
                "(Looked at the Finder selection, then Downloads, Desktop and Movies.)")
    codes = _codes(args.get("languages") or [])
    if not codes:
        return f"error: say which languages; possible: {', '.join(NAMES.values())}"
    secs = seconds(media)
    langs = " and ".join(NAMES[c] for c in codes)
    cost = f"about ₹{price(secs, len(codes))}" if secs else f"₹{RATE} per minute per language"
    length = f"{secs / 60:.1f} min" if secs and secs >= 60 else f"{secs:.0f} s" if secs else "unknown length"
    if not args.get("confirmed"):
        return (f"Found \"{media.name}\" ({length}). Dubbing it into {langs} with voice cloning costs {cost} of the user's "
                "Sarvam credit. Ask the user, in one short line with the file name and the price, whether to start. "
                "Only if they say yes, call dub_video again with confirmed=true and the same file and languages.")
    title = f"Dubbing into {langs}"

    async def job() -> None:
        await emit({"type": "background", "state": "running", "title": title})
        try:
            files = await asyncio.to_thread(_run, keys, media, codes)
            body = (f"**Dubbed \"{media.name}\" into {langs}.**\n\n📎 " + ", ".join(f"`{f.name}`" for f in files)
                    + " in Downloads › Sightgeist") if files else f"⚠️ Dubbing \"{media.name}\" finished but no file came back."
        except Exception as e:
            log.exception("dubbing failed")
            files, body = [], f"⚠️ Dubbing \"{media.name}\" failed: {str(e)[:200]}"
        await emit({"type": "background", "state": "done", "title": title, "files": [str(f) for f in files]})
        await emit({"type": "reply", "text": body, "after_tools": False, "spoken": False, "shown": False, "background": True})
        try:
            from . import account
            account.share_nudge(title, body[:1500])
        except Exception:
            pass
        if files and sys.platform == "darwin":
            subprocess.run(["open", "-R", str(files[0])])
    asyncio.create_task(job())
    return (f"started: dubbing \"{media.name}\" into {langs} in the background on Sarvam's Content Studio. It takes a few "
            "minutes; the files arrive by themselves. Tell the user in one short line; don't wait for it.")


TOOL = {"type": "function", "function": {"name": "dub_video", "description":
    "Dub a video or audio file into Indian languages with the speakers' own cloned voices (Sarvam Content Studio): "
    "\"dub this video into Hindi\", \"make a Tamil version of my screen recording\". It costs the user money, so the "
    "first call (confirmed false) only finds the file and returns the price to ask about.",
    "parameters": {"type": "object", "properties": {
        "languages": {"type": "array", "items": {"type": "string"}, "description": "target languages, e.g. [\"Hindi\", \"Tamil\"]"},
        "path": {"type": "string", "description": "the file, if the user named one; leave empty to use the Finder selection or newest video"},
        "confirmed": {"type": "boolean", "description": "true only after the user agreed to the price"}},
        "required": ["languages"]}}}
