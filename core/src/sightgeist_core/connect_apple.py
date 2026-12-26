"""Apple Calendar (Mac only): reads this Mac's calendars through EventKit, which covers iCloud,
Google and Exchange calendars added in the Calendar app. No account sign-in: macOS asks once.
Read-only.
"""

from __future__ import annotations

import sys
import threading
from datetime import datetime, timedelta

AVAILABLE = sys.platform == "darwin"
FULL_ACCESS = 3  # EKAuthorizationStatusFullAccess (== the old "authorized")

_store = None


def _ek():
    import EventKit  # noqa: PLC0415 (Mac only)
    return EventKit


def _get_store():
    global _store
    if _store is None:
        _store = _ek().EKEventStore.alloc().init()
    return _store


def granted() -> bool:
    if not AVAILABLE:
        return False
    return _ek().EKEventStore.authorizationStatusForEntityType_(0) == FULL_ACCESS


def request() -> bool:
    """Show macOS's calendar permission prompt (once); True if allowed. Blocks; run in a thread."""
    if not AVAILABLE:
        raise RuntimeError("Apple Calendar is only on a Mac.")
    if granted():
        return True
    done, result = threading.Event(), {"ok": False}

    def finished(ok, err):
        result["ok"] = bool(ok)
        done.set()

    store = _get_store()
    if hasattr(store, "requestFullAccessToEventsWithCompletion_"):  # macOS 14+
        store.requestFullAccessToEventsWithCompletion_(finished)
    else:
        store.requestAccessToEntityType_completion_(0, finished)
    done.wait(120)
    global _store
    _store = None  # a fresh store sees the newly granted calendars
    return result["ok"]


def _date(s: str | None, default: datetime) -> datetime:
    if not s:
        return default
    try:
        return datetime.fromisoformat(s)
    except ValueError:
        return default


def events(start: str | None = None, end: str | None = None, query: str | None = None) -> str:
    """Events between start and end (ISO dates), default the next 7 days. Blocking; run in a thread."""
    if not granted():
        return "error: calendar access isn't allowed: connect Apple Calendar in Connections."
    from Foundation import NSDate  # noqa: PLC0415
    now = datetime.now().replace(second=0, microsecond=0)
    a = _date(start, now)
    b = _date(end, a + timedelta(days=7))
    if b <= a:
        b = a + timedelta(days=1)
    store = _get_store()
    pred = store.predicateForEventsWithStartDate_endDate_calendars_(
        NSDate.dateWithTimeIntervalSince1970_(a.timestamp()), NSDate.dateWithTimeIntervalSince1970_(b.timestamp()), None)
    found = sorted(store.eventsMatchingPredicate_(pred) or [], key=lambda e: e.startDate().timeIntervalSince1970())
    if query:
        q = query.lower()
        found = [e for e in found if q in str(e.title() or "").lower() or q in str(e.location() or "").lower()]
    if not found:
        return "no events in that range"
    out = []
    for e in found[:30]:
        s = datetime.fromtimestamp(e.startDate().timeIntervalSince1970())
        f = datetime.fromtimestamp(e.endDate().timeIntervalSince1970())
        when = s.strftime("%a %d %b") + (" (all day)" if e.isAllDay() else s.strftime(" %H:%M") + f.strftime("–%H:%M"))
        where = f" @ {e.location()}" if e.location() else ""
        out.append(f"- {when} | {e.title() or '(no title)'}{where} | {e.calendar().title()}")
    return "\n".join(out)


TOOLS = [
    {"type": "function", "function": {"name": "apple_calendar_events",
        "description": "Events from the calendars on this Mac (Calendar app: iCloud and any added accounts), "
                       "read-only. Defaults to the next 7 days. Dates as YYYY-MM-DD or ISO datetimes; "
                       "optional text query.",
        "parameters": {"type": "object", "properties": {"start": {"type": "string"}, "end": {"type": "string"},
                       "query": {"type": "string"}}}}},
]
