"""Proactive Persistent mode, Dots/Duet style: Sightgeist speaks first when it's worth it.

While the app is open it checks every few minutes, read-only:
- a meeting starting soon (Google Calendar), once per meeting
- new important unread mail (Gmail Primary), once per message
- check-ins that start a conversation: morning (with the day's brief), afternoon, evening and
  night, once each per day; the user replies in the chat like to any message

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


# Check-ins: Sightgeist starts a conversation a few times a day, once per slot, the first time the
# app is open inside the slot's hours. The morning one carries the day's brief.
SLOTS = [("morning", 6, 11), ("afternoon", 13, 16), ("evening", 17, 20), ("night", 21, 23)]
_ASK = {
    "morning": "Give the day's brief: what's on today (with times) and what mail needs them. End with one question about their plan for today.",
    "afternoon": "A light midday check: what's still ahead today, anything in mail that needs them. End with one question, e.g. how the morning went or what they need help with next.",
    "evening": "An evening check: what's left today and anything early tomorrow. End with one question about how the day went or what to wrap up.",
    "night": "A short night check: tomorrow's first commitments and anything they should prepare. End with one gentle question, e.g. whether they want a reminder or a plan for tomorrow.",
}

# When the calendar has nothing (or none is connected): no schedule to ask about, so none is invented.
_ASK_FREE = {
    "morning": "A short good morning. Their calendar has nothing on today: don't mention plans, meetings or a schedule. Mention mail that needs them, if any. End with one question about what they want to get done today.",
    "afternoon": "A light midday check. Their calendar has nothing: don't mention plans or a schedule. Mention mail that needs them, if any. End with one question, e.g. how the morning went or what they need help with next.",
    "evening": "An evening check. Their calendar has nothing: don't mention plans or a schedule. End with one question about how the day went or what to wrap up.",
    "night": "A short good night. Their calendar has nothing tomorrow morning: don't mention commitments, plans or a schedule. End with one gentle question, e.g. whether they want a reminder for anything.",
}


def slot(now: float) -> str | None:
    h = time.localtime(now).tm_hour
    return next((name for name, a, b in SLOTS if a <= h < b), None)


async def checkin(st: dict, chat: Chat, now: float) -> list[dict]:
    name = slot(now)
    today = time.strftime("%Y-%m-%d", time.localtime(now))
    if not name or st.get("checkins", {}).get(name) == today:
        return []
    st.setdefault("checkins", {})[name] = today
    parts, busy = [], False
    if connectors.connected("calendar"):
        end = time.strftime("%Y-%m-%d", time.localtime(now + 86400)) + "T12:00:00" + connectors._offset()
        events = await connectors.calendar_events(
            start=time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(now)) + connectors._offset(), end=end)
        busy = bool(events.strip()) and "no events" not in events and not events.startswith("error")
        if busy:
            parts.append("Calendar (now until tomorrow noon):\n" + events)
    if connectors.connected("gmail"):
        last = st.get("last_checkin", 0) if st.get("last_checkin_day") == today else 0
        q = "is:unread is:important category:primary " + (f"after:{int(last)}" if last else "newer_than:2d")
        found = await connectors.gmail_search(q, 6)
        parts.append(("Important unread mail since the last check-in (earlier mail was already mentioned):\n"
                      if last else "Important unread mail:\n") + found)
    st["last_checkin"], st["last_checkin_day"] = now, today
    try:
        from . import memory
        facts = [f["text"] for f in memory.listed()][:12]
        if facts:
            parts.append("What you know about the user, only so you know it (not a schedule, not watches or tasks; "
                         "don't bring a fact up unless it's about today or tomorrow, and never turn one into a plan or a suggestion):\n- " + "\n- ".join(facts))
    except Exception:
        pass
    clock = time.strftime("%A %d %B, %I:%M %p", time.localtime(now))
    msg = await chat([{"role": "user", "content":
                       f"You are Sightgeist, the user's assistant, starting a conversation on your own ({name}, {clock}). "
                       f"{(_ASK if busy else _ASK_FREE)[name]} Talk like a friend who has their back: 2 or 3 sentences, under 50 words, plain text, no headings, "
                       "no greeting with the date or time, use 12-hour times, skip mail if there's none new, don't invent anything not below, and don't mention these instructions.\n\n"
                       + ("\n\n".join(parts)[:6000] or "(no calendar or mail connected)")}],
                     reasoning_effort="none", max_tokens=300)
    text = (msg.get("content") or "").strip()
    if not text:
        return []
    title = {"morning": "Good morning ☀️", "afternoon": "Afternoon check-in", "evening": "Evening check-in",
             "night": "Before you sleep 🌙"}[name]
    return [{"kind": "checkin", "slot": name, "title": title, "text": text, "say": text, "actions": []}]


# ---- reminders the user asks for ("remind me at 4 to call mom") ----

def add_reminder(text: str, at: str | None = None, in_minutes: float | None = None) -> str:
    from datetime import datetime
    now = time.time()
    if in_minutes is not None:
        when = now + float(in_minutes) * 60
    elif at:
        try:
            d = datetime.fromisoformat(at.strip().replace("Z", "+00:00"))
        except ValueError:
            return "error: give 'at' as a local date and time like 2026-12-27T16:00, or use in_minutes"
        when = d.timestamp()
    else:
        return "error: say when: at (local date and time) or in_minutes"
    if when < now - 60:
        return "error: that time has already passed; check the date"
    st = _state()
    rid = int(now * 1000) % 10**9
    st.setdefault("reminders", []).append({"id": rid, "at": when, "text": text.strip()[:200]})
    _save(st)
    return f"reminder {rid} set for {time.strftime('%a %d %b, %I:%M %p', time.localtime(when))}: {text.strip()[:80]}"


def list_reminders() -> str:
    rs = sorted(_state().get("reminders", []), key=lambda r: r["at"])
    return "\n".join(f"- {r['id']}: {time.strftime('%a %d %b, %I:%M %p', time.localtime(r['at']))} | {r['text']}"
                     for r in rs) or "no reminders set"


def cancel_reminder(rid: int) -> str:
    st = _state()
    before = len(st.get("reminders", []))
    st["reminders"] = [r for r in st.get("reminders", []) if r["id"] != int(rid)]
    _save(st)
    return "cancelled" if len(st["reminders"]) < before else f"no reminder {rid}"


async def due(emit: Emit, said: Callable[[str], None] | None = None) -> int:
    """Fire reminders whose time has come (quiet hours don't apply: the user asked for these)."""
    st = _state()
    now = time.time()
    fire = [r for r in st.get("reminders", []) if r["at"] <= now]
    if not fire:
        return 0
    st["reminders"] = [r for r in st.get("reminders", []) if r["at"] > now]
    _save(st)
    for r in fire:
        late = now - r["at"] > 5 * 60
        text = r["text"] + (f" (due {time.strftime('%I:%M %p', time.localtime(r['at']))}; Sightgeist wasn't open then)" if late else "")
        await emit({"type": "nudge", "id": f"rem-{r['id']}", "kind": "reminder", "urgent": True,
                    "title": "⏰ Reminder", "text": text,
                    "actions": [{"label": "Snooze 10 min", "prompt": f"Remind me again in 10 minutes: {r['text']}"},
                                {"label": "Done", "prompt": f"Done: {r['text']}"}]})
        if said:
            said(f"⏰ Reminder: {text}")
    return len(fire)


TOOLS = [
    {"type": "function", "function": {"name": "set_reminder", "description":
        "Set a reminder that pops up at a time, as a message in the chat (Sightgeist must be open then). "
        "Use for 'remind me ...'. Give either at (local date and time, ISO like 2026-12-27T16:00) or in_minutes.",
        "parameters": {"type": "object", "properties": {
            "text": {"type": "string", "description": "what to remind them of, in a short line"},
            "at": {"type": "string"}, "in_minutes": {"type": "number"}}, "required": ["text"]}}},
    {"type": "function", "function": {"name": "list_reminders", "description": "The reminders that are set.",
        "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {"name": "cancel_reminder", "description": "Cancel a reminder by its id.",
        "parameters": {"type": "object", "properties": {"id": {"type": "integer"}}, "required": ["id"]}}},
]


async def check(emit: Emit, chat: Chat, said: Callable[[str], None] | None = None) -> int:
    """One round. Returns how many nudges were sent. `said` puts each one into the chat history,
    so the user can simply reply to it."""
    if not enabled():
        return 0
    now = time.time()
    st = _state()
    found: list[dict] = []
    from . import account
    cloud = account.signed_in()  # the account sends check-ins and meeting warnings, even with this computer off
    jobs = [("mail", mail(st))] if cloud else [("meetings", meetings(st, now)), ("mail", mail(st)), ("checkin", checkin(st, chat, now))]
    for name, job in jobs:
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
        if cloud:
            account.share_nudge(n["title"], n.get("text", ""), n.get("actions"))
        if said:
            said(n.get("say") or f"{n['title']}\n{n['text']}".strip())
        sent += 1
    if found:
        log.info("proactive: %d found, %d sent%s", len(found), sent, " (quiet hours)" if quiet else "")
    return sent


async def run(emit: Emit, chat: Chat, said: Callable[[str], None] | None = None) -> None:
    """Check now and then for as long as the app is connected (cancel the task to stop)."""
    async def reminders() -> None:
        while True:  # reminders need minute accuracy: check them far more often than the rest
            try:
                await due(emit, said)
            except Exception:
                log.exception("reminder check failed")
            await asyncio.sleep(15)
    rem = asyncio.create_task(reminders())
    try:
        await asyncio.sleep(FIRST)
        while True:
            try:
                await check(emit, chat, said)
            except Exception:
                log.exception("proactive check failed")
            await asyncio.sleep(EVERY)
    finally:
        rem.cancel()
