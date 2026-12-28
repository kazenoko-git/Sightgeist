"""Links Sightgeist read off the screen can come back with one character wrong ("smriti-ten-pi.vercel.app"
read as "smriti-ten-pi-vercel.app"). Before a link is shown or opened, check its site exists; if not,
try the likely misreadings (a dash that was a dot) and keep the one that does."""

from __future__ import annotations

import asyncio
import re
import socket

URL = re.compile(r"(https?://)([A-Za-z0-9.-]+\.[A-Za-z]{2,})")


def _resolves(host: str) -> bool:
    try:
        socket.getaddrinfo(host, 443)
        return True
    except OSError:
        return False


def _repair(host: str) -> str:
    if _resolves(host):
        return host
    dashes = [i for i, c in enumerate(host) if c == "-"]
    for i in reversed(dashes[-6:]):  # the last dash first: "-vercel.app", "-github.io"
        cand = host[:i] + "." + host[i + 1:]
        if _resolves(cand):
            return cand
    return host


async def fix(text: str, timeout: float = 3.0) -> str:
    """The text with every link's site checked and, where it doesn't exist, repaired."""
    hosts = {m.group(2) for m in URL.finditer(text)}
    if not hosts:
        return text
    try:
        fixed = dict(zip(hosts, await asyncio.wait_for(
            asyncio.gather(*(asyncio.to_thread(_repair, h) for h in hosts)), timeout)))
    except asyncio.TimeoutError:
        return text
    return URL.sub(lambda m: m.group(1) + fixed.get(m.group(2), m.group(2)), text)
