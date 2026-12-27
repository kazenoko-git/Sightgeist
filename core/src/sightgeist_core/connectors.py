"""Connections to the user's own accounts (Google first): sign-in, tokens, read-only tools.

Sign-in is the standard desktop OAuth flow: the browser opens Google's own page, Google sends a
one-time code back to a throwaway server on 127.0.0.1, and we swap it for tokens (with PKCE, so
an intercepted code is useless). Tokens live in ~/.sightgeist/connections.json, readable only by
this user. Every tool here only reads; nothing sends, creates or deletes.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import os
import secrets
import time
import urllib.parse
import webbrowser
from email.utils import parseaddr

import httpx

from . import connect_apple, connect_github, connect_oauth
from .config import STATE_DIR

log = logging.getLogger("sightgeist.connectors")

FILE = STATE_DIR / "connections.json"

GOOGLE = {
    "auth": "https://accounts.google.com/o/oauth2/v2/auth",
    "token": "https://oauth2.googleapis.com/token",
    "revoke": "https://oauth2.googleapis.com/revoke",
}
# One Google sign-in covers all three; each service is listed separately in the app.
SCOPES = {
    "gmail": "https://www.googleapis.com/auth/gmail.readonly",
    "calendar": "https://www.googleapis.com/auth/calendar.readonly",
    "drive": "https://www.googleapis.com/auth/drive.readonly",
}
SERVICES = {"gmail": "Gmail", "calendar": "Google Calendar", "drive": "Google Drive"}


def _client() -> tuple[str, str]:
    return os.getenv("GOOGLE_CLIENT_ID", ""), os.getenv("GOOGLE_CLIENT_SECRET", "")


def configured() -> bool:
    return all(_client())


def ready() -> dict:
    """Which services can be connected on this install."""
    g = configured()
    return {"gmail": g, "calendar": g, "drive": g, "github": connect_github.configured(),
            "apple_calendar": connect_apple.AVAILABLE,
            **{s: connect_oauth.configured(s) for s in connect_oauth.PROVIDERS}}


# ---------- storage ----------

def _load() -> dict:
    try:
        return json.loads(FILE.read_text())
    except (OSError, ValueError):
        return {}


def _save(data: dict) -> None:
    FILE.write_text(json.dumps(data, indent=1))
    os.chmod(FILE, 0o600)


def status() -> dict:
    """{service: {"connected": bool, "account": str}} for the app's Connections page."""
    data = _load()
    g = data.get("google", {})
    granted = set(g.get("scope", "").split())
    st = {s: {"connected": SCOPES[s] in granted, "account": g.get("email", "")} for s in SCOPES}
    gh = data.get("github", {})
    st["github"] = {"connected": bool(gh.get("token")), "account": gh.get("login", "")}
    st["apple_calendar"] = {"connected": bool(data.get("apple_calendar")) and connect_apple.granted(),
                            "account": "this Mac"}
    for s in connect_oauth.PROVIDERS:
        rec = data.get(s) or {}
        st[s] = {"connected": bool(rec.get("access_token")), "account": rec.get("account", "").split("|")[0]}
    return st


def connected(service: str) -> bool:
    return status()[service]["connected"]


# ---------- sign-in ----------

_PAGE = ("<html><body style='font:16px -apple-system,Segoe UI,sans-serif;background:#1c1c1e;color:#eee;"
         "display:grid;place-items:center;height:90vh'><div>{msg}</div></body></html>")


async def connect(service: str, on_code=None, timeout: float = 300) -> dict:
    """Connect one service. on_code(code, url) shows GitHub's sign-in code in the app."""
    if service == "github":
        got = await connect_github.sign_in(on_code)
        data = _load()
        data["github"] = got
        _save(data)
        return status()
    if service == "apple_calendar":
        if not await asyncio.to_thread(connect_apple.request):
            raise RuntimeError("Calendar access was not allowed. Turn it on in System Settings → "
                               "Privacy & Security → Calendars, then press Connect again.")
        data = _load()
        data["apple_calendar"] = True
        _save(data)
        return status()
    if service in connect_oauth.PROVIDERS:
        rec = await connect_oauth.sign_in(service)
        data = _load()
        data[service] = rec
        _save(data)
        return status()
    return await _connect_google(service, timeout)


async def _connect_google(service: str, timeout: float) -> dict:
    """Open Google's sign-in in the browser and wait for the user to allow access.

    Asks for the scopes already granted plus this one, so connecting Calendar keeps Gmail."""
    cid, secret = _client()
    if not cid:
        raise RuntimeError("Google sign-in isn't set up (GOOGLE_CLIENT_ID missing).")
    got: asyncio.Future = asyncio.get_running_loop().create_future()

    async def handle(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        line = (await reader.readline()).decode(errors="ignore")
        q = urllib.parse.parse_qs(urllib.parse.urlparse(line.split(" ")[1] if " " in line else "/").query)
        ok = "code" in q
        body = _PAGE.format(msg="Connected. You can close this tab and go back to Sightgeist." if ok
                            else "Sign-in was cancelled. You can close this tab.")
        writer.write(f"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {len(body.encode())}"
                     f"\r\nConnection: close\r\n\r\n{body}".encode())
        await writer.drain()
        writer.close()
        if not got.done() and ("code" in q or "error" in q):
            got.set_result(q)

    server = await asyncio.start_server(handle, "127.0.0.1", 0)  # any free port, this machine only
    port = server.sockets[0].getsockname()[1]
    redirect = f"http://127.0.0.1:{port}"
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    state = secrets.token_urlsafe(16)
    granted = set(_load().get("google", {}).get("scope", "").split())
    scope = " ".join(sorted(granted | {SCOPES[service], "openid", "email"}))
    url = GOOGLE["auth"] + "?" + urllib.parse.urlencode({
        "client_id": cid, "redirect_uri": redirect, "response_type": "code", "scope": scope,
        "code_challenge": challenge, "code_challenge_method": "S256", "state": state,
        "access_type": "offline", "prompt": "consent", "include_granted_scopes": "true"})
    webbrowser.open(url)
    try:
        q = await asyncio.wait_for(got, timeout)
    finally:
        server.close()
    if q.get("state", [""])[0] != state:
        raise RuntimeError("Sign-in reply didn't match; try again.")
    if "error" in q:
        raise RuntimeError("Sign-in was cancelled.")
    async with httpx.AsyncClient(timeout=20) as http:
        r = await http.post(GOOGLE["token"], data={
            "client_id": cid, "client_secret": secret, "code": q["code"][0], "code_verifier": verifier,
            "redirect_uri": redirect, "grant_type": "authorization_code"})
        r.raise_for_status()
        tok = r.json()
        who = await http.get("https://openidconnect.googleapis.com/v1/userinfo",
                             headers={"Authorization": f"Bearer {tok['access_token']}"})
    old = _load().get("google", {})
    data = _load()
    data["google"] = {
        "access_token": tok["access_token"],
        "refresh_token": tok.get("refresh_token") or old.get("refresh_token", ""),
        "expires": time.time() + tok.get("expires_in", 3600) - 60,
        "scope": tok.get("scope", scope),
        "email": who.json().get("email", "") if who.is_success else old.get("email", ""),
    }
    _save(data)
    log.info("connected %s as %s", service, data["google"]["email"])
    return status()


async def disconnect(service: str) -> dict:
    """Drop one service; when none is left, revoke the Google token entirely."""
    data = _load()
    if service in ("github", "apple_calendar", *connect_oauth.PROVIDERS):
        old = data.pop(service, None)
        if service == "github" and old:
            await connect_github.revoke(old.get("token", ""))
        _save(data)
        return status()  # Apple: macOS keeps the permission; we just stop using it
    g = data.get("google")
    if not g:
        return status()
    left = set(g.get("scope", "").split()) - {SCOPES[service]}
    if not left & set(SCOPES.values()):
        try:
            async with httpx.AsyncClient(timeout=10) as http:
                await http.post(GOOGLE["revoke"], data={"token": g.get("refresh_token") or g["access_token"]})
        except httpx.HTTPError:
            pass
        data.pop("google")
    else:
        g["scope"] = " ".join(sorted(left))  # the next sign-in asks for only what's still wanted
    _save(data)
    return status()


async def _token() -> str:
    data = _load()
    g = data.get("google") or {}
    if not g:
        raise RuntimeError("not connected")
    if time.time() < g.get("expires", 0):
        return g["access_token"]
    cid, secret = _client()
    async with httpx.AsyncClient(timeout=20) as http:
        r = await http.post(GOOGLE["token"], data={
            "client_id": cid, "client_secret": secret, "refresh_token": g["refresh_token"],
            "grant_type": "refresh_token"})
    if r.status_code in (400, 401):
        raise RuntimeError("Google access expired or was removed: reconnect it in Connections.")
    r.raise_for_status()
    tok = r.json()
    g["access_token"], g["expires"] = tok["access_token"], time.time() + tok.get("expires_in", 3600) - 60
    _save(data)
    return g["access_token"]


async def _get(url: str, **params) -> dict:
    headers = {"Authorization": f"Bearer {await _token()}"}
    async with httpx.AsyncClient(timeout=20) as http:
        r = await http.get(url, params={k: v for k, v in params.items() if v is not None}, headers=headers)
    if r.status_code == 403:
        raise RuntimeError(f"Google refused: {r.json().get('error', {}).get('message', '')[:160]}")
    r.raise_for_status()
    return r.json()


# ---------- tools (read-only) ----------

async def gmail_search(query: str, limit: int = 8) -> str:
    base = "https://gmail.googleapis.com/gmail/v1/users/me/messages"
    found = (await _get(base, q=query or None, maxResults=min(limit, 15))).get("messages", [])
    if not found:
        return "no mail matched"

    async def one(m: dict) -> str:
        d = await _get(f"{base}/{m['id']}", format="metadata", metadataHeaders=["From", "Subject", "Date"])
        h = {x["name"]: x["value"] for x in d.get("payload", {}).get("headers", [])}
        name, addr = parseaddr(h.get("From", ""))
        unread = " (unread)" if "UNREAD" in d.get("labelIds", []) else ""
        return (f"- id {m['id']}{unread} | {h.get('Date', '')[:22]} | from {name or addr} | "
                f"{h.get('Subject', '(no subject)')}\n  {d.get('snippet', '')[:160]}")
    return "\n".join(await asyncio.gather(*(one(m) for m in found)))


def _body(part: dict) -> str:
    if part.get("mimeType") == "text/plain" and part.get("body", {}).get("data"):
        return base64.urlsafe_b64decode(part["body"]["data"] + "==").decode(errors="ignore")
    return "".join(_body(p) for p in part.get("parts", []))


async def gmail_read(message_id: str) -> str:
    d = await _get(f"https://gmail.googleapis.com/gmail/v1/users/me/messages/{message_id}", format="full")
    h = {x["name"]: x["value"] for x in d.get("payload", {}).get("headers", [])}
    text = _body(d.get("payload", {})) or d.get("snippet", "")
    return (f"From: {h.get('From', '')}\nTo: {h.get('To', '')}\nDate: {h.get('Date', '')}\n"
            f"Subject: {h.get('Subject', '')}\n\n{text[:4000]}")


async def calendar_events(start: str | None = None, end: str | None = None, query: str | None = None) -> str:
    """start/end: ISO dates or datetimes; defaults to the next 7 days."""
    def iso(s: str | None, default: float) -> str:
        if not s:
            return time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(default)) + _offset()
        return s if "T" in s else f"{s}T00:00:00{_offset()}"
    now = time.time()
    d = await _get("https://www.googleapis.com/calendar/v3/calendars/primary/events",
                   timeMin=iso(start, now), timeMax=iso(end, now + 7 * 86400), q=query,
                   singleEvents="true", orderBy="startTime", maxResults=25)
    items = d.get("items", [])
    if not items:
        return "no events in that range"
    out = []
    for e in items:
        s, f = e.get("start", {}), e.get("end", {})
        when = _local(s["dateTime"]) if s.get("dateTime") else s.get("date", "")
        till = _local(f["dateTime"])[11:16] if f.get("dateTime") else ""
        where = f" @ {e['location']}" if e.get("location") else ""
        out.append(f"- {when}{'–' + till if till else ' (all day)'} | {e.get('summary', '(no title)')}{where}")
    return "\n".join(out)


def _local(iso: str) -> str:
    """'2026-12-27T03:30:00Z' -> '2026-12-27 09:00' in this computer's time zone (calendars may answer in UTC)."""
    from datetime import datetime
    try:
        return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone().strftime("%Y-%m-%d %H:%M")
    except ValueError:
        return iso[:16].replace("T", " ")


def _offset() -> str:
    m = -(time.altzone if time.localtime().tm_isdst else time.timezone) // 60
    return f"{'+' if m >= 0 else '-'}{abs(m) // 60:02d}:{abs(m) % 60:02d}"


async def drive_search(query: str) -> str:
    q = "trashed = false" + (f" and fullText contains '{query.replace(chr(39), ' ')}'" if query else "")
    d = await _get("https://www.googleapis.com/drive/v3/files", q=q, pageSize=10,
                   fields="files(id,name,mimeType,modifiedTime,webViewLink)", orderBy=None if query else "modifiedTime desc")
    files = d.get("files", [])
    if not files:
        return "no files matched"
    return "\n".join(f"- id {f['id']} | {f['name']} | {f['mimeType'].split('.')[-1].split('/')[-1]} | "
                     f"edited {f.get('modifiedTime', '')[:10]} | {f.get('webViewLink', '')}" for f in files)


async def drive_read(file_id: str) -> str:
    meta = await _get(f"https://www.googleapis.com/drive/v3/files/{file_id}", fields="name,mimeType")
    mt = meta.get("mimeType", "")
    headers = {"Authorization": f"Bearer {await _token()}"}
    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as http:
        if mt.startswith("application/vnd.google-apps."):  # Docs/Sheets/Slides: export as text
            fmt = "text/csv" if mt.endswith("spreadsheet") else "text/plain"
            r = await http.get(f"https://www.googleapis.com/drive/v3/files/{file_id}/export",
                               params={"mimeType": fmt}, headers=headers)
        elif mt.startswith("text/") or mt in ("application/json",):
            r = await http.get(f"https://www.googleapis.com/drive/v3/files/{file_id}",
                               params={"alt": "media"}, headers=headers)
        else:
            from . import documents
            if not documents.readable(meta.get("name", "")) and not mt.startswith(("image/", "application/pdf")):
                return f"{meta.get('name')} is a {mt} file; I can read Docs, Sheets, Slides, PDFs, images and text."
            r = await http.get(f"https://www.googleapis.com/drive/v3/files/{file_id}",
                               params={"alt": "media"}, headers=headers)
            r.raise_for_status()
            name = meta.get("name", "file")
            if "." not in name:
                name += ".pdf" if mt == "application/pdf" else ".png"
            return await documents.read_bytes(r.content, name)
    r.raise_for_status()
    return f"{meta.get('name')}:\n{r.text[:6000]}"


TOOLS = {
    "gmail": [
        {"type": "function", "function": {"name": "gmail_search",
            "description": "Search the user's Gmail (read-only). Gmail search syntax works: from:, is:unread, "
                           "newer_than:2d, subject:. Returns sender, subject, date and a snippet per mail.",
            "parameters": {"type": "object", "properties": {"query": {"type": "string"},
                           "limit": {"type": "integer"}}, "required": ["query"]}}},
        {"type": "function", "function": {"name": "gmail_read",
            "description": "Read one mail in full, by the id gmail_search gave.",
            "parameters": {"type": "object", "properties": {"message_id": {"type": "string"}},
                           "required": ["message_id"]}}},
    ],
    "calendar": [
        {"type": "function", "function": {"name": "calendar_events",
            "description": "The user's Google Calendar events between two dates (read-only). Defaults to the "
                           "next 7 days. Dates as YYYY-MM-DD or ISO datetimes; optional text query.",
            "parameters": {"type": "object", "properties": {"start": {"type": "string"}, "end": {"type": "string"},
                           "query": {"type": "string"}}}}},
    ],
    "drive": [
        {"type": "function", "function": {"name": "drive_search",
            "description": "Search the user's Google Drive by text (read-only); empty query = recent files.",
            "parameters": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}}},
        {"type": "function", "function": {"name": "drive_read",
            "description": "Read a Drive file's text (Docs, Sheets, Slides, text, and PDFs or scans via Sarvam Document AI), by the id drive_search gave.",
            "parameters": {"type": "object", "properties": {"file_id": {"type": "string"}},
                           "required": ["file_id"]}}},
    ],
}
async def apple_calendar_events(**kw) -> str:
    return await asyncio.to_thread(connect_apple.events, **kw)


async def _oauth_token(service: str) -> str:
    data = _load()
    rec = data.get(service) or {}
    if not rec:
        raise RuntimeError("not connected")
    new = await connect_oauth.refresh(service, rec)
    if new is not rec:
        data[service] = new
        _save(data)
    return new["access_token"]


TOOLS.update(connect_oauth.TOOLS)
TOOLS["github"] = connect_github.TOOLS
TOOLS["apple_calendar"] = connect_apple.TOOLS
RUN = {"gmail_search": gmail_search, "gmail_read": gmail_read, "calendar_events": calendar_events,
       "drive_search": drive_search, "drive_read": drive_read, "apple_calendar_events": apple_calendar_events,
       **connect_github._make(lambda: _load().get("github", {}).get("token", "")),
       **connect_oauth.make(_oauth_token)}


def tools() -> list[dict]:
    """Tools for the services that are connected right now."""
    st = status()
    return [t for s, ts in TOOLS.items() if st[s]["connected"] for t in ts]
