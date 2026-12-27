"""Proactive Persistent mode, Dots/Duet style: Sightgeist speaks first when it's worth it.

While the app is open it checks every few minutes, read-only:
- a meeting starting soon (Google Calendar), once per meeting
- new important unread mail (Gmail Primary), once per message
- a short morning brief, once a day, the first time the app is open after 6 AM

Each finding goes to the app as a "nudge" with one-tap follow-ups (plain prompts the user can
send). Nothing is ever sent, replied to or changed from here. Off switch and quiet hours live in
prefs ("proactive": false; "quiet": ["23:00", "07:00"]).
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from email.utils import parseaddr
from typing import Awaitable, Callable

from . import connectors, prefs
from .config import STATE_DIR

log = logging.getLogger(__name__)

EVERY = 5 * 60  # seconds between checks
FIRST = 20  # first check this long after the app connects
SOON = 15 * 60  # warn about meetings starting within this
_FILE = STATE_DIR / "proactive.json"

Emit = Callable[[dict], Awaitable[None]]
Chat = Callable[..., Awaitable[dict]]


def enabled() -> bool:
    return prefs.load().get("proactive", True) is not False


def set_enabled(on: bool) -> None:
    p = prefs.load()
    p["proactive"] = bool(on)
    prefs.save(p)


def _quiet(now: float | None = None) -> bool:
    """Inside quiet hours (default 23:00-07:00)?"""
    start, end = prefs.load().get("quiet", ["23:00", "07:00"])
    t = time.strftime("%H:%M", time.localtime(now or time.time()))
    return (start <= t or t < end) if start > end else (start <= t < end)


def _state() -> dict:
    try:
        return json.loads(_FILE.read_text())
    except (OSError, ValueError):
        return {}


def _save(st: dict) -> None:
    st["seen"] = st.get("seen", [])[-300:]
    _FILE.write_text(json.dumps(st))


def _clock(iso: str) -> float:
    """Seconds since the epoch for an RFC 3339 time like 2026-12-27T10:00:00+05:30."""
    from datetime import datetime
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp()


async def meetings(st: dict, now: float) -> list[dict]:
    if not connectors.connected("calendar"):
        return []
    d = await connectors._get("https://www.googleapis.com/calendar/v3/calendars/primary/events",
                              timeMin=time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(now)) + connectors._offset(),
                              timeMax=time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(now + SOON)) + connectors._offset(),
                              singleEvents="true", orderBy="startTime", maxResults=5)
    out = []
    for e in d.get("items", []):
        start = e.get("start", {}).get("dateTime")  # all-day events have only a date: no warning
        key = f"cal:{e.get('id')}:{start}"
        if not start or key in st.get("seen", []) or e.get("status") == "cancelled":
            continue
        mins = max(0, round((_clock(start) - now) / 60))
        title = e.get("summary") or "(no title)"
        link = e.get("hangoutLink") or next((p.get("uri") for p in e.get("conferenceData", {})
                                              .get("entryPoints", []) if p.get("entryPointType") == "video"), None)
        acts = [{"label": "Prep me", "prompt": f"Prep me for my meeting \"{title}\": who's in it and anything in my mail about it."}]
        if link:
            acts.append({"label": "Join", "url": link})
        st.setdefault("seen", []).append(key)
        out.append({"kind": "meeting", "urgent": True,
                    "title": f"{title} {'starts now' if mins <= 1 else f'in {mins} min'}",
                    "text": e.get("location", "") or "", "actions": acts})
    return out


async def mail(st: dict) -> list[dict]:
    if not connectors.connected("gmail"):
        return []
    base = "https://gmail.googleapis.com/gmail/v1/users/me/messages"
    found = (await connectors._get(base, q="is:unread is:important category:primary newer_than:1d",
                                   maxResults=6)).get("messages", [])
    new = [m for m in found if f"mail:{m['id']}" not in st.get("seen", [])]
    if not new:
        return []

    async def one(m: dict) -> str:
        d = await connectors._get(f"{base}/{m['id']}", format="metadata", metadataHeaders=["From", "Subject"])
        h = {x["name"]: x["value"] for x in d.get("payload", {}).get("headers", [])}
        name, addr = parseaddr(h.get("From", ""))
        return f"{name or addr}: {h.get('Subject', '(no subject)')}"
    lines = await asyncio.gather(*(one(m) for m in new[:4]))
    st.setdefault("seen", []).extend(f"mail:{m['id']}" for m in new)
    if st.get("mail_primed") is None:  # first run: just learn what's already there, don't flood
        st["mail_primed"] = True
        return []
    n = len(new)
    return [{"kind": "mail", "title": f"{n} new important email{'s' if n > 1 else ''}",
             "text": "\n".join(lines),
             "actions": [{"label": "Summarise", "prompt": "Summarise my new important unread emails and tell me which need a reply."},
                         {"label": "Draft replies", "prompt": "Draft short replies to my new important unread emails. Don't send anything."}]}]


async def brief(st: dict, chat: Chat, now: float) -> list[dict]:
    today = time.strftime("%Y-%m-%d", time.localtime(now))
    if st.get("brief") == today or time.localtime(now).tm_hour < 6:
        return []
    parts = []
    if connectors.connected("calendar"):
        parts.append("Calendar today:\n" + await connectors.calendar_events(
            start=time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(now)) + connectors._offset(),
            end=today + "T23:59:59" + connectors._offset()))
    if connectors.connected("gmail"):
        parts.append("Important unread mail:\n" + await connectors.gmail_search("is:unread is:important category:primary newer_than:2d", 6))
    st["brief"] = today
    if not parts:
        return []
    msg = await chat([{"role": "user", "content":
                       "Write the user's morning brief from this, in at most 4 short lines: what's on today (times), "
                       "what mail needs them, and one suggestion. Plain text, no greeting, no headings.\n\n"
                       + "\n\n".join(parts)[:6000]}], reasoning_effort="none", max_tokens=400)
    text = (msg.get("content") or "").strip()
    if not text:
        return []
    return [{"kind": "brief", "title": "Good morning ☀️", "text": text,
             "actions": [{"label": "Plan my day", "prompt": "Plan my day around my calendar and the mail that needs me."}]}]


async def check(emit: Emit, chat: Chat) -> int:
    """One round. Returns how many nudges were sent."""
    if not enabled():
        return 0
    now = time.time()
    st = _state()
    found: list[dict] = []
    for name, job in (("meetings", meetings(st, now)), ("mail", mail(st)), ("brief", brief(st, chat, now))):
        try:
            found += await job
        except Exception as e:  # a lapsed sign-in or an API hiccup must not stop the others
            log.warning("proactive %s failed: %s", name, e)
    _save(st)
    quiet = _quiet(now)
    sent = 0
    for n in found:
        if quiet and not n.get("urgent"):
            continue
        n["id"] = f"{n['kind']}-{int(now)}-{sent}"
        await emit({"type": "nudge", **n})
        sent += 1
    if found:
        log.info("proactive: %d found, %d sent%s", len(found), sent, " (quiet hours)" if quiet else "")
    return sent


async def run(emit: Emit, chat: Chat) -> None:
    """Check now and then for as long as the app is connected (cancel the task to stop)."""
    await asyncio.sleep(FIRST)
    while True:
        try:
            await check(emit, chat)
        except Exception:
            log.exception("proactive check failed")
        await asyncio.sleep(EVERY)
