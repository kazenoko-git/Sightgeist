"""The user's Sightgeist account: one conversation, memory and reminders on every device.

Signing in opens the browser (Google refuses sign-in inside apps), and the core polls the server
until it's done. Once signed in:
- Persistent-mode turns answered here are copied to the account, so the phone and web see them.
- Messages from the phone, the web and the cloud's own check-ins and reminders are polled and
  shown in the chat here, and join this conversation's history.
- Facts the core remembers are copied to the account; the account's facts are copied here.
- Reminders and check-ins come from the cloud (they arrive even when this computer is off), so
  the local ones are skipped to avoid doubles.
The token is stored in ~/.sightgeist/account.json, readable only by this user.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import sys
import webbrowser
from typing import Awaitable, Callable

import httpx

from .config import STATE_DIR

log = logging.getLogger(__name__)

CLOUD = os.getenv("SIGHTGEIST_CLOUD", "https://sightgeist.wingit.tech").rstrip("/")
_FILE = STATE_DIR / "account.json"
DEVICE = "mac" if sys.platform == "darwin" else "windows" if sys.platform == "win32" else "app"
POLL = 6  # seconds between checks for new messages

Emit = Callable[[dict], Awaitable[None]]


def _load() -> dict:
    try:
        return json.loads(_FILE.read_text())
    except (OSError, ValueError):
        return {}


def _save(d: dict) -> None:
    # Write a copy and swap it in, so a read never sees a half-written file (and loses the token).
    tmp = _FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(d))
    os.replace(tmp, _FILE)
    try:
        _FILE.chmod(0o600)
    except OSError:
        pass


def signed_in() -> bool:
    return bool(_load().get("token"))


def status() -> dict:
    d = _load()
    return {"signed_in": bool(d.get("token")), "email": d.get("email", ""), "name": d.get("name", "")}


async def _call(method: str, path: str, **kw) -> dict | None:
    tok = _load().get("token")
    if not tok:
        return None
    async with httpx.AsyncClient(timeout=20) as http:
        r = await http.request(method, CLOUD + path, headers={"authorization": f"Bearer {tok}"}, **kw)
    if r.status_code == 401:  # signed out elsewhere
        d = _load()
        d.pop("token", None)
        _save(d)
        return None
    r.raise_for_status()
    return r.json()


async def sign_in(on_link: Callable[[str, str], Awaitable[None]] | None = None) -> dict:
    """on_link gets the sign-in link and the code to type there (the browser asks for it)."""
    async with httpx.AsyncClient(timeout=20) as http:
        start = (await http.post(f"{CLOUD}/auth/login", json={"device": DEVICE})).json()
        webbrowser.open(start["url"])
        if on_link:
            await on_link(start["url"], start.get("pair", ""))
        for _ in range(150):  # up to 5 minutes
            await asyncio.sleep(2)
            r = (await http.get(f"{CLOUD}/auth/login/poll", params={"code": start["code"]})).json()
            if r.get("token"):
                d = {"token": r["token"]}
                _save(d)
                me = await _call("GET", "/api/me") or {}
                d.update(email=me.get("email", ""), name=me.get("name", ""))
                _save(d)
                await first_sync()
                return status()
            if r.get("error"):
                break
    raise RuntimeError("Sign-in didn't finish. Try again.")


async def sign_out() -> dict:
    try:
        await _call("POST", "/api/logout")
    except Exception:
        pass
    _save({})
    return status()


async def first_sync() -> None:
    """Just signed in: share this computer's memory with the account and take the account's,
    and set the account's time zone to this computer's."""
    from . import memory
    try:
        tz = _local_tz()
        if tz:
            await _call("POST", "/api/me", json={"tz": tz})
        await _call("POST", "/api/facts", json={"facts": memory.all_facts()})
        got = await _call("GET", "/api/facts") or {}
        for f in got.get("facts", []):
            memory.remember(f["text"], share=False)
        latest = await _call("GET", "/api/messages") or {}
        msgs = latest.get("messages", [])
        d = _load()
        d["last"] = msgs[-1]["id"] if msgs else 0
        _save(d)
    except Exception as e:
        log.warning("first sync failed: %s", e)


def _local_tz() -> str:
    try:
        link = os.path.realpath("/etc/localtime")
        if "zoneinfo/" in link:
            return link.split("zoneinfo/", 1)[1]
    except OSError:
        pass
    return os.getenv("TZ", "")


def _bg(coro) -> None:
    """Fire and forget, never failing the caller."""
    async def run() -> None:
        try:
            await coro
        except Exception as e:
            log.warning("account sync failed: %r", e)
    try:
        asyncio.get_running_loop().create_task(run())
    except RuntimeError:
        pass


# Small thumbnails of the pictures sent with a message, by its text: they go up with the
# message so the phone and the web show the picture above it.
pics_for: dict[str, list[str]] = {}


def share_turn(user_text: str, reply: str) -> None:
    pics = pics_for.pop(user_text, [])
    if not signed_in():
        return
    async def go() -> None:
        from . import safety
        for role, text in (("user", safety.redact(user_text)), ("assistant", safety.redact(reply))):
            body = {"role": role, "text": text, **({"meta": {"pics": pics}} if role == "user" and pics else {})}
            r = None
            for wait in (1, 3, 8, 0):  # a dropped connection shouldn't lose a reply: try again
                try:
                    r = await _call("POST", "/api/messages", json=body)
                    break
                except Exception as e:
                    if not wait:
                        raise
                    log.info("posting the %s message failed (%r), retrying in %ss", role, e, wait)
                    await asyncio.sleep(wait)
            if r and r.get("message"):
                d = _load()
                d["last"] = max(d.get("last", 0), r["message"]["id"])  # our own: don't show it twice
                _save(d)
    _bg(go())


def share_nudge(title: str, text: str, actions: list | None = None) -> None:
    if signed_in():
        from . import safety
        title, text = safety.redact(title), safety.redact(text)
        _bg(_call("POST", "/api/messages", json={"role": "assistant", "kind": "nudge", "text": text or title,
                                                  "meta": {"title": title, "actions": actions or []}}))


def share_key(key: str) -> None:
    """A Sarvam key pasted on this computer goes on the account too (the site checks it and
    keeps it encrypted), so the user's other devices use it without pasting it again."""
    if signed_in() and key:
        _bg(_call("POST", "/api/key", json={"key": key}))


def share_fact(text: str) -> None:
    if signed_in() and text:
        _bg(_call("POST", "/api/facts", json={"facts": [text]}))


async def reminder(action: str, **args) -> str:
    """Reminders live in the account when signed in, so the phone gets them too."""
    if action == "set":
        r = await _call("POST", "/api/reminders", json=args)
        return r.get("result", "error") if r else "error: signed out"
    if action == "list":
        r = await _call("GET", "/api/reminders") or {}
        import time
        return "\n".join(f"- {x['id']}: {time.strftime('%a %d %b, %I:%M %p', time.localtime(x['due'] / 1000))} | {x['text']}"
                         for x in r.get("reminders", [])) or "no reminders set"
    r = await _call("DELETE", f"/api/reminders/{int(args.get('id', 0))}")
    return "cancelled" if r and r.get("ok") else f"no reminder {args.get('id')}"


async def history(emit: Emit, said: Callable[[str, str], None], context: bool) -> None:
    """At launch: the account's recent conversation fills the chat, and (once per run) the model
    gets the last few exchanges as context, so the Mac carries on from the phone and the web."""
    if not signed_in():
        return
    try:
        msgs = ((await _call("GET", "/api/messages")) or {}).get("messages", [])[-40:]
    except Exception as e:
        log.warning("history failed: %s", e)
        return
    if not msgs:
        return
    d = _load()
    d["last"] = max(d.get("last", 0), msgs[-1]["id"])  # the poll then only brings newer ones
    _save(d)
    await emit({"type": "history", "messages": [
        {"role": m["role"], "text": m["text"], "kind": m["kind"], "title": (m.get("meta") or {}).get("title", ""),
         "device": (m.get("meta") or {}).get("device", ""), "pics": (m.get("meta") or {}).get("pics", [])}
        for m in msgs]})
    if context:
        pending = None
        for m in msgs[-12:]:
            if m["role"] == "user":
                pending = m["text"]
            else:
                said(pending or "", m["text"])
                pending = None


async def run(emit: Emit, said: Callable[[str, str], None]) -> None:
    """While the app is connected: show messages that arrived from other devices or the cloud."""
    while True:
        await asyncio.sleep(POLL)
        if not signed_in():
            continue
        try:
            d = _load()
            r = await _call("GET", "/api/messages", params={"after": d.get("last", 0)})
            msgs = (r or {}).get("messages", [])
            if not msgs:
                continue
            d = _load()
            d["last"] = max(d.get("last", 0), msgs[-1]["id"])
            _save(d)
            pending_user = None
            for m in msgs:
                meta = m.get("meta") or {}
                if meta.get("device") == DEVICE:
                    continue
                if m["kind"] == "nudge":
                    await emit({"type": "nudge", "id": f"cloud-{m['id']}", "kind": "cloud",
                                "urgent": bool(meta.get("urgent")), "title": meta.get("title", "Sightgeist"),
                                "text": m["text"], "say": m["text"], "actions": meta.get("actions", [])})
                    said("", m["text"])
                elif m["role"] == "user":
                    pending_user = m["text"]
                    await emit({"type": "cloud_message", "role": "user", "text": m["text"], "device": meta.get("device", ""),
                                "pics": meta.get("pics", [])})
                else:
                    await emit({"type": "cloud_message", "role": "assistant", "text": m["text"]})
                    said(pending_user or "", m["text"])
                    pending_user = None
        except Exception as e:
            log.warning("account poll failed: %s", e)
