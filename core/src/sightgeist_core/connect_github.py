"""GitHub connection: device-flow sign-in (no redirect server) and read-only tools.

The app shows a short code, the browser opens github.com/login/device, the user types the code
and allows access, and we poll until GitHub hands over a token. GitHub has no read-only scope for
private repos, so the token *could* write; every tool here only reads.
"""

from __future__ import annotations

import asyncio
import os
import time
import webbrowser
from typing import Awaitable, Callable

import httpx

SCOPE = "repo read:user notifications"
API = "https://api.github.com"


def configured() -> bool:
    return bool(os.getenv("GITHUB_CLIENT_ID"))


async def sign_in(on_code: Callable[[str, str], Awaitable[None]], timeout: float = 600) -> dict:
    """Run the device flow; returns {"token", "login"}. on_code(code, url) shows the code."""
    cid = os.getenv("GITHUB_CLIENT_ID", "")
    if not cid:
        raise RuntimeError("GitHub sign-in isn't set up (GITHUB_CLIENT_ID missing).")
    head = {"Accept": "application/json"}
    async with httpx.AsyncClient(timeout=20, headers=head) as http:
        r = await http.post("https://github.com/login/device/code", data={"client_id": cid, "scope": SCOPE})
        if r.status_code == 404:
            raise RuntimeError("GitHub doesn't know this client ID: check GITHUB_CLIENT_ID.")
        r.raise_for_status()
        d = r.json()
        if "device_code" not in d:
            raise RuntimeError(f"GitHub refused: {d.get('error_description') or d.get('error')}"
                               " (is Device Flow enabled on the OAuth app?)")
        await on_code(d["user_code"], d["verification_uri"])
        webbrowser.open(d["verification_uri"])
        wait, end = d.get("interval", 5), time.time() + min(timeout, d.get("expires_in", 900))
        while time.time() < end:
            await asyncio.sleep(wait)
            t = (await http.post("https://github.com/login/oauth/access_token", data={
                "client_id": cid, "device_code": d["device_code"],
                "grant_type": "urn:ietf:params:oauth:grant-type:device_code"})).json()
            if "access_token" in t:
                me = await http.get(f"{API}/user", headers={"Authorization": f"Bearer {t['access_token']}"})
                return {"token": t["access_token"], "login": me.json().get("login", "") if me.is_success else ""}
            err = t.get("error")
            if err == "slow_down":
                wait += 5
            elif err == "access_denied":
                raise RuntimeError("GitHub sign-in was cancelled.")
            elif err != "authorization_pending":
                raise RuntimeError(f"GitHub sign-in failed: {t.get('error_description') or err}")
    raise RuntimeError("GitHub code expired; try Connect again.")


async def revoke(token: str) -> None:
    """Best effort: GitHub needs the client secret to revoke; without it the token is just dropped."""
    cid, secret = os.getenv("GITHUB_CLIENT_ID", ""), os.getenv("GITHUB_CLIENT_SECRET", "")
    if not (cid and secret):
        return
    try:
        async with httpx.AsyncClient(timeout=10) as http:
            await http.request("DELETE", f"{API}/applications/{cid}/grant", auth=(cid, secret),
                               json={"access_token": token})
    except httpx.HTTPError:
        pass


def _make(token_fn: Callable[[], str]):
    async def get(path: str, **params) -> object:
        async with httpx.AsyncClient(timeout=20) as http:
            r = await http.get(API + path, params={k: v for k, v in params.items() if v is not None},
                               headers={"Authorization": f"Bearer {token_fn()}",
                                        "Accept": "application/vnd.github+json"})
        if r.status_code == 401:
            raise RuntimeError("GitHub access was removed: reconnect it in Connections.")
        if r.status_code == 404:
            raise RuntimeError("not found (or no access)")
        r.raise_for_status()
        return r.json()

    async def github_notifications(all: bool = False) -> str:
        items = await get("/notifications", all="true" if all else None, per_page=20)
        if not items:
            return "no notifications"
        return "\n".join(f"- {n['repository']['full_name']} | {n['subject']['type']} | {n['subject']['title']}"
                         f" | {n['reason']} | {n['updated_at'][:10]}" for n in items)

    async def github_search(query: str) -> str:
        d = await get("/search/issues", q=query, per_page=12)
        items = d.get("items", [])
        if not items:
            return "nothing matched"
        return "\n".join(
            f"- {i['repository_url'].split('/repos/')[1]}#{i['number']} | "
            f"{'PR' if 'pull_request' in i else 'issue'} {i['state']} | {i['title']} | by {i['user']['login']}"
            for i in items)

    async def github_repos() -> str:
        items = await get("/user/repos", sort="pushed", per_page=20)
        return "\n".join(f"- {r['full_name']}{' (private)' if r['private'] else ''} | ★{r['stargazers_count']}"
                         f" | pushed {r['pushed_at'][:10]} | {(r.get('description') or '')[:80]}" for r in items)

    async def github_read(repo: str, number: int) -> str:
        i = await get(f"/repos/{repo}/issues/{number}")
        comments = await get(f"/repos/{repo}/issues/{number}/comments", per_page=10)
        kind = "PR" if "pull_request" in i else "Issue"
        out = [f"{kind} {repo}#{number} ({i['state']}) by {i['user']['login']}: {i['title']}",
               (i.get("body") or "")[:2500]]
        out += [f"--- {c['user']['login']}: {(c.get('body') or '')[:500]}" for c in comments]
        return "\n".join(out)

    return {"github_notifications": github_notifications, "github_search": github_search,
            "github_repos": github_repos, "github_read": github_read}


TOOLS = [
    {"type": "function", "function": {"name": "github_notifications",
        "description": "The user's unread GitHub notifications (read-only). all=true includes read ones.",
        "parameters": {"type": "object", "properties": {"all": {"type": "boolean"}}}}},
    {"type": "function", "function": {"name": "github_search",
        "description": "Search GitHub issues and pull requests with GitHub search syntax, e.g. "
                       "'is:pr is:open author:@me', 'repo:owner/name is:issue bug'. Read-only.",
        "parameters": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}}},
    {"type": "function", "function": {"name": "github_repos",
        "description": "The user's GitHub repositories, most recently pushed first.",
        "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {"name": "github_read",
        "description": "Read one issue or pull request with its comments, e.g. repo='owner/name', number=12.",
        "parameters": {"type": "object", "properties": {"repo": {"type": "string"}, "number": {"type": "integer"}},
                       "required": ["repo", "number"]}}},
]
