"""Browser sign-in for Outlook (Microsoft), Spotify, Dropbox and Notion, and their tools.

Same idea as the Google sign-in: the browser opens the service's own page, the reply comes back
to http://127.0.0.1:53682 (or localhost for Microsoft) on this machine only, and PKCE makes a
stolen code useless. The port is fixed because Spotify, Dropbox and Notion want the exact
address registered. Tokens are kept with the others in connections.json.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import os
import secrets
import time
import urllib.parse
import webbrowser
from typing import Callable

import httpx

PORT = 53682

PROVIDERS = {
    "outlook": {
        "name": "Outlook", "env": "MICROSOFT_CLIENT_ID", "secret": None, "host": "localhost",
        "auth": "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        "token": "https://login.microsoftonline.com/common/oauth2/v2.0/token",
        "scope": "offline_access User.Read Mail.Read Calendars.Read",
    },
    "spotify": {
        "name": "Spotify", "env": "SPOTIFY_CLIENT_ID", "secret": None, "host": "127.0.0.1",
        "auth": "https://accounts.spotify.com/authorize", "token": "https://accounts.spotify.com/api/token",
        "scope": "user-read-playback-state user-modify-playback-state user-read-currently-playing",
    },
    "dropbox": {
        "name": "Dropbox", "env": "DROPBOX_CLIENT_ID", "secret": None, "host": "127.0.0.1",
        "auth": "https://www.dropbox.com/oauth2/authorize", "token": "https://api.dropboxapi.com/oauth2/token",
        "scope": "account_info.read files.metadata.read files.content.read", "extra": {"token_access_type": "offline"},
    },
    "notion": {
        "name": "Notion", "broker": True, "env": "NOTION_CLIENT_ID", "secret": "NOTION_CLIENT_SECRET", "host": "localhost",
        "auth": "https://api.notion.com/v1/oauth/authorize", "token": "https://api.notion.com/v1/oauth/token",
        "scope": None, "extra": {"owner": "user"},
    },
    "slack": {  # Slack only redirects to https: the site's page hands the reply on to 127.0.0.1
        "name": "Slack", "broker": True, "env": "SLACK_CLIENT_ID", "secret": "SLACK_CLIENT_SECRET", "host": "127.0.0.1",
        "redirect": "https://sightgeist.wingit.tech/oauth/slack",
        "auth": "https://slack.com/oauth/v2/authorize", "token": "https://slack.com/api/oauth.v2.access",
        "scope": None, "pkce": False, "secret_in_form": True,
        "extra": {"user_scope": "search:read channels:read channels:history groups:read groups:history "
                                "im:read im:history mpim:read mpim:history users:read"},
    },
    "linkedin": {  # LinkedIn lets apps post as you and read your name; not your feed or messages
        "name": "LinkedIn", "broker": True, "env": "LINKEDIN_CLIENT_ID", "secret": "LINKEDIN_CLIENT_SECRET", "host": "localhost",
        "auth": "https://www.linkedin.com/oauth/v2/authorization",
        "token": "https://www.linkedin.com/oauth/v2/accessToken",
        "scope": "openid profile w_member_social", "pkce": False, "secret_in_form": True,
    },
}

# Trades a sign-in code for a token for apps whose secret can't ship inside Sightgeist
# (site/worker.js holds them as Cloudflare secrets; nothing is stored there).
BROKER = os.getenv("SIGHTGEIST_BROKER", "https://sightgeist.wingit.tech/oauth/token")

# The sign-in still waiting for its reply, if any: a new one cancels it and takes the port.
_pending: dict = {}

_PAGE = ("<html><body style='font:16px -apple-system,Segoe UI,sans-serif;background:#1c1c1e;color:#eee;"
         "display:grid;place-items:center;height:90vh'><div>{msg}</div></body></html>")


def redirect(service: str) -> str:
    return PROVIDERS[service].get("redirect") or f"http://{PROVIDERS[service]['host']}:{PORT}/callback"


def configured(service: str) -> bool:
    p = PROVIDERS[service]
    # broker: without a local secret, the site adds it (the secret lives in Cloudflare, not in the app)
    return bool(os.getenv(p["env"])) and (not p["secret"] or bool(os.getenv(p["secret"])) or p.get("broker", False))


async def sign_in(service: str, timeout: float = 300) -> dict:
    """Returns the token record to store: access/refresh token, expiry, account name."""
    p = PROVIDERS[service]
    cid = os.getenv(p["env"], "")
    if not configured(service):
        raise RuntimeError(f"{p['name']} sign-in isn't set up ({p['env']} missing).")
    got: asyncio.Future = asyncio.get_running_loop().create_future()

    async def handle(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        line = (await reader.readline()).decode(errors="ignore")
        q = urllib.parse.parse_qs(urllib.parse.urlparse(line.split(" ")[1] if " " in line else "/").query)
        ok = "code" in q
        body = _PAGE.format(msg=f"{p['name']} is connected. You can close this tab and go back to Sightgeist."
                            if ok else "Sign-in was cancelled. You can close this tab.")
        writer.write(f"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {len(body.encode())}"
                     f"\r\nConnection: close\r\n\r\n{body}".encode())
        await writer.drain()
        writer.close()
        if not got.done() and ("code" in q or "error" in q):
            got.set_result(q)

    old = _pending.pop("now", None)
    if old:  # e.g. the service showed an error page and never called back
        fut, srv = old
        if not fut.done():
            fut.set_exception(RuntimeError("Replaced by a new sign-in."))
        srv.close()
        await srv.wait_closed()
    server = None
    for hosts in (["127.0.0.1", "::1"], "127.0.0.1"):  # both loopbacks: "localhost" may be either
        try:
            server = await asyncio.start_server(handle, hosts, PORT)
            break
        except OSError:
            continue
    if server is None:
        raise RuntimeError(f"Port {PORT} is in use by another app. Close it and try again.")
    _pending["now"] = (got, server)
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    state = secrets.token_urlsafe(16)
    params = {"client_id": cid, "redirect_uri": redirect(service), "response_type": "code", "state": state,
              **p.get("extra", {})}
    if p.get("pkce", True):
        params |= {"code_challenge": challenge, "code_challenge_method": "S256"}
    if p["scope"]:
        params["scope"] = p["scope"]
    webbrowser.open(p["auth"] + "?" + urllib.parse.urlencode(params))
    try:
        q = await asyncio.wait_for(got, timeout)
    finally:
        server.close()
        if _pending.get("now", (None,))[0] is got:
            _pending.pop("now")
    if q.get("state", [""])[0] != state:
        raise RuntimeError("Sign-in reply didn't match; try again.")
    if "error" in q:
        raise RuntimeError("Sign-in was cancelled.")
    form = {"grant_type": "authorization_code", "code": q["code"][0], "redirect_uri": redirect(service)}
    if p.get("pkce", True):
        form["code_verifier"] = verifier
    async with httpx.AsyncClient(timeout=20) as http:
        if p.get("broker") and not os.getenv(p["secret"]):
            r = await http.post(BROKER, json={"service": service, "code": form["code"],
                                              "redirect_uri": form["redirect_uri"]})
        elif p.get("secret_in_form"):  # LinkedIn: id + secret in the form body
            r = await http.post(p["token"], data={**form, "client_id": cid, "client_secret": os.getenv(p["secret"], "")})
        elif p["secret"]:  # Notion: client id + secret as basic auth, JSON body
            r = await http.post(p["token"], json=form, auth=(cid, os.getenv(p["secret"], "")))
        else:
            r = await http.post(p["token"], data={**form, "client_id": cid})
        if not r.is_success:
            raise RuntimeError(f"{p['name']} refused the sign-in: {r.text[:160]}")
        tok = r.json()
        if service == "slack":  # Slack: 200 even on failure; the user token sits under authed_user
            if not tok.get("ok"):
                raise RuntimeError(f"Slack refused the sign-in: {tok.get('error')}")
            tok = {**tok["authed_user"], "team": tok.get("team", {})}
        rec = _record(tok)
        rec["account"] = await _account(service, http, rec["access_token"], tok)
    return rec


def _record(tok: dict, old: dict | None = None) -> dict:
    old = old or {}
    exp = tok.get("expires_in")
    return {"access_token": tok["access_token"],
            "refresh_token": tok.get("refresh_token") or old.get("refresh_token", ""),
            "expires": time.time() + exp - 60 if exp else 0, "account": old.get("account", "")}


async def _account(service: str, http: httpx.AsyncClient, token: str, tok: dict) -> str:
    h = {"Authorization": f"Bearer {token}"}
    try:
        if service == "outlook":
            d = (await http.get("https://graph.microsoft.com/v1.0/me", headers=h)).json()
            return d.get("mail") or d.get("userPrincipalName", "")
        if service == "spotify":
            d = (await http.get("https://api.spotify.com/v1/me", headers=h)).json()
            return d.get("display_name") or d.get("id", "")
        if service == "dropbox":
            d = (await http.post("https://api.dropboxapi.com/2/users/get_current_account", headers=h)).json()
            return d.get("email", "")
        if service == "notion":
            return tok.get("workspace_name", "")
        if service == "slack":
            d = (await http.get("https://slack.com/api/auth.test", headers=h)).json()
            return f"{d.get('user', '')} in {d.get('team', '')}".strip()
        if service == "linkedin":
            d = (await http.get("https://api.linkedin.com/v2/userinfo", headers=h)).json()
            return d.get("name", "") + "|" + d.get("sub", "")  # name shown; sub is needed to post
    except (httpx.HTTPError, ValueError):
        pass
    return ""


async def refresh(service: str, rec: dict) -> dict:
    """A fresh access token if this one expired (Notion's never do)."""
    if not rec.get("expires") or time.time() < rec["expires"]:
        return rec
    p = PROVIDERS[service]
    async with httpx.AsyncClient(timeout=20) as http:
        r = await http.post(p["token"], data={"grant_type": "refresh_token", "refresh_token": rec["refresh_token"],
                                              "client_id": os.getenv(p["env"], "")})
    if service == "linkedin" or not r.is_success:  # LinkedIn tokens last 60 days, then sign in again
        raise RuntimeError(f"{p['name']} access expired or was removed: reconnect it in Connections.")
    return _record(r.json(), rec)


# ---------- tools ----------

def make(token: Callable[[str], "asyncio.Future[str]"]) -> dict:
    """token(service) -> a valid access token. Returns {tool name: coroutine function}."""

    async def call(service: str, method: str, url: str, **kw) -> httpx.Response:
        h = {"Authorization": f"Bearer {await token(service)}", **kw.pop("headers", {})}
        async with httpx.AsyncClient(timeout=20) as http:
            r = await http.request(method, url, headers=h, **kw)
        if r.status_code == 401:
            raise RuntimeError(f"{PROVIDERS[service]['name']} access was removed: reconnect it in Connections.")
        if r.status_code == 403 and service == "spotify":  # pass on Spotify's own reason
            try:
                why = r.json().get("error", {}).get("message") or r.text
            except ValueError:
                why = r.text
            raise RuntimeError(f"Spotify refused: {why[:200]}")
        return r

    # --- Outlook (Microsoft Graph) ---
    async def outlook_search(query: str = "") -> str:
        params = {"$top": "10", "$select": "id,subject,from,receivedDateTime,isRead,bodyPreview"}
        if query:
            params["$search"] = f'"{query}"'
        else:
            params["$orderby"] = "receivedDateTime desc"
        r = await call("outlook", "GET", "https://graph.microsoft.com/v1.0/me/messages", params=params,
                       headers={"ConsistencyLevel": "eventual"})
        r.raise_for_status()
        items = r.json().get("value", [])
        if not items:
            return "no mail matched"
        return "\n".join(
            f"- id {m['id']}{'' if m.get('isRead') else ' (unread)'} | {m.get('receivedDateTime', '')[:16]} | from "
            f"{(m.get('from') or {}).get('emailAddress', {}).get('name', '')} | {m.get('subject', '')}\n"
            f"  {(m.get('bodyPreview') or '')[:160]}" for m in items)

    async def outlook_read(message_id: str) -> str:
        r = await call("outlook", "GET", f"https://graph.microsoft.com/v1.0/me/messages/{message_id}",
                       params={"$select": "subject,from,toRecipients,receivedDateTime,body"},
                       headers={"Prefer": 'outlook.body-content-type="text"'})
        r.raise_for_status()
        m = r.json()
        return (f"From: {(m.get('from') or {}).get('emailAddress', {}).get('address', '')}\n"
                f"Date: {m.get('receivedDateTime', '')}\nSubject: {m.get('subject', '')}\n\n"
                f"{(m.get('body') or {}).get('content', '')[:4000]}")

    async def outlook_events(start: str | None = None, end: str | None = None) -> str:
        from datetime import datetime, timedelta, timezone
        now = datetime.now().astimezone()
        def when(v: str | None, default: datetime, end_of_day: bool = False) -> str:
            if not v:
                d = default
            else:
                try:
                    d = datetime.fromisoformat(v if "T" in v else v + ("T23:59:59" if end_of_day else "T00:00:00"))
                except ValueError:
                    d = default
            return (d if d.tzinfo else d.astimezone()).isoformat()
        r = await call("outlook", "GET", "https://graph.microsoft.com/v1.0/me/calendarView",
                       params={"startDateTime": when(start, now), "endDateTime": when(end, now + timedelta(days=7), True),
                               "$top": "25", "$orderby": "start/dateTime",
                               "$select": "subject,start,end,location,isAllDay"})
        r.raise_for_status()
        items = r.json().get("value", [])
        if not items:
            return "no events in that range"
        def local(t: dict) -> datetime:  # Graph answers in UTC unless asked otherwise
            return datetime.fromisoformat(t["dateTime"][:19]).replace(tzinfo=timezone.utc).astimezone()
        out = []
        for e in items:
            s0, e0 = local(e["start"]), local(e["end"])
            span = " (all day)" if e.get("isAllDay") else s0.strftime(" %H:%M") + e0.strftime("–%H:%M")
            loc = (e.get("location") or {}).get("displayName")
            out.append(f"- {s0.strftime('%a %d %b')}{span} | {e.get('subject', '')}{' @ ' + loc if loc else ''}")
        return "\n".join(out)

    # --- Spotify ---
    async def spotify_now() -> str:
        r = await call("spotify", "GET", "https://api.spotify.com/v1/me/player")
        if r.status_code == 204:
            return "nothing is playing (no active Spotify device)"
        r.raise_for_status()
        d = r.json()
        item = d.get("item") or {}
        who = ", ".join(a["name"] for a in item.get("artists", []))
        return (f"{'Playing' if d.get('is_playing') else 'Paused'}: {item.get('name', '?')} by {who} "
                f"on {(d.get('device') or {}).get('name', '?')}")

    async def spotify_control(action: str) -> str:
        path = {"play": ("PUT", "play"), "pause": ("PUT", "pause"), "next": ("POST", "next"),
                "previous": ("POST", "previous")}.get(action)
        if not path:
            return "error: action must be play, pause, next or previous"
        r = await call("spotify", path[0], f"https://api.spotify.com/v1/me/player/{path[1]}")
        return _spotify_result(r, action)

    async def spotify_play(query: str, kind: str = "track") -> str:
        kind = kind if kind in ("track", "album", "artist", "playlist") else "track"
        r = await call("spotify", "GET", "https://api.spotify.com/v1/search", params={"q": query, "type": kind, "limit": 1})
        r.raise_for_status()
        found = (r.json().get(kind + "s") or {}).get("items") or []
        found = [f for f in found if f]
        if not found:
            return f"nothing on Spotify matched {query!r}"
        f = found[0]
        body = {"uris": [f["uri"]]} if kind == "track" else {"context_uri": f["uri"]}
        r = await call("spotify", "PUT", "https://api.spotify.com/v1/me/player/play", json=body)
        res = _spotify_result(r, "play")
        return f"{res}: {f['name']}" if res.startswith("done") else res

    # --- Dropbox ---
    async def dropbox_search(query: str) -> str:
        r = await call("dropbox", "POST", "https://api.dropboxapi.com/2/files/search_v2",
                       json={"query": query, "options": {"max_results": 12}})
        r.raise_for_status()
        items = [m["metadata"]["metadata"] for m in r.json().get("matches", [])]
        if not items:
            return "no files matched"
        return "\n".join(f"- {i['path_display']} | {i['.tag']}"
                         f"{' | edited ' + i['server_modified'][:10] if i.get('server_modified') else ''}" for i in items)

    async def dropbox_read(path: str) -> str:
        r = await call("dropbox", "POST", "https://content.dropboxapi.com/2/files/download",
                       headers={"Dropbox-API-Arg": _json({"path": path})})
        if r.status_code == 409:
            return "error: no such file"
        r.raise_for_status()
        from . import documents
        if documents.readable(path):
            return await documents.read_bytes(r.content, path.rsplit("/", 1)[-1])
        try:
            return f"{path}:\n{r.content[:200_000].decode()[:6000]}"
        except UnicodeDecodeError:
            return f"{path} isn't a text file, PDF, image or Word file, so I can't read it."

    # --- Notion ---
    nh = {"Notion-Version": "2022-06-28"}

    async def notion_search(query: str = "") -> str:
        r = await call("notion", "POST", "https://api.notion.com/v1/search", headers=nh,
                       json={"query": query, "page_size": 12})
        r.raise_for_status()
        items = r.json().get("results", [])
        if not items:
            return "nothing matched (only pages you shared with Sightgeist are visible)"
        return "\n".join(f"- id {i['id']} | {i['object']} | {_notion_title(i)} | edited {i.get('last_edited_time', '')[:10]}"
                         for i in items)

    async def notion_read(page_id: str) -> str:
        r = await call("notion", "GET", f"https://api.notion.com/v1/blocks/{page_id}/children",
                       headers=nh, params={"page_size": 100})
        if r.status_code == 404:
            return "error: page not found (is it shared with Sightgeist?)"
        r.raise_for_status()
        lines = []
        for b in r.json().get("results", []):
            rich = (b.get(b["type"]) or {}).get("rich_text") or []
            text = "".join(t.get("plain_text", "") for t in rich)
            if text:
                lines.append(("- " if "list" in b["type"] else "") + text)
        return "\n".join(lines)[:6000] or "(the page has no text)"

    # --- Slack (read-only, as the user) ---
    async def slack(method: str, **params) -> dict:
        r = await call("slack", "GET", f"https://slack.com/api/{method}", params=params)
        d = r.json()
        if not d.get("ok"):
            if d.get("error") in ("invalid_auth", "token_revoked", "account_inactive"):
                raise RuntimeError("Slack access was removed: reconnect it in Connections.")
            raise RuntimeError(f"Slack said {d.get('error')}")
        return d

    names: dict[str, str] = {}

    async def who(uid: str) -> str:
        if uid and uid not in names:
            try:
                u = (await slack("users.info", user=uid))["user"]
                names[uid] = u.get("real_name") or u.get("name", uid)
            except RuntimeError:
                names[uid] = uid
        return names.get(uid, uid)

    async def slack_search(query: str) -> str:
        d = await slack("search.messages", query=query, count=12, sort="timestamp")
        items = d.get("messages", {}).get("matches", [])
        if not items:
            return "no Slack messages matched"
        return "\n".join(f"- #{(m.get('channel') or {}).get('name', '?')} | {m.get('username', '')} | "
                         f"{time.strftime('%d %b %H:%M', time.localtime(float(m.get('ts', 0))))} | "
                         f"{(m.get('text') or '')[:200]}" for m in items)

    async def slack_channels() -> str:
        d = await slack("conversations.list", types="public_channel,private_channel,im,mpim",
                        exclude_archived="true", limit=60)
        out = []
        for c in d.get("channels", []):
            label = ("DM with " + await who(c.get("user", ""))) if c.get("is_im") else "#" + c.get("name", "?")
            out.append(f"- id {c['id']} | {label}")
        return "\n".join(out) or "no channels"

    async def slack_read(channel: str, limit: int = 20) -> str:
        d = await slack("conversations.history", channel=channel, limit=min(limit, 40))
        msgs = list(reversed(d.get("messages", [])))
        if not msgs:
            return "no messages"
        return "\n".join(f"{time.strftime('%d %b %H:%M', time.localtime(float(m.get('ts', 0))))} "
                         f"{await who(m.get('user', ''))}: {(m.get('text') or '')[:300]}" for m in msgs)

    async def slack_recent(hours: int = 48) -> str:
        """Latest messages across every channel and DM, in one go (fetched in parallel)."""
        since = time.time() - max(1, min(hours, 24 * 14)) * 3600
        d = await slack("conversations.list", types="public_channel,private_channel,im,mpim",
                        exclude_archived="true", limit=100)
        chans = [c for c in d.get("channels", []) if c.get("is_member", True) or c.get("is_im")]
        # the API orders by nothing useful; newest-touched first where Slack tells us
        chans.sort(key=lambda c: float(c.get("updated", 0) or 0), reverse=True)

        async def one(c):
            try:
                h = await slack("conversations.history", channel=c["id"], oldest=f"{since:.0f}", limit=8)
            except RuntimeError:
                return None
            msgs = [m for m in h.get("messages", []) if m.get("text")]
            if not msgs:
                return None
            label = ("DM with " + await who(c.get("user", ""))) if c.get("is_im") else "#" + c.get("name", "?")
            lines = [f"  {time.strftime('%d %b %H:%M', time.localtime(float(m['ts'])))} "
                     f"{await who(m.get('user', ''))}: {m['text'][:200]}" for m in reversed(msgs)]
            return float(msgs[0]["ts"]), f"{label} (id {c['id']}):\n" + "\n".join(lines)

        found = [r for r in await asyncio.gather(*(one(c) for c in chans[:30])) if r]
        if not found:
            return f"nothing new on Slack in the last {hours} hours"
        found.sort(reverse=True)
        return "\n\n".join(t for _, t in found[:12])

    # --- LinkedIn (post only) ---
    async def linkedin_post(text: str, person: str) -> str:
        r = await call("linkedin", "POST", "https://api.linkedin.com/v2/ugcPosts",
                       headers={"X-Restli-Protocol-Version": "2.0.0"}, json={
                           "author": f"urn:li:person:{person}", "lifecycleState": "PUBLISHED",
                           "specificContent": {"com.linkedin.ugc.ShareContent": {
                               "shareCommentary": {"text": text}, "shareMediaCategory": "NONE"}},
                           "visibility": {"com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC"}})
        if not r.is_success:
            return f"error: LinkedIn refused the post ({r.status_code}: {r.text[:160]})"
        return f"posted to LinkedIn (id {r.headers.get('x-restli-id', '?')})"

    return {"slack_search": slack_search, "slack_channels": slack_channels, "slack_read": slack_read,
            "slack_recent": slack_recent,
            "linkedin_post": linkedin_post, "outlook_search": outlook_search, "outlook_read": outlook_read, "outlook_events": outlook_events,
            "spotify_now": spotify_now, "spotify_control": spotify_control, "spotify_play": spotify_play,
            "dropbox_search": dropbox_search, "dropbox_read": dropbox_read,
            "notion_search": notion_search, "notion_read": notion_read}


def _spotify_result(r: httpx.Response, action: str) -> str:
    if r.status_code in (200, 202, 204):
        return f"done ({action})"
    if r.status_code == 404:
        return "error: no active Spotify device: open Spotify on this computer or your phone first"
    return f"error: Spotify said {r.status_code}"


def _notion_title(i: dict) -> str:
    for prop in (i.get("properties") or {}).values():
        if prop.get("type") == "title":
            return "".join(t.get("plain_text", "") for t in prop["title"]) or "(untitled)"
    return "".join(t.get("plain_text", "") for t in i.get("title", [])) or "(untitled)"


def _json(d: dict) -> str:
    import json
    return json.dumps(d)


def _f(name: str, desc: str, props: dict | None = None, req: list | None = None) -> dict:
    return {"type": "function", "function": {"name": name, "description": desc, "parameters": {
        "type": "object", "properties": props or {}, **({"required": req} if req else {})}}}


S = {"type": "string"}
TOOLS = {
    "outlook": [
        _f("outlook_search", "Search the user's Outlook mail (read-only); empty query = latest mail.", {"query": S}),
        _f("outlook_read", "Read one Outlook mail in full, by the id outlook_search gave.", {"message_id": S}, ["message_id"]),
        _f("outlook_events", "The user's Outlook calendar events between two dates (read-only), default next 7 days.",
           {"start": S, "end": S}),
    ],
    "spotify": [
        _f("spotify_now", "What's playing on the user's Spotify right now."),
        _f("spotify_control", "Play, pause, next or previous on the user's Spotify.",
           {"action": {"type": "string", "enum": ["play", "pause", "next", "previous"]}}, ["action"]),
        _f("spotify_play", "Search Spotify and play the best match, e.g. query='lofi beats', kind='playlist'.",
           {"query": S, "kind": {"type": "string", "enum": ["track", "album", "artist", "playlist"]}}, ["query"]),
    ],
    "dropbox": [
        _f("dropbox_search", "Search the user's Dropbox files by name (read-only).", {"query": S}, ["query"]),
        _f("dropbox_read", "Read a Dropbox file by its path: text files, and PDFs, images or Word files via Sarvam Document AI.", {"path": S}, ["path"]),
    ],
    "slack": [
        _f("slack_search", "Search the user's Slack messages (read-only). Slack search syntax works: "
           "from:@name, in:#channel, after:2026-12-20.", {"query": S}, ["query"]),
        _f("slack_recent", "What's new on Slack: the latest messages from every channel and DM at once, newest "
           "conversations first. Use this first for 'anything on Slack?' or 'did anyone message me?'.",
           {"hours": {"type": "integer", "description": "how far back, default 48"}}, []),
        _f("slack_channels", "List the user's Slack channels and DMs with their ids."),
        _f("slack_read", "Read the latest messages in one Slack channel or DM, by the id slack_channels gave.",
           {"channel": S, "limit": {"type": "integer"}}, ["channel"]),
    ],
    "linkedin": [
        _f("linkedin_post", "Post to the user's LinkedIn, publicly. First call WITHOUT confirmed: that only "
           "saves a draft; show the user the exact text and ask. Only after the user's next message says yes, "
           "call again with the same text and confirmed=true. LinkedIn can't read the feed or messages.",
           {"text": S, "confirmed": {"type": "boolean"}}, ["text"]),
    ],
    "notion": [
        _f("notion_search", "Search the Notion pages the user shared with Sightgeist; empty query = recent.", {"query": S}),
        _f("notion_read", "Read a Notion page's text by the id notion_search gave.", {"page_id": S}, ["page_id"]),
    ],
}
