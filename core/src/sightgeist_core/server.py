"""Local WebSocket server the Tauri app talks to (ws://127.0.0.1:8765/ws).

Client → core:
  {"type": "prompt", "text": "...", "mode": "cv" | "persistent", "speak": bool}
  {"type": "audio",  "audio": "<base64 wav>", "filename": "speech.wav", "mode": ..., "speak": bool}
  {"type": "hello",  "screen": [w, h]}        screen size in logical px
  {"type": "settings"}                          ask for the Settings page data
  {"type": "forget_fact", "id": 12}              delete one remembered fact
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
from pathlib import Path
import sys
import base64
import logging
import re

import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

from .agent import Agent, actions  # actions: this platform's typing and clicking
from .config import HOST, PORT, TOKEN
from .sarvam import Sarvam
from . import vision

log = logging.getLogger("sightgeist")


def _plain(e: Exception) -> str:
    """An error as the user should read it: a refused key says what to do, not raw JSON."""
    from .sarvam import SarvamError
    if isinstance(e, SarvamError):
        if e.status in (401, 403):
            return "Sarvam refused your API key. Paste a new one in Settings (free at dashboard.sarvam.ai)."
        if e.status == 429:
            return "Sarvam is busy or your credit ran out. Try again in a minute, or check dashboard.sarvam.ai."
        if e.status >= 500:
            return "Sarvam's servers had a problem. Try again in a moment."
    return str(e)[:300]
app = FastAPI(title="Sightgeist core")
sarvam = Sarvam()
agent = Agent(sarvam)



def _voice(name) -> str | None:
    """A Bulbul speaker id from Settings, or None for the default voice."""
    return name if isinstance(name, str) and re.fullmatch(r"[a-z]+_[a-z]+_[a-z]+", name) else None


def _echo(heard: str, agent) -> bool:
    """On a call, the mic sometimes catches Sightgeist's own voice from the speakers: most of the
    words it heard are in the reply it just spoke. Then it's not the user talking."""
    import re as _re
    last = next((m.get("content") or "" for t in reversed(agent.turns) for m in reversed(t)
                 if m.get("role") == "assistant" and m.get("content")), "")
    common = {"i", "you", "the", "a", "an", "and", "or", "to", "of", "in", "on", "is", "it", "what", "can", "do",
              "with", "for", "me", "my", "your", "hey", "hi", "that", "this", "are", "be", "want", "help", "so", "have", "got"}
    words = [w for w in _re.findall(r"\w+", heard.lower()) if w not in common]
    said = [w for w in _re.findall(r"\w+", last.lower()) if w not in common]
    if not words or not said:
        return False
    # Words in the same order as the reply (an echo keeps its order; a new request that reuses a
    # few of its words, "open Discord and close the npm logs", doesn't). Speech-to-text garbles
    # names ("SideGeist Thor"), so not every word has to match.
    run = [0] * (len(said) + 1)
    for w in words:
        prev = 0
        for j, x in enumerate(said, 1):
            cur = run[j]
            run[j] = prev + 1 if w == x else max(run[j], run[j - 1])
            prev = cur
    hits = run[-1]
    return hits >= 4 and hits / len(words) >= 0.4


def _main_screen() -> tuple[float, float] | None:
    """The main display's size in points: the one screenshots are taken of. The window's own
    screen can be another monitor (a 1080-wide portrait one squeezed every click toward the
    top-left), so on a Mac this, not what the window reports, sizes the screen."""
    if sys.platform != "darwin":
        return None
    try:
        from Quartz import CGDisplayBounds, CGMainDisplayID
        b = CGDisplayBounds(CGMainDisplayID())
        return (float(b.size.width), float(b.size.height))
    except Exception:
        return None

@app.on_event("startup")
async def _simplify_memory() -> None:
    # keep long-term memory short, in the background (never delays the first answer)
    asyncio.create_task(agent.simplify())


@app.get("/health")
async def health() -> dict:
    # which key is in use (its name, never the key), or "" before one is pasted
    return {"ok": True, "key": sarvam.keys.current()[0] if sarvam.keys.has_any() else ""}


# The app's own pages: tauri://localhost on macOS, http(s)://tauri.localhost on Windows, and the
# dev server. A browser always says where a page comes from, so any website you happen to have open
# is turned away here: without this it could drive your computer through the agent.
APP_ORIGINS = {"tauri://localhost", "http://tauri.localhost", "https://tauri.localhost",
               "http://localhost:1420", "http://127.0.0.1:1420"}


def allowed(socket: WebSocket) -> bool:
    import hmac
    origin = socket.headers.get("origin")
    if origin is not None and origin not in APP_ORIGINS:
        return False
    # with a token from the app, everyone needs it, browsers and other programs alike
    return not TOKEN or hmac.compare_digest(socket.query_params.get("token", ""), TOKEN)


@app.websocket("/ws")
async def ws(socket: WebSocket) -> None:
    if not allowed(socket):
        log.warning("refused a connection from %s", socket.headers.get("origin") or "a local program")
        await socket.close(code=1008)
        return
    await socket.accept()

    async def emit(event: dict) -> None:
        await socket.send_json(event)

    current: list[asyncio.Task] = []  # the running turn, so "stop" can cancel it mid-task
    queued: list = []  # new tasks said while one runs: started in order once it's done
    watcher: list[asyncio.Task] = []  # the proactive checker for this connection

    def start_turn(coro) -> None:
        for t in current:
            t.cancel()  # a new request replaces one still running
        current.clear()

        async def run() -> None:
            try:
                await coro
                if queued:
                    start_turn(queued.pop(0)())
            except asyncio.CancelledError:
                log.info("turn stopped")
                await emit({"type": "stopped"})
                await emit({"type": "status", "state": "idle"})
            except Exception as e:
                log.exception("turn failed")
                await emit({"type": "error", "message": _plain(e)})
                await emit({"type": "status", "state": "idle"})
        current.append(asyncio.create_task(run()))

    def running() -> bool:
        return any(not t.done() for t in current)

    async def said(text: str, mode: str, speak: bool, spoken: bool = False, language: str | None = None,
                   open_mic: bool = False) -> None:
        """Something the user typed or said. Mid-task it doesn't cancel the task: it stops it,
        steers it, gets answered on the side, or waits its turn. Bare key words ("left, down")
        are pressed at once."""
        keys = agent.keys_only(text) if mode == "cv" else None
        if keys:
            await emit({"type": "transcript", "text": text, "language": language or "en-IN", "keys": True,
                        "typed": not spoken})
            for k in keys:
                await asyncio.to_thread(actions.press, k)
                await asyncio.sleep(0.04)
            return
        busy = running()
        kind = await agent.route(text, open_mic) if (busy or open_mic) else "new"
        if kind == "ignore":
            log.info("open mic: not for us: %s", text[:60])
            return
        await emit({"type": "transcript", "text": text, "language": language or "en-IN", "route": kind,
                    "typed": not spoken})  # typed text is already in the chat

        def new_turn():
            return agent.turn(text, mode, emit, spoken=spoken, language=language, speak=speak)
        if kind == "stop":
            for t in current:
                t.cancel()
            queued.clear()
        elif kind == "steer" and busy:
            agent.inbox.append(text)
        elif kind == "side" and busy:
            asyncio.create_task(agent.side_answer(text, emit))
        elif busy:
            queued.append(new_turn)
            await emit({"type": "queued", "text": text})
        else:
            start_turn(new_turn())

    try:
        while True:
            msg = await socket.receive_json()
            if msg.get("type") == "stop":
                for t in current:
                    t.cancel()
                continue
            mode = msg.get("mode", "cv")
            try:
                if msg["type"] == "hello":
                    agent.voice = _voice(msg.get("voice"))
                    if not watcher:  # proactive Persistent mode: check in the background while connected
                        from . import proactive
                        watcher.append(asyncio.create_task(proactive.run(emit, sarvam.chat, agent.said_unprompted)))
                        from . import account
                        watcher.append(asyncio.create_task(account.run(emit, agent.said_elsewhere)))
                        watcher.append(asyncio.create_task(agent.watchers.run()))  # understands the screen as it changes
                        from .offers import Offers
                        offers = Offers(sarvam, agent.screen, lambda: agent.screen_size,
                                        lambda: agent.prefs.get("offers", True))
                        offers.busy = running
                        watcher.append(asyncio.create_task(offers.run(emit)))  # "you opened X: want me to…?"
                    from . import account as _acct  # every window load: show the account's conversation
                    asyncio.create_task(_acct.history(emit, agent.said_elsewhere, context=not agent.turns))
                    agent.screen_size = _main_screen() or tuple(msg.get("screen", agent.screen_size))
                    if sys.platform == "win32":
                        from .actions_win import set_logical_width
                        set_logical_width(agent.screen_size[0])
                    if not sarvam.keys.has_any():
                        await emit({"type": "need_key"})
                elif msg["type"] == "set_key":
                    key = (msg.get("key") or "").strip()
                    # a key is one word of letters, digits, - and _ (as the site checks): a sentence
                    # typed into the box by mistake isn't saved as the key
                    import re
                    if key and not re.fullmatch(r"[A-Za-z0-9_\-]{16,200}", key):
                        await emit({"type": "key_rejected"})
                        continue
                    if key:
                        from .config import save_key
                        save_key("SARVAM_API_KEY", key)
                        sarvam.keys.reset()
                        from . import account
                        account.share_key(key)
                    await emit({"type": "key_saved"} if sarvam.keys.has_any() else {"type": "need_key"})
                elif msg["type"] == "ask_folders":
                    # Touch each folder once now, so macOS asks for Downloads / Desktop / Documents
                    # during setup, not in the middle of playing the piano or reading a file.
                    def touch() -> dict:
                        out = {}
                        for f in ("Downloads", "Desktop", "Documents"):
                            try:
                                next(iter((Path.home() / f).iterdir()), None)
                                out[f] = True
                            except Exception:
                                out[f] = False
                        return out
                    await emit({"type": "folders", "ok": await asyncio.to_thread(touch)})
                elif msg["type"] == "voice":  # picked in Settings
                    agent.voice = _voice(msg.get("speaker"))
                elif msg["type"] == "settings":
                    await emit(_settings())
                elif msg["type"] in ("sign_in", "sign_out"):  # the Sightgeist account
                    from . import account

                    async def acct(kind=msg["type"]) -> None:
                        try:
                            if kind == "sign_in":
                                async def link(url: str, pair: str) -> None:
                                    await emit({"type": "account", **account.status(), "waiting": True, "url": url,
                                                "pair": pair})
                                await account.sign_in(link)
                                await _use_account_key()
                            else:
                                await account.sign_out()
                            await emit({"type": "account", **account.status()})
                            await emit(_settings())
                        except Exception as e:
                            await emit({"type": "account", **account.status(), "error": str(e)[:200]})
                    asyncio.create_task(acct())
                elif msg["type"] == "set_offers":
                    from . import prefs as _prefs
                    agent.prefs["offers"] = bool(msg.get("on"))
                    _prefs.save(agent.prefs)
                    await emit(_settings())
                elif msg["type"] == "set_background":  # where background jobs run
                    from . import prefs as _prefs
                    agent.prefs["background"] = msg.get("where") if msg.get("where") in ("auto", "servers", "cowork") else "auto"
                    _prefs.save(agent.prefs)
                    await emit(_settings())
                elif msg["type"] == "set_proactive":
                    from . import proactive
                    proactive.set_enabled(bool(msg.get("on")))
                    await emit(_settings())
                elif msg["type"] == "proactive_now":  # check right away (Settings button, demos)
                    from . import proactive
                    if not await proactive.check(emit, sarvam.chat, agent.said_unprompted):
                        await emit({"type": "nudge", "id": f"none-{id(msg)}", "kind": "none", "quiet": True,
                                    "title": "All clear", "text": "Nothing needs you right now.", "actions": []})
                elif msg["type"] == "meeting_piece":  # a live recording arrives in pieces while it runs
                    from . import meetings
                    meetings.add_piece(msg.get("id", ""), int(msg.get("seq", 0)), base64.b64decode(msg["audio"]))
                elif msg["type"] in ("meeting_end", "meeting_cancel"):
                    from . import meetings
                    rec = msg.get("id", "")
                    if msg["type"] == "meeting_cancel":
                        meetings.discard(rec)
                        continue

                    async def finish(rec=rec) -> None:
                        async def progress(t: str) -> None:
                            await emit({"type": "meeting_status", "id": rec, "text": t})
                        try:
                            await progress("Uploading the recording…")
                            data, secs = meetings.join(rec)
                            body, path = await meetings.notes(sarvam, data, "meeting.wav", progress=progress)
                            agent.said_unprompted(f"Notes from the meeting just recorded ({path}):\n{body}")
                            await emit({"type": "meeting_notes", "id": rec, "text": body, "path": str(path),
                                        "minutes": round(secs / 60)})
                        except Exception as e:
                            log.exception("meeting notes failed")
                            await emit({"type": "meeting_status", "id": rec, "error": True,
                                        "text": f"Couldn't make notes: {str(e)[:160]}. The recording is kept; try again."})
                            return
                        meetings.discard(rec)  # notes and transcript are saved; drop the raw audio
                    asyncio.create_task(finish())
                elif msg["type"] == "request_perm":  # Get started: show macOS's own permission prompt
                    if sys.platform == "darwin":
                        which = msg.get("which")
                        def ask(which=which) -> None:
                            if which == "accessibility":
                                from .perception import trusted
                                trusted(prompt=True)
                            elif which == "screen":
                                from Quartz import CGRequestScreenCaptureAccess
                                CGRequestScreenCaptureAccess()
                        await asyncio.to_thread(ask)
                    await emit(_settings())
                elif msg["type"] == "engine_result":
                    agent.engine_done(msg)
                elif msg["type"] == "forget_fact":
                    from . import memory
                    memory.delete(int(msg.get("id", 0)))
                    await emit(_settings())
                elif msg["type"] == "connections":
                    from . import connectors
                    await emit({"type": "connections", "ready": connectors.ready(), "status": connectors.status()})
                elif msg["type"] in ("connect", "disconnect"):
                    from . import connectors
                    service = msg.get("service", "")

                    async def run(kind=msg["type"], service=service) -> None:
                        try:
                            async def code(c: str, url: str) -> None:
                                await emit({"type": "connect_code", "service": service, "code": c, "url": url})
                            st = await (connectors.connect(service, on_code=code) if kind == "connect"
                                        else connectors.disconnect(service))
                            await emit({"type": "connections", "ready": connectors.ready(), "status": st})
                        except Exception as e:
                            log.warning("%s %s failed: %s", kind, service, e)
                            await emit({"type": "connections", "ready": connectors.ready(),
                                        "status": connectors.status(), "error": str(e)[:200]})
                    asyncio.create_task(run())  # sign-in waits on the browser; keep the socket free
                elif msg["type"] == "closed":
                    agent.forget_mark(msg.get("id", ""))
                elif msg["type"] == "prompt":
                    text = msg["text"]
                    images = [u for u in (msg.get("images") or []) if isinstance(u, str) and u.startswith("data:image/")]
                    if images:  # pictures go to the vision model first; the agent gets what it saw
                        await emit({"type": "status", "state": "thinking"})
                        seen = await vision.about(sarvam, images, text or "(no text)")
                        text = (f"{text or 'What is this?'}\n\n[The user attached {len(images)} picture(s). "
                                f"Sarvam's vision model read them: {seen}]")
                        thumbs = [u for u in (msg.get("thumbs") or [])[:4]
                                  if isinstance(u, str) and u.startswith("data:image/") and len(u) <= 80000]
                        if thumbs:
                            from . import account
                            account.pics_for[text] = thumbs
                        await said(text, mode, bool(msg.get("speak")))
                    else:
                        await said(text, mode, bool(msg.get("speak")))
                elif msg["type"] == "say":  # read a line aloud: what an incoming call opens with
                    if (msg.get("text") or "").strip():
                        await agent.speak(msg["text"][:600], msg.get("language") or "en-IN", emit)
                elif msg["type"] == "dictate":  # hold-to-dictate: type the cleaned text where the cursor is
                    text, lang = await sarvam.dictate(base64.b64decode(msg["audio"]))
                    if text:
                        await asyncio.to_thread(actions.type_text, text)
                    await emit({"type": "dictated", "text": text, "language": lang})
                elif msg["type"] == "va_call":  # the paid call engine: Sarvam Voice Agents, run by the window
                    if msg.get("on"):
                        from . import memory
                        facts = "\n".join(f"- {f}" for f in memory.all_facts()[:20])
                        recent = "\n".join(f"{m['role']}: {str(m.get('content', ''))[:200]}" for t in agent.turns[-4:] for m in t
                                           if m.get("role") in ("user", "assistant") and m.get("content"))
                        try:
                            _, key = sarvam.keys.current()
                        except Exception:
                            key = ""
                        await emit({"type": "va_start", "key": key, "context":
                                    f"What you know about the user:\n{facts or '(nothing yet)'}\n\nRecent conversation:\n{recent or '(none)'}"})
                    else:  # the call's transcript joins the conversation (and the account's)
                        lines = [l for l in msg.get("transcript") or [] if l.get("text")]
                        if lines:
                            text = "\n".join(f"{'You' if l['role'] == 'user' else 'Sightgeist'}: {l['text']}" for l in lines)
                            agent.said_elsewhere("(a voice call through Sarvam Voice Agents)", f"Call transcript:\n{text}")
                            from . import account
                            account.share_turn("📞 Voice call", f"Call transcript:\n{text}"[:4000])
                elif msg["type"] == "audio":
                    open_mic = bool(msg.get("open_mic"))
                    agent.on_call = bool(msg.get("call"))

                    async def heard(msg=msg, mode=mode, open_mic=open_mic) -> None:
                        text, lang = await sarvam.stt(base64.b64decode(msg["audio"]), msg.get("filename", "speech.webm"))
                        if not text.strip():
                            return
                        if (agent.on_call or msg.get("open_mic")) and _echo(text, agent):
                            log.info("dropped an echo of our own reply: %s", text[:80])
                            return
                        await said(text, mode, bool(msg.get("speak")), spoken=True, language=lang, open_mic=open_mic)
                    # Open mic: phrases keep coming while a task runs; transcribe without blocking the socket.
                    asyncio.create_task(heard()) if open_mic else await heard()
            except Exception as e:  # keep the socket alive, tell the UI
                log.exception("turn failed")
                await emit({"type": "error", "message": _plain(e)})
                await emit({"type": "status", "state": "idle"})
    except WebSocketDisconnect:
        pass
    finally:
        for t in watcher:
            t.cancel()


async def _use_account_key() -> None:
    """Just signed in. No key on this computer yet: use the one saved on the account. A key
    pasted here and none on the account: save it there, so other devices use it."""
    from . import account
    from .config import USER_ENV
    try:
        if sarvam.keys.has_any():
            # only a key the user pasted in the app (saved in ~/.sightgeist/.env), never one from elsewhere
            lines = USER_ENV.read_text().splitlines() if USER_ENV.exists() else []
            pasted = next((l.split("=", 1)[1].strip() for l in lines if l.startswith("SARVAM_API_KEY=")), "")
            if pasted and not (await account._call("GET", "/api/me") or {}).get("key"):
                await account._call("POST", "/api/key", json={"key": pasted})
            return
        r = await account._call("GET", "/api/key") or {}
        if r.get("key"):
            from .config import save_key
            save_key("SARVAM_API_KEY", r["key"])
            sarvam.keys.reset()
    except Exception as e:
        log.warning("couldn't sync the Sarvam key with the account: %s", type(e).__name__)


def _prefs_background() -> str:
    from . import prefs as _prefs
    return _prefs.load().get("background", "auto")


def _settings() -> dict:
    """What the Settings page shows: key in use (masked), memory, permissions."""
    from . import memory
    try:
        name, key = sarvam.keys.current()
        key_info = {"name": name, "hint": f"…{key[-4:]}" if len(key) > 8 else ""}
    except Exception:
        key_info = {"name": "", "hint": ""}
    from . import prefs as _prefs
    offers_on = _prefs.load().get("offers", True)
    perms: dict[str, bool | None] = {"accessibility": None, "screen": None}
    if sys.platform == "darwin":
        try:
            from Quartz import CGPreflightScreenCaptureAccess
            from .perception import trusted
            perms = {"accessibility": bool(trusted()), "screen": bool(CGPreflightScreenCaptureAccess())}
        except Exception:
            pass
    elif sys.platform == "win32":
        perms = {"accessibility": True, "screen": True}  # Windows needs no permission for either
    from . import proactive
    key_info["ok"] = sarvam.keys.has_any()
    from . import account
    return {"type": "settings", "key": key_info, "account": account.status(), "offers": offers_on, "facts": memory.listed(), "proactive": proactive.enabled(),
            "background": _prefs_background(), "perms": perms, "platform": sys.platform}


def _exit_with_parent() -> None:
    """A packaged app passes its pid: quit when it is gone, so no core is left running in the
    background (a single-file build's real process outlives a killed launcher)."""
    import os
    import threading
    import time
    pid = int(os.getenv("SIGHTGEIST_PARENT") or 0)
    if not pid:
        return

    def alive() -> bool:
        if sys.platform == "win32":
            import ctypes
            k = ctypes.windll.kernel32
            h = k.OpenProcess(0x1000, False, pid)  # QUERY_LIMITED_INFORMATION
            if not h:
                return False
            code = ctypes.c_ulong()
            k.GetExitCodeProcess(h, ctypes.byref(code))
            k.CloseHandle(h)
            return code.value == 259  # STILL_ACTIVE
        try:
            os.kill(pid, 0)
            return True
        except OSError:
            return False

    def watch() -> None:
        while alive():
            time.sleep(0.5)
        log.info("app is gone: core exiting")
        os._exit(0)
    threading.Thread(target=watch, daemon=True).start()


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
    _exit_with_parent()
    uvicorn.run(app, host=HOST, port=PORT)
