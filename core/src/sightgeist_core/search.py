"""Web search through Exa: results as text in ~1 s, without touching the screen."""

from __future__ import annotations

import os

import httpx

EXA_URL = "https://api.exa.ai/search"


def available() -> bool:
    return bool((os.getenv("EXA_KEY") or os.getenv("EXA_API_KEY")))


async def search(query: str, n: int = 5) -> str:
    """Top results with title, URL and the most relevant text from each page."""
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.post(EXA_URL, headers={"x-api-key": os.getenv("EXA_KEY") or os.environ["EXA_API_KEY"]}, json={
            "query": query, "type": "auto", "numResults": n,
            "contents": {"text": {"maxCharacters": 1200}},
        })
    if r.status_code != 200:
        return f"error: search failed ({r.status_code}: {r.text[:160]})"
    results = r.json().get("results", [])
    if not results:
        return "No results."
    return "\n\n".join(
        f"[{i}] {x.get('title') or ''}\n{x.get('url')}\n{(x.get('text') or '').strip()[:1200]}"
        for i, x in enumerate(results, 1)
    )
