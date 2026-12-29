"""Background jobs on Sarvam Managed Agents.

Work that doesn't need the user's screen (research, comparisons, reports, number-crunching, making
a PDF or a spreadsheet) goes to a "Sightgeist Background" agent that Sarvam hosts: it has web search
and a sandbox that runs code and writes files. The agent lives on the user's own Sarvam account:
the first job creates and deploys it with their key, later jobs reuse it by name. Sightgeist and the
pill stay free while it works; the answer arrives as a message, files land in ~/Downloads/Sightgeist,
and a signed-in user also gets it on their phone.
"""

from __future__ import annotations

import asyncio
import re
import hashlib
import logging
import time
from pathlib import Path
from typing import Awaitable, Callable

import httpx

log = logging.getLogger(__name__)

Emit = Callable[[dict], Awaitable[None]]

NAME = "Sightgeist Background"
MODEL = "deepseekv4.1-flash-1017"
INSTRUCTIONS = """You are Sightgeist's background worker. The user's desktop assistant handed you a job
that doesn't need their screen. Do it completely on your own: search the web for anything current,
use the sandbox to calculate, compare and make files (PDF, CSV, XLSX, charts) when a file would help.
Never ask questions: make sensible assumptions and state them in one line.
Reply with a short, skimmable result (under 150 words: the answer first, then key points), and name
any files you made. Files you make are delivered to the user's computer automatically (Downloads ›
Sightgeist): never tell them to save, download or move them, and never mention sandbox paths or folders. Cite sources briefly. Prices in INR for Indian users unless told otherwise."""
VERSION = hashlib.sha256((INSTRUCTIONS + MODEL).encode()).hexdigest()[:8]  # new instructions -> new version
MAX_WAIT = 8 * 60
OUT = Path.home() / "Downloads" / "Sightgeist"

_agent_ids: dict[str, str] = {}  # per key: one agent per Sarvam account
_running: set[asyncio.Task] = set()


def _client(key: str):
    from sarvam_managed_agents import SarvamManagedAgents
    return SarvamManagedAgents(api_key=key)


def _agent(key: str):
    """The user's background agent: found by name, or created and deployed the first time."""
    s = _client(key)
    if key in _agent_ids:
        return s.agents.get(_agent_ids[key])
    found = next((a for a in s.agents.list().data if a.name == NAME), None)
    agent = s.agents.get(found.id) if found else s.agents.create(
        name=NAME, instructions=INSTRUCTIONS,
        settings={"model": MODEL, "builtin_tools": {"sandbox": True, "web_search": True}})
    note = f"sightgeist {VERSION}"
    if found:  # bring an older one up to date
        try:
            agent.instructions.update(instructions=INSTRUCTIONS)
        except Exception as e:
            log.debug("instructions update: %s", e)
    try:
        v = agent.versions.save(note=note)
        number = getattr(v, "version", None) or getattr(getattr(v, "data", None), "version", None) or 1
        agent.deploy(version=number)
    except Exception as e:  # 409: nothing changed, the live version is already this one
        log.debug("save/deploy: %s", e)
    _agent_ids[key] = agent.id
    return agent


def _run(key: str, task: str) -> tuple[str, list[Path]]:
    agent = _agent(key)
    session = agent.sessions.create()
    task += ("\n\n(Any file you make is copied to the user's computer automatically, into Downloads › Sightgeist. "
             "Don't tell them to save, download or move it, and don't mention folders or sandbox paths.)")
    status = session.turns.create(input=task, max_wait=MAX_WAIT)
    if status.status != "completed":
        return f"The background job stopped ({status.status}).", []
    turn = session.turns.get(status.id)
    texts = [p["text"] for m in turn.output for p in m.parts if p.get("type") == "text"]
    text = re.sub(r"\s*\[cite:[^\]]*\],?", "", texts[-1] if texts else "").strip()
    files: list[Path] = []
    try:
        arts = [a for a in session.artifacts.list().data if getattr(a, "role", "output") == "output"]
    except Exception:
        arts = []
    if arts:
        OUT.mkdir(parents=True, exist_ok=True)
    for a in arts[:6]:
        try:
            link = session.artifacts.download_url(a.artifact_id)
            url = link if isinstance(link, str) else getattr(link, "url", None) or link.data.url
            data = httpx.get(url, timeout=60, follow_redirects=True).content
            path = OUT / Path(a.original_name).name
            if path.exists():
                path = path.with_name(f"{path.stem} {time.strftime('%H%M%S')}{path.suffix}")
            path.write_bytes(data)
            files.append(path)
        except Exception as e:
            log.warning("couldn't download %s: %s", getattr(a, "original_name", "?"), e)
    return text, files


def _out_of_credit(key: str) -> bool:
    """A failed job doesn't say why; one tiny chat call does (402 = the balance is gone)."""
    try:
        r = httpx.post("https://api.sarvam.ai/v2/chat/completions", timeout=15,
                       headers={"api-subscription-key": key, "content-type": "application/json"},
                       json={"model": "sarvam-105b", "messages": [{"role": "user", "content": "hi"}], "max_tokens": 1})
        return r.status_code == 402 or "balance" in r.text.lower() and r.status_code >= 400
    except Exception:
        return False


def _run_any(keys, task: str) -> tuple[str, list[Path]]:
    """Run on the first key with credit left; a key that's out is marked, like the chat does."""
    last = "no Sarvam key left with credit"
    for _ in range(3):
        try:
            name, key = keys.current()
        except Exception:
            break
        try:
            text, files = _run(key, task)
            if not text.startswith("The background job stopped") or not _out_of_credit(key):
                return text, files
        except Exception as e:
            if "402" not in str(e) and "BALANCE" not in str(e).upper():
                raise
        log.warning("background: %s is out of credit, trying the next key", name)
        keys.mark_exhausted(name)
    return f"The background job couldn't run: {last}.", []


# Where a job runs (Settings → Background tasks): "auto", "servers" or "cowork".
# Cowork has a sandbox (files, code) but costs far more credit; Sightgeist's servers run the same
# research-and-write job with DeepSeek for the price of the chat tokens, text answers only.
NEEDS_SANDBOX = re.compile(r"\b(pdfs?|xlsx|excel|spreadsheets?|csv|docx|word file|pptx|slides?|charts?|graphs?|plot|"
                           r"diagrams?|(?<!pin )(?<!zip )(?<!postal )(?<!dress )(?<!promo )(?<!discount )(?<!coupon )(?<!qr )code|"
                           r"scripts?|python|calculat\w*|simulat\w*|crunch|dataset|files?(?! (?:my |an? )?(?:itr|taxes|complaint|returns?))(?<!to file))\b", re.I)


def route(task: str) -> str:
    """'servers' or 'cowork' for this job, from the setting (signed out: always Cowork)."""
    from . import account, prefs
    choice = prefs.load().get("background", "auto")
    if not account.signed_in() or choice == "cowork":
        return "cowork"
    if choice == "servers":
        return "servers"
    return "cowork" if NEEDS_SANDBOX.search(task) else "servers"


def _save_table(text: str, title: str) -> list[Path]:
    """The first markdown table in a server answer, saved as a CSV (the servers can't make files)."""
    rows: list[str] = []
    for line in (l.strip() for l in text.splitlines()):
        if line.startswith("|"):
            rows.append(line)
        elif len(rows) > 2:  # the first table ended: a second one has other columns
            break
        else:
            rows = []
    rows = [r for r in rows if not re.fullmatch(r"\|[\s:|-]+\|", r)]
    if len(rows) < 2:
        return []
    import csv
    OUT.mkdir(parents=True, exist_ok=True)
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "", title).strip(" .")[:60] or "table"  # Hindi vowel signs stay
    path = OUT / f"{name}.csv"
    if path.exists():
        path = OUT / f"{name} {time.strftime('%H%M%S')}.csv"
    with path.open("w", newline="", encoding="utf-8-sig") as f:  # the BOM: Excel reads ₹ and Hindi right
        w = csv.writer(f)
        for r in rows:
            w.writerow([re.sub(r"\*\*|\[([^\]]*)\]\([^)]*\)", r"\1", c).strip() for c in r.strip("|").split("|")])
    return [path]


async def _run_server(task: str, title: str) -> tuple[str, list[Path]]:
    """Hand the job to Sightgeist's servers and wait for the answer."""
    from . import account
    job = await account._call("POST", "/api/jobs", json={"task": task, "title": title})
    if not job or "id" not in job:
        raise RuntimeError("the server didn't take the job (signed out?)")
    t, misses = time.time(), 0
    while time.time() - t < MAX_WAIT + 120:
        await asyncio.sleep(5)
        try:
            j = await account._call("GET", f"/api/jobs/{job['id']}")
        except Exception:
            misses += 1  # one dropped request isn't a failed job (Auto would pay for it again on Cowork)
            if misses >= 6:
                raise
            continue
        if j is None:
            raise RuntimeError("signed out while the job was running")
        misses = 0
        if j.get("state") == "done":
            text = j.get("result") or ""
            return text, (_save_table(text, title) if NEEDS_SANDBOX.search(task) else [])
        if j.get("state") == "failed":
            raise RuntimeError(j.get("result") or "the server job failed")
    raise RuntimeError("the server job took too long")


async def start(keys, task: str, title: str, emit: Emit, mode: str) -> str:
    """Hand the job off and return at once; the result arrives as its own message later."""
    async def job() -> None:
        t = time.time()
        await emit({"type": "background", "state": "running", "title": title})
        try:
            if where == "servers":
                try:
                    text, files = await _run_server(task, title)
                except Exception as e:
                    from . import prefs
                    if prefs.load().get("background", "auto") == "servers":
                        raise  # the user chose never to spend Cowork credit
                    log.warning("server job failed (%s), running it on Cowork", e)  # Auto: Cowork still gets it done
                    text, files = await asyncio.to_thread(_run_any, keys, task)
            else:
                text, files = await asyncio.to_thread(_run_any, keys, task)
        except Exception as e:
            log.exception("background job failed")
            text, files = f"⚠️ The background job \"{title}\" failed: {str(e)[:160]}", []
        took = time.time() - t
        log.info("background job done in %.0fs: %s (%d files)", took, title, len(files))
        body = f"**Done in the background: {title}**\n\n{text}"
        if files:
            body += "\n\n📎 " + ", ".join(f"`{f.name}`" for f in files) + " in Downloads › Sightgeist"
        await emit({"type": "background", "state": "done", "title": title,
                    "files": [str(f) for f in files]})
        if mode == "cv":
            await emit({"type": "draw", "mark": {"kind": "note", "id": f"bg-{int(t)}", "text": body,
                                                 "choices": ["Open the file" if files else "Tell me more"]}})
        await emit({"type": "reply", "text": body, "after_tools": False, "spoken": False, "shown": mode == "cv",
                    "background": True})
        try:
            from . import account
            account.share_nudge(f"Done: {title}", body[:1500])  # phone too, when signed in
        except Exception as e:
            log.debug("phone notify: %s", e)
        if files:
            import subprocess
            import sys
            if sys.platform == "darwin":
                subprocess.run(["open", "-R", str(files[0])])  # show it in Finder
    from . import safety
    task, title = safety.redact(task), safety.redact(title)  # the job goes to a model elsewhere
    where = route(task)
    log.info("background job on %s: %s", where, title)
    running = asyncio.create_task(job())
    _running.add(running)  # asyncio only keeps a weak reference: don't lose a job halfway
    running.add_done_callback(_running.discard)
    on = "Sightgeist's servers" if where == "servers" else "Sarvam Managed Agents"
    return (f"started in the background on {on} (\"{title}\"). The result will arrive as its "
            "own message in a minute or two. Tell the user in one short line that you're on it and they can "
            "carry on; don't wait for it and don't do the job yourself.")


TOOL = {"type": "function", "function": {"name": "background_job", "description":
    "Hand a self-contained job to Sightgeist's background worker (a Sarvam-hosted agent with web search and "
    "a sandbox that runs code and makes files). USE IT, without being asked, for work that does NOT need the "
    "user's screen and takes more than a few steps: research and comparisons (\"best laptops under ₹80k\"), "
    "reports and summaries of topics, trip plans, calculations, making a PDF/CSV/spreadsheet/chart. "
    "Don't use it for anything on the user's computer (their apps, open pages, files, clicking, typing) or for "
    "quick questions you can answer in one go. The job runs on its own; you return immediately.",
    "parameters": {"type": "object", "properties": {
        "task": {"type": "string", "description": "the full job, self-contained: everything the worker needs to know (it can't see the chat or the screen), including the user's location/preferences if relevant"},
        "title": {"type": "string", "description": "2-5 word name, e.g. 'Laptops under ₹80k'"}},
        "required": ["task", "title"]}}}


WATCH_TOOLS = [
    {"type": "function", "function": {"name": "add_watch", "description":
        "Keep watch on something for the user and report news with every good-morning and good-evening check-in "
        "(\"keep a competition watch for ML competitions\", \"tell me when new open-source models come out\"). "
        "A Sarvam-hosted agent with web search does the checking, even when this computer is off.",
        "parameters": {"type": "object", "properties": {
            "task": {"type": "string", "description": "what to watch, self-contained, with the user's interests and location if relevant"},
            "title": {"type": "string", "description": "2-4 words"}}, "required": ["task", "title"]}}},
    {"type": "function", "function": {"name": "list_watches", "description": "List what the user is watching.",
                                      "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {"name": "stop_watch", "description": "Stop a watch by its id.",
                                      "parameters": {"type": "object", "properties": {"id": {"type": "number"}}, "required": ["id"]}}},
]


async def watch(name: str, args: dict) -> str:
    """Watches live in the account (the check-ins come from there), so they need sign-in."""
    from . import account
    if not account.signed_in():
        return "error: watches need a Sightgeist account. Tell the user to sign in under Settings › Account first."
    if name == "add_watch":
        r = await account._call("POST", "/api/watches", json=args)
    elif name == "stop_watch":
        r = await account._call("DELETE", f"/api/watches/{int(args.get('id', 0))}")
    else:
        r = await account._call("GET", "/api/watches")
    return (r or {}).get("result", "error: the account didn't answer")
