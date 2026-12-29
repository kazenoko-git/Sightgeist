"""One assistant brain shared by both modes.

A turn: (speech → text) → Prism decides how to reply → sarvam-105b with tools
→ events for the UI (notes on the overlay, spoken audio).
"""

from __future__ import annotations

import json
import time
import logging
from typing import Awaitable, Callable

import asyncio
import threading
import re

import sys

from . import memory, prefs, safety, search
from . import burst, connectors, documents, media, meetings, midi, proactive

if sys.platform == "darwin":
    from . import actions, vision
    from .perception import Screen
elif sys.platform == "win32":
    from . import actions_win as actions, vision
    from .perception_win import Screen
else:  # Linux: chat, voice and opening apps work; computer control not yet
    from .desktop_stub import Screen, actions, vision
from .config import STATE_DIR
from .language import NAMES, detect
from .sarvam import ACT_MODEL, Sarvam, SarvamError

log = logging.getLogger(__name__)

Emit = Callable[[dict], Awaitable[None]]

SYSTEM = """You are Sightgeist, a fast, friendly desktop assistant.
Reply in the language given as "Reply language" below. Earlier messages in other languages do not matter. If the user writes Hindi in Latin letters (Hinglish), reply in Hinglish.
Keep replies short. Plain replies support the same markdown and LaTeX as notes.
Reply language: {language}.
Mode right now: {mode}. In "cv" mode you can see and control the screen; in "persistent" mode you cannot see the screen and your plain replies appear in a chat window.

You can draw on the user's screen with the draw tool:
- note: a card with text. Supports **bold**, *italic*, `code`, "- " lists, coloured words written as [WORD]{{COLOUR}}: the text inside [ ] is what is shown, the colour goes inside {{ }} and is not shown. To show "hot" in red and "cold" in blue write: [hot]{{red}} and [cold]{{blue}}. Use this for individual words; use style.color only to colour the whole note, ==highlighted words==, and LaTeX math: $...$ inline, $$...$$ for a displayed equation on its own line. Use LaTeX for any equation. For a big topic, use several short notes (one idea each) instead of one wall of text.
- text: bare text with no card, for a label next to something.
- highlight: a circle or box around a region (x, y, w, h).
- arrow: from a mark (from=<mark id>) or a point (x1, y1) to a point (x2, y2).
- drawing: a 2D drawing you write as SVG (svg field): shapes, paths, curves, text, gradients. Use it for sketches, geometry, physics setups, molecules, icons, simple illustrations. Always include xmlns="http://www.w3.org/2000/svg" and a viewBox, lay separate objects out side by side with clear gaps, never on top of each other unless asked. Plan coordinates first: e.g. three shapes in viewBox="0 0 460 160" go in slots centred at x=80, 230, 380, each fitting inside a 120x120 box (circle r=60 at cx=80 cy=80; square x=170 y=20 w=120 h=120; triangle points="380,20 440,140 320,140"). Use colour, clear strokes (stroke-width 2-4) and readable text (font-size 14+). card=false draws it straight on the screen with no background (good for circling or sketching over something). w/h set its size on screen.
- diagram: a Mermaid diagram (flowchart, sequence, mindmap, ...). Use it when a picture explains better than words. Prefer top-down (flowchart TD), at most ~8 nodes, labels of 1-3 words. Do not repeat the diagram as text in your reply.
Every mark has an id. Use update_mark to change text, position or style ("make it red"), remove_mark or clear_marks to remove.
Style: color, background (CSS colours), size (px), bold, italic. If the user states a lasting style preference, call set_default_style.
For a simple answer you do not need any tool: just reply with text.
Screen size: {screen_w}x{screen_h} logical pixels. Place marks where they will not cover what the user is working on.
Default style: {default_style}
{cv_help}
Screen state:
{screen}"""

CV_HELP = """You can SEE the front app as a list of elements: #id role "label" (x,y,w,h) in screen pixels.
To act, call click / type_text / press_keys / scroll / open_app / open_url with element ids from the CURRENT list.
After each action you get a fresh list; ids change between lists, so always use the newest one.
To point at something, draw a highlight or arrow with target="#id" (no coordinates needed), and put notes in empty space.
Do one step at a time and check the new screen before the next. Clicking a text field only focuses it: next call type_text (with submit=true to press Return), do not click it again. The "Focused" line tells you where typing goes.
The list only has UI elements and text. For what is drawn in pixels (video frames, images, game boards, maps, charts), call look_closer: it answers with positions as (x, y) SCREEN points, ready to use. Act on pixels with click_point(x, y) or drag(x1, y1, x2, y2), copying those numbers exactly: never do arithmetic on them or guess. For small targets (e.g. pieces on a board), look_closer again with zoom set to the area (x, y, w, h in screen points) for a sharper, more precise look. To move something on a board or canvas, drag it, or click it and then click the destination; for a board game, ask look_closer ONCE for the board's top-left and bottom-right corners (and which side is at the bottom), call set_board with them, then for chess call chess_turn: Stockfish reads the move list and plays the move, never choose chess moves yourself (any square drag you make is replaced by Stockfish's move). Never click single squares, never locate squares or pieces by pixels. Ask the vision model only what you need to act (where things are, what is there), not how the page is built. Against a computer opponent, keep playing without waiting for the user: after your drag, look_closer to see the opponent's reply (the board is already set, do not set it again), then make your next move, and so on until the game ends or you run out of looks; then reply with one short line (e.g. "Played Bg3, Rd3, Qe4; your call."). Against a human, make one move and stop.
Read the user's question carefully: answer what they asked (e.g. "run a model WITH an app" means inference, not training). If unsure what they mean, ask one short question instead of guessing.
Prefer keyboard shortcuts over hunting for elements. In browsers: cmd+t new tab, cmd+l focus the address bar (then type_text the URL or search with submit=true), cmd+f find in page, cmd+[ back (on Windows cmd works as Ctrl, and back is alt+left). To look something up, use web_search and answer from the results (cite the site); only open the browser if the user wants to see the page.
If the task is about another app, switch to it with open_app first; the list shows the app currently in front. Stop and reply when the task is done.
Stay in the app the request is about: never switch to another app (a terminal, an editor, a chat app) unless the request names it, and never go full-screen or change window sizes unless asked. Websites: use open_url, don't type addresses into the browser. Before opening a site, check whether it (or a similar one, e.g. any chess site for chess) is already open: in the window in front or in a tab in the element list. If so, use that tab (click it) instead of opening a new one. Some browsers (Zen, Arc, Ardia) open a link in a small floating window instead of a tab: if that happens, expand it to a full tab first. Stop as soon as the request is done: once every part of it has happened, reply instead of taking another step. If a step did what was asked but the screen now looks unfamiliar (a new window, a different set of tabs), that is the result: finish and say what you see. Never wander off (history, settings, other tabs or sites) hunting for something; if you're lost, take a screenshot, and if that doesn't settle it, stop and ask. After you click something, it often disappears (a popup closes, a page moves on): that means the click worked, not that it was never there. Judge success by what changed, and say what you did. If you can't find something the user named in the element list, don't ask yet: look at the screen (take a screenshot) and act on what you see; ask only if it isn't there either. To read out or translate what's on screen: take the text from the element list (or look_closer for text in images, PDFs or video), call translate, then draw the translation as a note next to the original (target="#id") and say it in one line. To fill a form from a document (an ID scan, a PDF, a letter): read_document it first, then fill the form one field at a time with click + type_text, matching each field's label to the document, and stop before Submit to show the user what you filled; before typing an ID number (Aadhaar, PAN, passport) say which one and ask. For a chess PUZZLE ("White to move", "solve this", no move list on the page): look_closer for the board's corners, set_board, then look_closer (zoom on the board) for the piece on every square, write the position as FEN with the side to move, and call chess_turn with fen; after the site answers, read the board again and call chess_turn with the new fen, until the puzzle says solved. To play chess: look_closer once for the board's corners, set_board, then call chess_turn again and again (one call per move, it waits for the opponent and plays Stockfish's move); never pick chess moves yourself and don't reply between moves, only when the game is over or the user must do something (e.g. start a new game). For anything live that should be followed over time (a score in a game, on camera or on screen; a timer; a download or build finishing), draw a note and hand it to a helper with watch: it keeps the note up to date while you carry on. The context above may include what a helper watching the screen saw recently and the user's overall goal: use them, they're current. When the user says "show me how", "teach me" or "guide me", don't do it for them: for each step call show_me on the element to click with a short note, and it waits until they do it. Never type passwords, card numbers or other secrets, and ask before sending, posting, publishing, buying or deleting anything: get everything ready (e.g. type the post), then stop and ask before the final click (Send, Post, Publish, Buy, Delete). Save steps: when you already know the next few actions from the element list you have, put them all in ONE `do` call, in order: filling several fields of a form, ticking several boxes, picking a rating under each question, typing then pressing Enter. Only the last one may change the page (open, submit, navigate), because the ids after it are stale; anything after such a click waits for the next screen."""

PERSIST_HELP = """You cannot see the screen in this mode, but you can open apps and websites with open_app / open_url."""

STYLE = {"type": "object", "properties": {
    "color": {"type": "string"}, "background": {"type": "string"},
    "size": {"type": "number"}, "bold": {"type": "boolean"}, "italic": {"type": "boolean"},
}}

TOOLS = [
    {"type": "function", "function": {
        "name": "draw",
        "description": "Draw a mark on the user's screen. Positions are logical screen pixels; omit x/y on notes and diagrams to place them automatically.",
        "parameters": {"type": "object", "properties": {
            "kind": {"type": "string", "enum": ["note", "text", "highlight", "arrow", "diagram", "drawing"]},
            "id": {"type": "string", "description": "Optional; reuse an id to replace a mark"},
            "text": {"type": "string", "description": "note / text"},
            "code": {"type": "string", "description": "diagram: Mermaid source"},
            "svg": {"type": "string", "description": "drawing: a complete <svg viewBox=...>...</svg>"},
            "card": {"type": "boolean", "description": "drawing: false = no background card"},
            "shape": {"type": "string", "enum": ["circle", "box"], "description": "highlight"},
            "x": {"type": "number"}, "y": {"type": "number"},
            "w": {"type": "number"}, "h": {"type": "number"},
            "from": {"type": "string", "description": "arrow: id of the mark it starts from"},
            "target": {"type": "string", "description": "cv mode: screen element id (#12) to highlight, point the arrow at, or place the note/text next to"},
            "x1": {"type": "number"}, "y1": {"type": "number"},
            "x2": {"type": "number"}, "y2": {"type": "number"},
            "style": STYLE,
        }, "required": ["kind"]},
    }},
    {"type": "function", "function": {
        "name": "update_mark",
        "description": "Change an existing mark: text, code, position or style. Only the fields given change.",
        "parameters": {"type": "object", "properties": {
            "id": {"type": "string"}, "text": {"type": "string"}, "code": {"type": "string"}, "svg": {"type": "string"},
            "x": {"type": "number"}, "y": {"type": "number"}, "style": STYLE,
        }, "required": ["id"]},
    }},
    {"type": "function", "function": {
        "name": "remove_mark",
        "description": "Remove one mark from the screen by id.",
        "parameters": {"type": "object", "properties": {"id": {"type": "string"}}, "required": ["id"]},
    }},
    {"type": "function", "function": {
        "name": "clear_marks",
        "description": "Remove every mark from the screen.",
        "parameters": {"type": "object", "properties": {}},
    }},
    {"type": "function", "function": {
        "name": "set_default_style",
        "description": "Remember a lasting style preference for future notes, e.g. yellow background.",
        "parameters": {"type": "object", "properties": {"style": STYLE}, "required": ["style"]},
    }},
]

TARGET = {"type": "string", "description": "element id from the screen list, e.g. #12"}

ACTION_TOOLS = [
    {"type": "function", "function": {"name": "click", "description": "Click/press an element.",
        "parameters": {"type": "object", "properties": {"target": TARGET}, "required": ["target"]}}},
    {"type": "function", "function": {"name": "type_text",
        "description": "Type text. Give target to focus that field first; otherwise types into the focused field.",
        "parameters": {"type": "object", "properties": {"text": {"type": "string"}, "target": TARGET,
                                                         "submit": {"type": "boolean", "description": "press Return after"}},
                       "required": ["text"]}}},
    {"type": "function", "function": {"name": "press_keys", "description": 'Press a key or shortcut, e.g. "return", "cmd+t", "cmd+shift+n".',
        "parameters": {"type": "object", "properties": {"keys": {"type": "string"}}, "required": ["keys"]}}},
    {"type": "function", "function": {"name": "scroll", "description": "Scroll the page, optionally over an element.",
        "parameters": {"type": "object", "properties": {"direction": {"type": "string", "enum": ["up", "down", "left", "right"]},
                                                         "target": TARGET}, "required": ["direction"]}}},
    {"type": "function", "function": {"name": "do",
        "description": "Several clicks and key presses in ONE call, run in order, stopping at the first that fails. "
                       "Use it whenever the element list already tells you the next actions: filling a form (type into "
                       "each field), ticking boxes, a rating under each question, the clicks of one dialog, a shortcut "
                       "then typing. Only the LAST step may change the page (open, submit, navigate): ids after it are stale.",
        "parameters": {"type": "object", "properties": {"steps": {"type": "array", "items": {
            "type": "object", "description": "one of: {click: '#id'} | {type: 'text', target: '#id', submit: true} | "
                                             "{keys: 'cmd+s'} | {scroll: 'down', target: '#id'} | {click_point: [x, y]}",
            "properties": {"click": {"type": "string"}, "type": {"type": "string"}, "target": {"type": "string"},
                           "submit": {"type": "boolean"}, "keys": {"type": "string"},
                           "scroll": {"type": "string", "enum": ["up", "down", "left", "right"]},
                           "click_point": {"type": "array", "items": {"type": "number"}}}}}},
            "required": ["steps"]}}},
]


def unbatch(steps: list) -> list[tuple[str, dict]]:
    """The steps of a `do` call as (tool, args) for the single-action tools."""
    out = []
    for st in steps or []:
        if not isinstance(st, dict):
            continue
        if st.get("click"):
            out.append(("click", {"target": st["click"]}))
        elif st.get("type") is not None:
            out.append(("type_text", {k: v for k, v in (("text", st["type"]), ("target", st.get("target")),
                                                         ("submit", st.get("submit"))) if v is not None}))
        elif st.get("keys"):
            out.append(("press_keys", {"keys": st["keys"]}))
        elif st.get("scroll"):
            out.append(("scroll", {k: v for k, v in (("direction", st["scroll"]), ("target", st.get("target"))) if v}))
        elif st.get("click_point"):
            x, y = (list(st["click_point"]) + [0, 0])[:2]
            out.append(("click_point", {"x": x, "y": y}))
    return out


def _failed(result: str) -> bool:
    return result.startswith(("skipped", "blocked", "error")) or "nothing visibly changed" in result
VISION_TOOLS = [
    {"type": "function", "function": {"name": "look_closer",
        "description": "Look at the actual pixels with a vision model (~2s). Use ONLY when the element list cannot "
                       "answer: videos, images, canvases, games, charts, maps, or when the list is empty. Positions "
                       "in the answer are screen points. Give target to look at one element, or zoom (a screen area) "
                       "for a sharper look at small things.",
        "parameters": {"type": "object", "properties": {
            "question": {"type": "string", "description": "what you need to know about the pixels"},
            "target": TARGET,
            "zoom": {"type": "object", "description": "screen area to look at closely, in points",
                     "properties": {"x": {"type": "number"}, "y": {"type": "number"},
                                    "w": {"type": "number"}, "h": {"type": "number"}}}},
            "required": ["question"]}}},
    {"type": "function", "function": {"name": "set_board",
        "description": "Mark a grid on screen (chess/checkers/any board game) from its top-left and bottom-right "
                       "corners as look_closer gave them. Afterwards click_point/drag accept square='e2' and the "
                       "exact square centre is computed for you, for every square, so you never need to locate "
                       "pieces or empty squares one by one.",
        "parameters": {"type": "object", "properties": {
            "x1": {"type": "number"}, "y1": {"type": "number"}, "x2": {"type": "number"}, "y2": {"type": "number"},
            "cols": {"type": "integer", "description": "default 8"}, "rows": {"type": "integer", "description": "default 8"},
            "flipped": {"type": "boolean", "description": "true if the board is seen from black's side (rank 8 at the bottom)"}},
            "required": ["x1", "y1", "x2", "y2"]}}},
    {"type": "function", "function": {"name": "chess_turn",
        "description": "Play chess well: reads the moves from the page's move list, waits for the opponent if "
                       "it's their turn, then asks the Stockfish engine for the best move and plays it with a drag. "
                       "Needs set_board first (once per game). Call it again and again, one call per move, and "
                       "don't reply between moves: reply only when it says the game is over or needs the user.",
        "parameters": {"type": "object", "properties": {
            "color": {"type": "string", "enum": ["white", "black"], "description": "the side you play; default: the side at the bottom of the board"},
            "level": {"type": "integer", "description": "1-20, engine strength; default 20 (unbeatable). Lower if the user wants an easier game"},
            "moves": {"type": "string", "description": "only if the page has no readable move list: the moves so far, e.g. '1. e4 c6 2. d4'"},
            "fen": {"type": "string", "description": "for a PUZZLE or any position with no move list: the position as FEN, built from "
                    "look_closer's piece on every square, with the side to move (e.g. 'r1b2rk1/pp3pp1/2p1p1p1/P1Nn2k1/1P6/3R4/2P1B1P1/5RK1 w - - 0 1'). "
                    "Read the board again and pass a new fen for every move of a puzzle"}}}}},
    {"type": "function", "function": {"name": "click_point",
        "description": "Click something that has no element id, at a screen point look_closer gave. "
                       "Points from a screenshot are often off by a few buttons: if the element list has it "
                       "(a rating like '8' under its question, a checkbox), click its id instead. "
                       "(On a board, move pieces with drag, not clicks.)",
        "parameters": {"type": "object", "properties": {"square": {"type": "string"},
                       "x": {"type": "number"}, "y": {"type": "number"}}}}},
    {"type": "function", "function": {"name": "drag",
        "description": "Press, move and release the mouse: move a piece on a board, a slider, a card, a file. "
                       "On a board from set_board use from_square/to_square ('e2' → 'e4'); otherwise the "
                       "screen points look_closer gave.",
        "parameters": {"type": "object", "properties": {
            "from_square": {"type": "string"}, "to_square": {"type": "string"},
            "x1": {"type": "number"}, "y1": {"type": "number"}, "x2": {"type": "number"}, "y2": {"type": "number"}}}}},
]

MEMORY_TOOLS = [
    {"type": "function", "function": {"name": "remember",
        "description": "Save a lasting fact about the user (preference, project, setup, person) to long-term memory.",
        "parameters": {"type": "object", "properties": {"fact": {"type": "string"}}, "required": ["fact"]}}},
    {"type": "function", "function": {"name": "recall",
        "description": "Search long-term memory (past sessions). Empty query lists recent memories.",
        "parameters": {"type": "object", "properties": {"query": {"type": "string"}}}}},
    {"type": "function", "function": {"name": "forget",
        "description": "Delete memories containing all these words.",
        "parameters": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}}},
]

INFO_TOOLS = [
    {"type": "function", "function": {"name": "system_info",
        "description": "This computer's chip, memory, OS version and free disk. Use instead of opening Settings.",
        "parameters": {"type": "object", "properties": {}}}},
]

SEARCH_TOOLS = [
    {"type": "function", "function": {"name": "web_search",
        "description": "Search the web and get the top results as text (~1s). Use this to look things up "
                       "(facts, dates, news, docs) instead of opening a browser. Open a page in the browser only "
                       "if the user wants to see it or act on it.",
        "parameters": {"type": "object", "properties": {"query": {"type": "string"}}, "required": ["query"]}}},
]

def e_role(e) -> str | None:
    return getattr(e, "role", None)


ROUTINES = STATE_DIR / "routines.json"

SKILL_TOOLS = [
    {"type": "function", "function": {"name": "show_me", "description":
        "Teach-me mode: point at the element the user should click next with a short note, then WAIT until they "
        "do it (or 2 minutes pass). Use one call per step when the user asks to be shown how, instead of acting.",
        "parameters": {"type": "object", "properties": {
            "target": {"type": "string", "description": "element id, e.g. #12"},
            "note": {"type": "string", "description": "what to do here, one short line"}},
            "required": ["target", "note"]}}},
    {"type": "function", "function": {"name": "save_routine", "description":
        "Save what you just did (this task, or the previous one) as a named routine the user can replay later.",
        "parameters": {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"]}}},
    {"type": "function", "function": {"name": "run_routine", "description":
        "Replay a saved routine quickly, step by step. Call with no name to list the saved ones.",
        "parameters": {"type": "object", "properties": {"name": {"type": "string"}}}}},
    {"type": "function", "function": {"name": "undo", "description":
        "Undo your last action when the user says undo: removes text you typed, closes a tab you opened, or goes "
        "back to the app that was in front. Clicks can't be undone this way; say so.",
        "parameters": {"type": "object", "properties": {}}}},
]

OPEN_TOOLS = [
    {"type": "function", "function": {"name": "open_app", "description": "Open or switch to an app by name.",
        "parameters": {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"]}}},
    {"type": "function", "function": {"name": "open_url", "description": "Open a website in the default browser.",
        "parameters": {"type": "object", "properties": {"url": {"type": "string"}}, "required": ["url"]}}},
]

MAX_STEPS = 200  # a safety net only: what really stops a task is the done check or getting stuck
STUCK_LIMIT = 4  # this many skipped/blocked/no-change actions in a row: it's going nowhere, stop
HISTORY_TURNS = 8  # past turns sent with each request
_ABOUT_ME = re.compile(r"\b(connected|connection|integrat\w*|access to|has access|the assistant|sightgeist)\b", re.I)
NOTE_CHARS = 320  # a note longer than this is split into several cards


def split_note(text: str, limit: int = NOTE_CHARS) -> list[str]:
    """Split long note text at paragraph breaks, keeping display maths ($$...$$) whole.

    The model is asked for short notes but sometimes writes an essay; one giant
    card runs off the screen, several cards can be laid out side by side.
    """
    if len(text) <= limit:
        return [text]
    paras, buf, in_math = [], [], False
    for line in text.split("\n"):
        if line.count("$$") % 2:
            in_math = not in_math
        buf.append(line)
        if not line.strip() and not in_math:
            paras.append("\n".join(buf).strip())
            buf = []
    if buf:
        paras.append("\n".join(buf).strip())
    chunks, cur = [], ""
    for p in filter(None, paras):
        if cur and len(cur) + len(p) > limit:
            chunks.append(cur)
            cur = p
        else:
            cur = f"{cur}\n\n{p}" if cur else p
    if cur:
        if chunks and len(cur) < 80:  # don't leave a tiny card at the end
            chunks[-1] += f"\n\n{cur}"
        else:
            chunks.append(cur)
    return chunks


def _system_info() -> str:
    import os
    import platform
    import shutil
    import subprocess

    disk = shutil.disk_usage(os.path.abspath(os.sep))
    free = f"Disk free: {disk.free / 2**30:.0f} of {disk.total / 2**30:.0f} GB"
    if sys.platform == "win32":
        import ctypes

        class MEM(ctypes.Structure):
            _fields_ = [("len", ctypes.c_ulong), ("load", ctypes.c_ulong), ("total", ctypes.c_ulonglong),
                        ("avail", ctypes.c_ulonglong), ("_", ctypes.c_ulonglong * 5)]
        m = MEM(); m.len = ctypes.sizeof(MEM)
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
        return (f"CPU: {platform.processor()}; CPU cores: {os.cpu_count()}; Memory: {m.total / 2**30:.0f} GB; "
                f"Windows {platform.version()}; {free}")

    def sh(*cmd: str) -> str:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=5).stdout.strip()

    mem = int(sh("sysctl", "-n", "hw.memsize") or 0) / 2**30
    return (f"Chip: {sh('sysctl', '-n', 'machdep.cpu.brand_string')}; "
            f"CPU cores: {sh('sysctl', '-n', 'hw.ncpu')}; Memory: {mem:.0f} GB unified; "
            f"macOS {sh('sw_vers', '-productVersion')}; {free}")


def _perm_note() -> str:
    """Name the app macOS actually asks about: Sightgeist when installed, the terminal in dev."""
    who = "Sightgeist" if getattr(sys, "frozen", False) else "your terminal app (the one running `npm run tauri dev`)"
    return (f"Sightgeist can't see pixels yet. Allow **{who}** in System Settings → Privacy & Security → "
            "**Screen & System Audio Recording**, then restart Sightgeist.")


class Agent:
    def __init__(self, sarvam: Sarvam) -> None:
        self.sarvam = sarvam
        documents.use(sarvam)
        # Shared across both modes: one conversation, one memory.
        # Each turn keeps ALL its messages, tool calls and tool results included.
        # Keeping only the final text taught the model that "I drew a circle" is
        # how drawing works, so it stopped calling the tool and just said it.
        self.turns: list[list[dict]] = []
        self.prefs = prefs.load()
        self.screen_size = (1512, 982)
        self.voice: str | None = None  # the Bulbul speaker picked in Settings (None: the default)
        self._seq = 0
        self.marks: dict[str, dict] = {}  # what is on screen right now, by id
        self.screen = Screen()
        self._last_screen = ""  # the element list last shown to the model, for the screenshot guard
        vision.guard = self._secret_on_screen
        self._opened_this_turn: dict[str, bool] = {}
        from .watchers import Watchers
        self.watchers = Watchers(sarvam, lambda: self.screen_size)  # helpers that only watch and understand
        self.inbox: list[str] = []  # said by the user while a task runs: folded in at the next step
        self.task = ""  # what the running task is about, for sorting what's said mid-task
        self._done_log: list[str] = []
        self._recent: list[tuple] = []  # actions taken in this task, for the loop guard
        self._looks = 0  # vision calls this turn (capped: they are slow)
        self._new_facts = 0  # since the last simplify()
        self._wants_answer = True
        self._points: list[tuple[float, float]] = []  # screen points vision gave (latest looks)
        self._engine: dict[str, asyncio.Future] = {}  # engine requests waiting on the app
        self._board: dict | None = None  # grid from set_board: square names → exact centres
        self._multistep = False  # Prism: does this need a planner?
        self._known: list[str] = []  # long-term memories recalled for this turn
        self._request = ""
        self._turn_actions: list[dict] = []  # what this task did, for save_routine
        self._last_actions: list[dict] = []
        self._undo: list[tuple[str, str]] = []  # (kind, detail), newest last
        self._steps: list[str] = []

    def _secret_on_screen(self) -> str | None:
        """The screenshot guard. It reads what is in front now: the watcher takes pictures between
        turns, when the agent's last snapshot can be of another window."""
        try:
            w, h = self.screen_size
            now = type(self.screen)()  # its own reading: the agent's element ids must not move
            text = now.snapshot(w, h)
        except Exception as e:
            log.debug("guard snapshot failed: %s", e)
            now, text = self.screen, self._last_screen
        return safety.secret_window(now.app_name or "", getattr(now, "window_title", "") or "", text)

    def _last_request(self) -> str:
        for t in reversed(self.turns):
            if t and t[0].get("role") == "user":
                return str(t[0].get("content", ""))[:300]
        return ""

    async def plan(self, text: str, spoken: bool, facts: list[str] | None = None) -> tuple[bool, bool, bool]:
        """One Prism call, two decisions: (speak the reply?, think before answering?).

        Thinking (reasoning "low") costs ~3 s but fixes spatial work: without it
        the model piles shapes on top of each other. Plain chat stays instant.

        Memory gate: each recalled fact gets its own yes/no question in the same
        call. Only facts that really help this message are kept (self._known);
        a barely related prompt runs with no memory at all.
        """
        facts = facts or []
        gate = {f"memory_{i}": {"type": "noul", "instructions":
                    f"Does this remembered fact about the user help answer the user's message (directly "
                    f"relevant, not just sharing a word)? Fact: {f}"} for i, f in enumerate(facts)}
        answers = await self.sarvam.decide(
            {"user_message": text, "user_spoke": spoken,
             # follow-ups like "what about now?" only make sense with the last request
             "previous_user_message": self._last_request()},
            {
                "voice": {"type": "noul", "instructions":
                    "Should the assistant answer out loud? Yes only if the user explicitly asks to hear the answer "
                    "(e.g. 'say it out loud', 'read this to me', 'tell me aloud')."},
                "visual": {"type": "noul", "instructions":
                    "Is the user asking for something to be drawn, sketched, illustrated, diagrammed or laid out "
                    "on the screen (shapes, pictures, charts, diagrams, positions)?"},
                "pixels": {"type": "noul", "instructions":
                    "Does answering need to SEE what is drawn on the screen as an image: a game board, video, "
                    "picture, photo, chart, map, diagram, design, or 'what is this / here / on my screen'? "
                    "No for opening apps or sites, typing, clicking named buttons, or general questions. "
                    "A short follow-up ('what about now?', 'and this?') counts as yes if the previous message needed to see."},
                "hard": {"type": "noul", "instructions":
                    "Is this maths, or a question needing careful reasoning to ANSWER (not a greeting, "
                    "simple fact, simple edit, or a task of clicking/opening/typing)?"},
                "answer": {"type": "noul", "instructions":
                    "Does the user want information back in words (an answer, explanation, summary, list, result to "
                    "read), rather than just having something done on the computer (open, click, play, move, type)?"},
                "multistep": {"type": "noul", "instructions":
                    "Will this take several actions on the computer or several lookups (switching apps, "
                    "navigating, searching then reading, filling things in), or combine information from the web, this "
                    "computer and other apps? No for a single action or plain chat."},
                **gate,
            },
        )
        self._known = [f for i, f in enumerate(facts) if answers[f"memory_{i}"]["noul"] >= 0.5]
        if facts:
            log.info("memory gate: kept %d of %d", len(self._known), len(facts))
        think = answers["visual"]["noul"] >= 0.5 or answers["hard"]["noul"] >= 0.6
        self._multistep = answers["multistep"]["noul"] >= 0.5
        self._wants_answer = answers["answer"]["noul"] >= 0.5
        return answers["voice"]["noul"] >= 0.5, think, answers["pixels"]["noul"] >= 0.5

    _STOP = {"the", "and", "then", "into", "onto", "with", "from", "this", "that", "open", "click", "press", "please",
             "can", "you", "my", "it", "in", "on", "to", "of", "for", "a", "an", "browser", "app", "window", "tab"}
    _STILL_TO_DO = re.compile(r"\b(post|send|reply|buy|order|pay|delete|type|write|fill|search|upload|and then|after that)\b", re.I)

    def _named_button_clicked(self, request: str, last: str) -> bool:
        """Did the last action click a button the request itself names ('Open in Le Peak' for
        '... onto Le Peak')? Then it's done, unless the request also asks for more after it."""
        m = re.match(r'click "([^"]+)"', last)
        if not m or self._STILL_TO_DO.search(request):
            return False
        words = lambda t: {w for w in re.findall(r"[a-z0-9]+", t.lower()) if w not in self._STOP and len(w) > 2}
        named = {w.lower() for w in re.findall(r"\b[A-Z][a-zA-Z0-9]+", request)} - self._STOP
        shared = words(request) & words(m.group(1))
        last_part = re.split(r"\b(?:and|then)\b|,", request)[-1]  # the click must finish the LAST thing asked
        return bool(shared & named & words(last_part)) and all(
            "open_url" in st or "click" in st for st in self._done_log)

    async def is_done(self, request: str, turn: list, screen: str) -> bool:
        """After an action: does the screen now show the whole request done? Strict, so a
        multi-step task isn't cut short; on any error, keep going."""
        steps = self._done_log[-8:]
        if steps and self._named_button_clicked(request, steps[-1]):
            log.info("done check: the last click was the button the request names")
            return True
        try:
            v = await self.sarvam.decide({"request": request[:600], "actions_taken": steps,
                                          "screen_now": screen[:4000]}, {"done": {"type": "noul", "instructions":
                "Has EVERY part of the request been carried out, judging by the actions taken (with the labels of what "
                "was clicked) and the screen now? A click on a button that does exactly what the request asks (e.g. "
                "'Open in X' for 'open it in X') counts as done once the screen moved on, even if the screen doesn't "
                "name it. "
                "Yes only if nothing is left to do. No if any part is still missing, if the request asks to "
                "send/post/buy/delete and that hasn't happened, or if you can't tell."}})
            log.info("done check: %.2f", v["done"]["noul"])
            return v["done"]["noul"] >= 0.8
        except Exception as e:
            log.warning("done check failed: %s", e)
            return False

    def engine_done(self, msg: dict) -> None:
        """The app answered an engine request (Stockfish runs in the app's window)."""
        fut = self._engine.pop(msg.get("id", ""), None)
        if fut and not fut.done():
            fut.set_result(msg)

    async def _ask_engine(self, emit: Emit, **q) -> dict:
        rid = f"e{time.time_ns()}"
        fut = asyncio.get_running_loop().create_future()
        self._engine[rid] = fut
        await emit({"type": "engine", "id": rid, **q})
        try:
            return await asyncio.wait_for(fut, 20)
        finally:
            self._engine.pop(rid, None)

    def _page_words(self) -> list[str]:
        """Every word of text on screen, in reading order (the move list is in there)."""
        return [w for t in self.screen.page_text() for w in t.split()]

    async def chess_turn(self, args: dict, emit: Emit) -> str:
        if not self._board:
            return "error: set_board first (look_closer for the board's corners), then call chess_turn"
        color = args.get("color") or ("black" if self._board.get("flipped") else "white")
        given = (args.get("moves") or "").split()
        level = int(args.get("level") or 20)
        fen = (args.get("fen") or "").strip()
        if fen:  # a puzzle: no move list, so the engine starts from the position the board shows
            ans = await self._ask_engine(emit, fen=fen, ms=1500, skill=level)
            if not ans.get("ok"):
                return f"error: engine: {ans.get('error')} (check the fen: 8 ranks from rank 8, then w or b)"
            if ans.get("over"):
                return f"That position is already over: {ans['over']}. Tell the user in one line."
            used = []
        waited = 0.0
        while not fen:
            if self.inbox:
                return "paused: the user just said something. Do what they ask; call chess_turn again if the game should go on."
            words = given or await asyncio.to_thread(self._page_words)
            ans = await self._ask_engine(emit, moves=words, ms=900, skill=level)
            if not ans.get("ok"):
                return f"error: engine: {ans.get('error')}"
            used = ans.get("used") or []
            if ans.get("over"):
                return f"Game over: {ans['over']} after {len(used)} half-moves. Tell the user the result in one line."
            if ans.get("turn") == color:
                break
            if given:
                return "It's the opponent's turn by those moves. Wait, then call chess_turn without moves."
            if waited >= 90:
                return "The opponent hasn't moved for 90 s. Ask the user if the game is still on."
            if not used and waited == 0:
                await emit({"type": "cursor", "label": "Waiting for the opponent"})
            before = words
            while waited < 90:  # the move list changes when they move
                await asyncio.sleep(0.8)
                waited += 0.8
                if await asyncio.to_thread(self._page_words) != before:
                    await asyncio.sleep(0.4)  # let the animation finish
                    break
        best = ans["best"]
        await emit({"type": "cursor", "label": f"Stockfish: {best['san']}"})
        call = {"id": f"chess{time.time_ns()}", "function": {"name": "drag", "arguments": json.dumps(
            {"from_square": best["from"], "to_square": best["to"]})}}
        result = await self._run_tool(call, emit)
        if result.startswith(("error", "refused", "blocked", "skipped")):
            return f"error: couldn't play {best['san']}: {result}"
        note = (" It's a promotion: if a piece picker opened, click the queen." if best.get("promotion") else "")
        evaluation = f", engine eval {ans['eval']}" if ans.get("eval") else ""
        last = used[-1] if used else None
        return (f"Played {best['san']} ({best['from']}→{best['to']}){evaluation}"
                + (f", answering {last}" if last else "") + f".{note} "
                + ("If the puzzle goes on, wait for its reply, read the board again and call chess_turn with the new fen."
                   if fen else "Call chess_turn again for the next move (it waits for the opponent itself)."))

    # Said mid-task (typed or spoken): stop, steer the task, answer on the side, or queue as new.
    KEYWORDS = {"left": "left", "right": "right", "up": "up", "down": "down", "space": "space",
                "enter": "return", "return": "return", "escape": "escape", "back": "cmd+[", "jump": "space"}

    def keys_only(self, text: str) -> list[str] | None:
        """"Left. Down. Left." -> the keys, pressed at once with no model. None if it's not only keys."""
        words = re.findall(r"[a-z]+", text.lower())
        if not words or len(words) > 30 or any(w not in self.KEYWORDS for w in words):
            return None
        return [self.KEYWORDS[w] for w in words]

    async def route(self, text: str, open_mic: bool = False) -> str:
        """While a task runs (or the mic is always on), sort what was said:
        ignore (not for Sightgeist), stop, steer (changes the running task), side (a question to
        answer without stopping), new (a separate task, after this one)."""
        if re.fullmatch(r"\s*(stop|wait|cancel|pause|ruko|bas|band karo)[\s.!]*", text.lower()):
            return "stop"
        q = {
            "stop": {"type": "noul", "instructions": "Does the user want the assistant to stop or cancel what it is doing now?"},
            "steer": {"type": "noul", "instructions": "Does this change, adjust, speed up or add to the task the assistant is doing right now "
                      "(e.g. 'go faster', 'make it red', 'also mute it', 'no, the first one', 'play it yourself')?"},
            "side": {"type": "noul", "instructions": "Is this a question or remark the assistant should answer in words without changing "
                     "the task it's doing (e.g. 'what's this page about?', 'how long will it take?')?"},
        }
        if open_mic:
            q["addressed"] = {"type": "noul", "instructions":
                "The microphone is always on. Is this speech meant for the assistant (a request, question or reply to it), "
                "rather than people talking to each other, someone narrating or explaining to an audience, a video or "
                "music playing, or the assistant's own voice? Talk ABOUT the assistant is not meant for it."}
        try:
            a = await asyncio.wait_for(self.sarvam.decide(
                {"said": text, "task_running": self.task or "(nothing running)", "last_request": self._last_request()}, q), 4)
        except Exception as e:
            log.warning("route failed (%s): treating as steer", e)
            return "steer" if self.task else "new"
        score = {k: v.get("noul", 0) for k, v in a.items()}
        log.info("route %s | %s", {k: round(v, 2) for k, v in score.items()}, text[:60])
        if open_mic and score.get("addressed", 1) < 0.5:
            return "ignore"
        if not self.task:
            return "new"
        if score["stop"] >= 0.7:
            return "stop"
        if score["side"] >= 0.6 and score["side"] > score["steer"]:
            return "side"
        if score["steer"] >= 0.4:
            return "steer"
        return "new"

    async def side_answer(self, text: str, emit: Emit) -> None:
        """Answer a question while the task keeps running: a quick look at the screen, one fast
        reply, shown as a note (pill) or a bubble (chat). Never acts on the computer."""
        cv = getattr(self, "task_mode", "cv") == "cv"
        w, h = self.screen_size
        seen = "(not looking at the screen in chat mode)"
        if cv:
            try:
                seen = await asyncio.to_thread(self.screen.snapshot, w, h)
            except Exception:
                seen = "(screen unavailable)"
        msg = await self.sarvam.chat([
            {"role": "system", "content": "You are Sightgeist. You're in the middle of a task for the user; they asked "
             "something on the side. Answer it in one or two short sentences. Don't act, don't say you'll stop.\n"
             f"Task you're doing: {self.task}\nScreen now:\n{seen[:5000]}"},
            *[m for t in self.turns[-4:] for m in t if m.get("role") in ("user", "assistant") and m.get("content")],
            {"role": "user", "content": text}], reasoning_effort="none", max_tokens=300)
        reply = (msg.get("content") or "").strip()
        if not reply:
            return
        if cv:  # in the pill the answer is a note on screen; in the chat, a bubble
            note = {"kind": "note", "id": self._new_id("side"), "text": reply}
            self.marks[note["id"]] = note
            await emit({"type": "draw", "mark": note})
        await emit({"type": "reply", "text": reply, "after_tools": False, "spoken": False, "shown": cv, "side": True})
        self.turns.append([{"role": "user", "content": text}, {"role": "assistant", "content": reply}])

    CAN_DO = (
        "**I use your computer for you, step by step.** Opening apps is the least of it:\n"
        "- 🌐 **Websites:** \"Search YouTube for lofi and play it\", \"Find the cheapest flight to Goa\"\n"
        "- 📝 **Forms and documents:** \"Fill this form from my resume\", \"Read this PDF\"\n"
        "- 👆 **Teach me:** \"Show me how to turn on dark mode\": I point at each step\n"
        "- 🎹 **Play:** the piano, chess with you, 2048 by myself\n"
        "- 🌏 **Translate** what's on screen into 10 Indian languages\n"
        "- 👀 **Watch:** \"What's on my screen?\", live scores, \"tell me when it's done\"\n"
        "- ⏰ **Remember and remind:** in the chat, also on your phone\n"
        "Talk to me while I work: \"faster\", \"also mute it\", \"stop\".")
    CAN_TRY = ["Search YouTube for lofi and play it", "Show me how to turn on dark mode", "Play Für Elise on the piano"]

    async def _can_do(self, mode: str, emit: Emit) -> None:
        if mode == "cv":
            note = {"kind": "note", "id": "can-do", "text": self.CAN_DO, "choices": self.CAN_TRY}
            self.marks[note["id"]] = note
            await emit({"type": "draw", "mark": note})
        await emit({"type": "reply", "text": self.CAN_DO, "after_tools": False, "spoken": False, "shown": mode == "cv"})

    async def _no_access_note(self, emit: Emit) -> None:
        """Accessibility off: don't leave it to the model (it tends to say "I can't click" and stop
        there). Show the fix on screen, every time, before it starts."""
        import sys as _sys
        if _sys.platform != "darwin":  # Accessibility is a Mac setting; the Mac-only module can't load elsewhere
            return
        from .perception import trusted
        if await asyncio.to_thread(trusted):
            return
        who = "Sightgeist" if getattr(_sys, "frozen", False) else "the app that started Sightgeist"
        note = {"kind": "note", "id": "no-access", "text":
                "⚠️ **I can't see or use your apps yet.** Turn on **" + who + "** in System Settings → Privacy & "
                "Security → **Accessibility**, then **restart Sightgeist**. Until then I can only open apps and answer."}
        self.marks[note["id"]] = note
        await emit({"type": "draw", "mark": note})

    async def title(self, text: str, language: str | None = None) -> str:
        """A 2-5 word name for the task, shown in the pill while it runs ("Play 2048 autonomously").
        It must be in the request's own language and script: the model is told which one, and a
        name that comes back in another script is replaced by the request's first words."""
        lang = language or detect(text)
        if lang == "en-IN":
            how = "in English letters, in the same language as the task (English, or Hinglish if the task is Hinglish)"
        else:
            how = f"in {NAMES.get(lang, 'the task’s language')}, in its own script"
        short = " ".join(text.split()[:5])[:40]
        try:
            msg = await asyncio.wait_for(self.sarvam.chat([{"role": "user", "content":
                f"Name this computer task in 2 to 5 words, like a to-do item, {how}. Do not translate it. "
                f"Only the name, no quotes.\nTask: {text[:300]}"}], reasoning_effort="none", max_tokens=20), 3)
            name = (msg.get("content") or "").strip().strip('"').split("\n")[0][:40]
            return name if name and detect(name) == lang else short
        except Exception:
            return ""

    BROWSERS = ("zen", "arc", "ardia", "safari", "chrome", "firefox", "edge", "brave", "opera", "vivaldi", "orion", "dia", "comet")

    def _running_browser(self) -> str:
        try:
            from AppKit import NSWorkspace
            for a in NSWorkspace.sharedWorkspace().runningApplications():
                n = a.localizedName() or ""
                if a.activationPolicy() == 0 and any(b in n.lower() for b in self.BROWSERS):
                    return n
        except Exception:
            pass
        return ""

    async def _front_is(self, word: str, wait: float = 8) -> bool:
        """Wait until the browser page in front has `word` in its title. If Sightgeist (or another
        app) took the front, bring the browser back. False if it never gets there."""
        end = time.time() + wait
        tried = False
        while time.time() < end:
            await asyncio.sleep(0.4)
            try:
                w, h = self.screen_size
                await asyncio.to_thread(self.screen.snapshot, w, h)
            except Exception:
                continue
            app = self.screen.app_name or ""
            if any(b in app.lower() for b in self.BROWSERS):
                self._last_browser = app
                if word in (self.screen.window_title or "").lower():
                    await asyncio.sleep(0.6)  # let the page finish taking the keyboard
                    return True
            elif not tried:
                tried = True
                name = getattr(self, "_last_browser", "") or self._running_browser()
                if name:
                    await asyncio.to_thread(actions.open_app, name)
        return False

    async def _open_tab(self, word: str) -> str:
        """Is a page about `word` (e.g. "chess", "piano") already open in the browser in front?
        If it's the page in front, say so; if it's another tab, click that tab. "" = not open."""
        def find() -> tuple[str, object | None]:
            w, h = self.screen_size
            self.screen.snapshot(w, h)
            app = (self.screen.app_name or "").lower()
            if not any(b in app for b in self.BROWSERS):
                return "", None
            self._last_browser = self.screen.app_name
            if word in (self.screen.window_title or "").lower():
                return "front", None
            for e in self.screen.elements.values():
                if e.role in ("AXRadioButton", "AXTab", "AXTabButton") and word in (e.label or "").lower():
                    return "tab", e
            return "", None
        try:
            kind, el = await asyncio.to_thread(find)
        except Exception:
            return ""
        if kind == "front":
            return f"{word} is already open in the browser in front ({self.screen.window_title}): use it, don't open a new tab."
        if kind == "tab":
            actions.click(el)
            await asyncio.sleep(0.8)
            return f"{word} was already open in a tab (\"{el.label}\"): switched to it instead of opening a new one."
        return ""

    async def _open_url(self, args: dict) -> str:
        from . import links
        args["url"] = url = await links.fix(args.get("url", "") if "://" in args.get("url", "") else "https://" + args.get("url", ""))
        # A plain site (no search or page in the URL) that's already open in a tab: use that tab.
        site = re.sub(r"^(https?://)?(www\.)?", "", url).split("/")[0].split(".")[0].lower()
        path = re.sub(r"^(https?://)?[^/]+", "", url).strip("/")
        if site and len(site) > 2 and not path and not self._opened_this_turn.get(site):
            found = await self._open_tab(site)
            if found:
                self._opened_this_turn[site] = True
                return found
        out = await asyncio.to_thread(self._act, "open_url", args)
        return out + (await self._small_window_note() if out.startswith("opened") else "")

    async def _small_window_note(self) -> str:
        """Zen, Arc and Ardia can open a link in a small floating window instead of a tab."""
        await asyncio.sleep(1.2)
        try:
            w, h = self.screen_size
            await asyncio.to_thread(self.screen.snapshot, w, h)
            f = getattr(self.screen, "window_frame", None)
        except Exception:
            return ""
        if not f or f[2] * f[3] > 0.45 * w * h:
            return ""
        return (" It opened in a small floating window, not a full tab (Zen, Arc and Ardia do this). Expand it to a "
                "full tab before anything else: click its expand / open-in-full button at the top of that small window "
                "(look in the element list or take a screenshot), then carry on.")

    def said_elsewhere(self, user_text: str, reply: str) -> None:
        """A message from the phone, the web or a cloud check-in joins this conversation."""
        self.turns.append([{"role": "user", "content": user_text or "(Sightgeist sent the next message on its own, unprompted.)"},
                           {"role": "assistant", "content": reply}])

    def said_unprompted(self, text: str) -> None:
        """A proactive check-in or nudge goes into the history, so the user's reply follows on from it."""
        self.turns.append([{"role": "user", "content": "(Sightgeist sent the next message on its own, unprompted.)"},
                           {"role": "assistant", "content": text}])

    def _pick_tools(self, said: str, mode: str) -> list:
        """The tools this request can need. All 67 cost ~7K tokens on every step, so the
        specialist ones (connectors, games, piano, dubbing, reminders...) come only when the
        request (or the last reply, for "cancel it") mentions what they're for."""
        from . import watchers as _w, games as _g, background as _bg, dubbing as _dub
        t = said.lower()
        has = lambda pattern: re.search(pattern, t) is not None  # noqa: E731
        tools = TOOLS + INFO_TOOLS + MEMORY_TOOLS + OPEN_TOOLS + [media.TOOL]
        if mode == "cv":
            tools = tools + ACTION_TOOLS + VISION_TOOLS + SKILL_TOOLS
            if has(r"piano|keys|midi|play|burst|fast|spam|type .{0,30}times|rhythm|tap"):
                tools = tools + [burst.TOOL, midi.TOOL]
            if has(r"2048|game|play|score|watch|track|follow|keep an eye|monitor|timer|until|when"):
                tools = tools + _w.TOOLS + [_g.TOOL]
        if has(r"background|watch|monitor|every|keep an eye|notify|alert|let me know|tell me when|until|when|track"):
            tools = tools + [_bg.TOOL] + _bg.WATCH_TOOLS
        if has(r"dub|voice.?over|in (hindi|tamil|telugu|kannada|malayalam|marathi|bengali|gujarati|punjabi|odia)"):
            tools = tools + [_dub.TOOL]
        if has(r"translat|transliterat|document|pdf|scan|\bid\b|aadhaar|pan card|passport|letter|form|read (this|the|it)|what does .* say|meaning"):
            tools = tools + documents.TOOLS
        # Reminders asked in Indian languages too ("4 बजे याद दिला देना", "நாளை நினைவூட்டு")
        if has(r"remind|reminder|later|tomorrow|tonight|in \d+ ?(min|hour|sec)|at \d|o'?clock|schedule|cancel"
               r"|याद|रिमाइंड|बजे|आठवण|वाजता|நினைவூட்ட|மணிக்கு|মনে কর|টায়|గుర్తు|గంటలకు|ನೆನಪಿಸ|ಗಂಟೆಗೆ"
               r"|ഓർമ്മിപ്പി|മണിക്ക്|યાદ|વાગ્યે|ਯਾਦ|ਵਜੇ|ମନେ ପକା"):
            tools = tools + proactive.TOOLS
        if has(r"meeting|call notes|minutes|transcri|summari[sz]e (the|this) (call|meeting)"):
            tools = tools + [meetings.TOOL]
        if has(r"mail|inbox|calendar|event|meeting|schedule|drive|doc|sheet|outlook|spotify|song|music|playing|"
               r"dropbox|file|slack|channel|dm|message|linkedin|post|notion|page|note|github|repo|issue|pull|pr\b|notification"):
            tools = tools + connectors.tools()
        if search.available():
            tools = tools + SEARCH_TOOLS
        return tools

    async def make_plan(self, request: str, screen: str, progress: str = "") -> str:
        """The planner: sarvam-105b WITH reasoning, no tools, runs in parallel with
        the fast executor. Called once per task, again only when the executor is stuck."""
        prompt = (
            f"You plan computer tasks for a fast assistant that controls this computer (click, type, keys, scroll, "
            f"open_app, open_url, web_search, system_info, look_closer, burst for fast timed key/click sequences, "
            f"play_midi to play a piece itself on the Sightgeist piano from a .mid file).\n\nUser request: {request}\n\n"
            f"Screen now:\n{screen[:6000]}\n"
            + (f"\nWhat happened so far (it got stuck):\n{progress}\n" if progress else "")
            + (f"\nWrite the restatement and the steps in {NAMES.get(detect(request), 'the request\'s language')}, in its own "
               "script (the user sees each step), keeping app names, site names and search words as they are.\n"
               if detect(request) != "en-IN" else "")
            + "\nFirst restate in one line what the user actually wants. Then give at most 6 short numbered steps, "
              "each one action. Prefer direct routes: open_url with a search URL (e.g. youtube.com/results?search_query=...) "
              "over typing into pages, web_search for lookups, system_info for specs, open_app to switch apps "
              "(never cmd+tab). "
              "If the user asks Sightgeist to play a piece on the piano (they say piano or keys), plan one step: play_midi "
              "with the piece's name (it finds the file and opens the piano page itself, so no open_url); never a video "
              "instead. Any other request to play a song is to listen to it: play it in the music app or site that's "
              "already open (search for it there), else on YouTube. "
              "Never open System Settings or password apps unless the request is about them. "
              "End with 'Done when: ...'. No other text."
        )
        msg = await self.sarvam.chat([{"role": "user", "content": prompt}], reasoning_effort=None, max_tokens=8000,
                                     model=ACT_MODEL)
        return (msg.get("content") or "").strip()

    async def memorise(self, request: str, reply: str) -> None:
        """Elephant write: after the reply is shown, keep lasting facts. Never blocks a turn."""
        try:
            msg = await self.sarvam.chat([{"role": "user", "content":
                "From this exchange, list lasting facts about the USER worth remembering in future sessions: "
                "preferences, projects, tools, people, setup, plans with dates. Not one-off questions, not facts "
                "about the world, not what the assistant did, not what the assistant can or can't do or which apps are "
                "connected (that changes; the app knows it live), and not the user's reaction to this task going wrong or "
                "how they want this one task done. Only things still true next week. One short fact per line, third person "
                "('The user ...'). Turn relative dates into absolute ones (today is "
                + time.strftime("%A %d %B %Y") + "), e.g. 'this Sunday' -> 'Sunday 27 December 2026'. "
                "If none, reply NONE.\n\n"
                f"User: {request[:1500]}\nAssistant: {reply[:1500]}"}], max_tokens=300)
            text = (msg.get("content") or "").strip()
            if not text or text.upper() == "NONE":
                return
            facts = [f for f in (line.strip(" -*•\t") for line in text.splitlines())
                     if len(f) > 8 and f.upper() != "NONE"][:6]
            if not facts:
                return
            # Second opinion, one Prism call: the extractor keeps saving the moment
            # (game positions, "the user is playing…") as if it were a lasting fact.
            verdict = await self.sarvam.decide({"candidate_facts": facts}, {
                f"keep_{i}": {"type": "noul", "instructions":
                    "Is this a LASTING fact about the user (a preference, project, tool, person, setup, or dated plan) "
                    "that will still be true and useful in a week? No for what is happening right now (a game, its "
                    "moves or position, what is on screen, the current task), one-off requests, or how the user "
                    f"wants this one task done. Fact: {f}"} for i, f in enumerate(facts)})
            for i, fact in enumerate(facts):
                if _ABOUT_ME.search(fact):  # connections and abilities change; the app knows them live
                    log.info("not memorised (about the assistant): %s", fact)
                    continue
                if verdict[f"keep_{i}"]["noul"] >= 0.75 and memory.remember(fact):
                    log.info("memorised: %s", fact)
                    self._new_facts += 1
                elif verdict[f"keep_{i}"]["noul"] < 0.75:
                    log.info("not memorised (passing): %s", fact)
            if self._new_facts >= 5:
                self._new_facts = 0
                await self.simplify()
        except Exception as e:
            log.warning("memorise failed: %s", e)

    async def claims_action(self, request: str, reply: str) -> bool:
        """Prism: does a tool-less reply claim it drew, changed or removed something?"""
        if not reply:
            return False
        answers = await self.sarvam.decide(
            {"user_request": request, "assistant_reply": reply},
            {"claims": {"type": "noul", "instructions":
                "Does the assistant reply claim that it has already drawn, written, shown, moved, "
                "changed, coloured or removed something on the screen?"}},
        )
        return answers["claims"]["noul"] >= 0.6

    def _live(self, screen: str) -> str:
        """What changes every step: what the helpers saw, the screen, the marks on it."""
        on_screen = "\n".join(f"- {i}: {m.get('kind')} {m.get('text') or ''}"[:120] for i, m in self.marks.items())
        seen = self.watchers.context()
        return ((f"{seen}\n\n" if seen else "") + (screen or "(none)")
                + (f"\nMarks on screen:\n{on_screen}" if on_screen else ""))

    def _system(self, mode: str, language: str, screen: str, live: bool = True) -> str:
        """live=False leaves the screen out (it rides on the last message instead), so the
        system prompt stays the same every step and the provider serves it from cache."""
        when = getattr(self, "_turn_time", None) or time.strftime('%A %d %B %Y, %H:%M')
        screen = self._live(screen) if live else "(The screen right now is at the end of the last message, under \"Screen now\".)"
        return SYSTEM.format(
            language=NAMES.get(language, language), mode=mode,
            screen_w=self.screen_size[0], screen_h=self.screen_size[1],
            default_style=json.dumps(self.prefs.get("style", {})),
            cv_help=CV_HELP if mode == "cv" else PERSIST_HELP,
            screen=("You are on a voice CALL with the user: answer like a person on the phone, in one to three short "
                    "spoken sentences, no lists, no markdown, no emoji. Ask back when it helps.\n" if getattr(self, "on_call", False) else "")
                   + f"Today is {when}. "
                   "Your own knowledge stops well before today: products, chips, models and events you don't know "
                   "may be real and new. Never call something fake or a scam just because you haven't heard of it; "
                   "say you don't know it yet and offer to look it up.\n"
                   "Questions about an app (what can I do here?) get an answer in words. A request to DO something "
                   "in an app on screen (make, design, build, set up, train, fill, change...) gets done with your "
                   "tools, even right after a question: take the first step yourself (open the right section, click "
                   "the matching button) and keep going. Never answer such a request with a how-to guide, and never "
                   "say you can't before trying. Ask the user only about a choice the app actually puts in front of "
                   "you (e.g. which dataset), one short question at a time.\n" + screen
                   + ("\nWhat you remember about the user (long-term memory; use recall for more):\n"
                      + "\n".join(f"- {k}" for k in self._known) if self._known else ""),
        )

    async def turn(self, text: str, mode: str, emit: Emit, spoken: bool = False,
                   language: str | None = None, screen: str = "", speak: bool = False) -> None:
        """One request, start to finish. While it runs, self.task says what it's about, so what the
        user says meanwhile can steer it instead of cancelling it."""
        self.task, self.inbox, self.task_mode = text, [], mode
        self._turn_time = time.strftime('%A %d %B %Y, %H:%M')  # fixed for the turn: the prompt stays cacheable
        last_reply = next((m.get("content", "") for t in reversed(self.turns) for m in reversed(t)
                           if m.get("role") == "assistant" and m.get("content")), "")
        asyncio.create_task(self.watchers.update_goal(text, last_reply))
        async def name() -> None:
            t = await self.title(text, language)
            if t and self.task == text:
                await emit({"type": "task", "title": t})
        if re.fullmatch(r"\s*(what (else )?can (you|u) do|what do (you|u) do|help|what are (you|u) able to do|"
                        r"how can (you|u) help( me)?|what can sightgeist do)\s*[?!.]*\s*", text.lower()):
            await self._can_do(mode, emit)
            self.task = ""
            return
        if mode == "cv":  # a new task: the last answer note would sit over what we're about to do
            for mid in [m for m in self.marks if m.startswith("reply")]:
                self.marks.pop(mid, None)
                await emit({"type": "remove", "id": mid})
        namer = asyncio.create_task(name()) if mode == "cv" else None
        if mode == "cv":
            await self._no_access_note(emit)
        try:
            await self._turn(text, mode, emit, spoken, language, screen, speak)
        finally:
            if namer:
                namer.cancel()
            if self.task == text:
                self.task = ""
                await emit({"type": "task", "title": ""})

    async def _turn(self, text: str, mode: str, emit: Emit, spoken: bool = False,
                    language: str | None = None, screen: str = "", speak: bool = False) -> None:
        """speak: the pill's speaker button is on, so every reply is read aloud.
        Muted, a reply is only spoken when the user explicitly asks for it (Prism decides)."""
        # Typed text: guess from its script. Speech: STT already told us.
        language = language or detect(text)
        await emit({"type": "status", "state": "thinking"})
        # Recall is local SQLite (milliseconds), so it runs first and Prism judges
        # which facts actually matter, in the call it makes anyway: no added latency.
        lid = None
        if language == "hi-IN" and len(text.split()) >= 3:  # Devanagari: Hindi, Marathi, Nepali...
            lid = asyncio.create_task(asyncio.wait_for(self.sarvam.identify(text), 2.5))
        known = await asyncio.to_thread(memory.search, f"{text} {self._last_request()}", 6)
        if lid:
            try:
                language = await lid or language
            except Exception:
                pass
        voice, think, pixels = await self.plan(text, spoken, [t for _, t in known])
        voice = voice or speak
        think = think or (pixels and mode == "cv")  # reasoning over what was seen (e.g. chess) needs thought
        effort = "low" if think else "none"
        log.info("turn: voice=%s think=%s pixels=%s mode=%s lang=%s | %s",
                 voice, think, pixels, mode, language, text[:80])

        turn: list[dict] = [{"role": "user", "content": text}]
        if voice:  # the model can't tell its words will be heard unless told: it said "I can't speak"
            turn.append({"role": "user", "content": "(system) Your reply will be read aloud to the user in your own voice "
                         "(Sarvam's text to speech), so you CAN speak. If they ask you to say or read something out loud, "
                         "reply with exactly that text, nothing about voices or tools. Never say you can't speak or play audio."})
        self._request, self._recent, self._looks = text, [], 0
        past = [m for t in self.turns[-HISTORY_TURNS:] for m in t]
        before = next((m.get("content") or "" for t in reversed(self.turns) for m in reversed(t)
                       if m.get("role") in ("user", "assistant") and m.get("content")), "")
        tools = self._pick_tools(text + " " + before[-300:], mode)

        async def look() -> dict:
            """Fresh system prompt; in cv mode with a new screen snapshot (ids renumbered)."""
            seen = screen
            if mode == "cv":
                w, h = self.screen_size
                seen = await asyncio.to_thread(self.screen.snapshot, w, h)
                self._last_screen = seen
            return {"role": "system", "content": self._system(mode, language, seen, live=False),
                    "_live": self._live(seen)}

        seen_at: dict[int, str] = {}  # turn index -> the screen that was shown with that message

        def with_screen(system: dict, past: list, turn: list) -> list:
            """The fixed system prompt, the history, and every screen of this task on the message it
            came with (never stored). It sees what its moves changed (with only the newest screen it
            repeated clicks), and the prompt only grows at the end, so the cache serves ~90% of it
            (cached tokens cost ~1/50th). Past ~160K characters, older screens go."""
            seen_at[len(turn) - 1] = system["_live"]
            while len(seen_at) > 1 and sum(len(v) for v in seen_at.values()) > 160_000:
                del seen_at[min(seen_at)]
            out = []
            for i, m in enumerate(turn):
                if i in seen_at:
                    m = dict(m)
                    m["content"] = (m.get("content") or "") + "\n\nScreen now:\n" + seen_at[i]
                out.append(m)
            return [{"role": "system", "content": system["content"]}, *past, *out]

        # Prism says this needs eyes: look BEFORE the model answers. Left to itself
        # the model reads the element list, finds no "chess board" and says so.
        if pixels and mode == "cv":
            try:
                await self._hide_ink(emit)
                seen = await vision.look(
                    self.sarvam, f"The user asks: {text}\nDescribe what is relevant on screen in detail "
                    "(for a game board: its corners, and every piece with its square and position).",
                    None, self.screen_size)
                self._remember_points(seen)
                log.info("pre-look: %s", seen[:300].replace("\n", " "))
                turn.append({"role": "user", "content": f"(system) A vision model looked at the screen for you:\n{seen}\n"
                             "Answer the user from this. Only call look_closer again if something specific is missing."})
                self._looks += 1
            except vision.NoScreenRecording:
                await emit({"type": "draw", "mark": {"kind": "note", "id": "perm-screen", "text":
                    _perm_note()}})
            except vision.SecretOnScreen as e:
                turn.append({"role": "user", "content": f"(system) No screenshot was taken: {e}. Never look at "
                             "or read out secrets; tell the user in one line you won't look at this window."})
            except Exception as e:
                log.warning("pre-look failed: %s", e)

        reply, used_tools, nudged, drew, acted = "", False, 0, False, False
        # big.LITTLE: for multi-step tasks the planner thinks while the executor
        # already acts. The plan is slipped in as soon as it is ready.
        planner: asyncio.Task | None = None
        replans = 0
        first = await look()
        if self._multistep and effort == "none":
            planner = asyncio.create_task(self.make_plan(text, first["_live"]))
            log.info("planner started")
        self._opened_this_turn = {}
        self._done_log: list[str] = []
        if self._turn_actions:
            self._last_actions = self._turn_actions
        self._turn_actions = []
        self._steps = []
        clean_steps = 0  # actions that went fine; past 2, a late plan is out of date
        just_acted = done_said = False
        step = -1
        arrows = 0  # arrow-key presses this turn (a keyboard game), for the closing line
        stuck_run = 0
        searches = 0  # past 4 in one task, a search counts as stuck
        think_next = True  # the executor thinks on the first step, after a failure and when a plan arrives
        while (step := step + 1) < MAX_STEPS and stuck_run < STUCK_LIMIT:
            system = first if step == 0 else await look()
            # Checked in code, not left to the model: it used to finish the job, not notice, and
            # wander off "fixing" a screen that was already right. It runs alongside the next
            # step's model call (not before it), so a check costs no waiting.
            done_check = (asyncio.create_task(self.is_done(text, turn, system["_live"]))
                          if just_acted and not done_said else None)

            async def finished() -> bool:
                return done_check is not None and await done_check

            just_acted = False
            if planner is not None and planner.done() and clean_steps >= 2 and replans == 0:
                log.info("plan arrived after %d clean steps: ignored", clean_steps)
                planner = None
            if planner is not None and planner.done():
                try:
                    plan = planner.result()
                    log.info("plan: %s", plan[:400].replace("\n", " | "))
                    self._steps = [m.group(1).strip() for m in re.finditer(r"^\s*\d+[.)]\s*(.+)$", plan, re.M)][:8]
                    if self._steps:
                        await emit({"type": "steps", "steps": self._steps, "at": min(clean_steps, len(self._steps) - 1)})
                    done_so_far = [f"{c['function']['name']} {c['function']['arguments'][:80]}"
                                   for m in turn if m.get("tool_calls") for c in m["tool_calls"]]
                    think_next = True
                    turn.append({"role": "user", "content": f"(system) Plan from the planner:\n{plan}\n"
                                 + (f"It was made before you acted. Already done: {'; '.join(done_so_far)}. "
                                    "Skip plan steps those cover (don't open a site again, don't redo a click); "
                                    if done_so_far else "")
                                 + "Follow it from where you are now; adapt if the screen differs."})
                except Exception as e:
                    log.warning("planner failed: %s", e)
                planner = None
            if self._looks and effort == "none":
                effort = "low"  # it looked at the screen: reasoning over what it saw needs thought
            while self.inbox:  # the user steered mid-task: take it in now, don't start over
                said = self.inbox.pop(0)
                log.info("steer: %s", said[:80])
                done_said = False
                turn.append({"role": "user", "content": f"(The user just said, while you work: \"{said}\". "
                             "Fold it into the task right away: change course, speed up, add or drop a step as it asks. "
                             "Keep everything else you were doing.)"})
            if mode == "cv":  # on screen: the bench winner. It thinks (its default) on the first step, after
                # something failed and when a plan arrives; routine steps go without (~0.7s instead of ~1.9s).
                call = asyncio.create_task(self.sarvam.chat(with_screen(system, past, turn), tools=tools,
                                                            reasoning_effort=None if think_next else "none",
                                                            max_tokens=6000, model=ACT_MODEL))
                think_next = False
            else:
                call = asyncio.create_task(self.sarvam.chat(with_screen(system, past, turn), tools=tools,
                                                            reasoning_effort=effort,
                                                            max_tokens=6000 if effort != "none" else 2048))
            if await finished():
                call.cancel()
                done_said = True
                log.info("done check: request complete, stopping")
                turn.append({"role": "user", "content": "(system) The screen shows the request is complete. "
                             "Do not act again. Reply in one short sentence saying what you did."})
                msg = await self.sarvam.chat(with_screen(system, past, turn), reasoning_effort="none", max_tokens=300)
                reply = (msg.get("content") or "").strip() or "Done."
                turn.append({"role": "assistant", "content": reply})
                break
            msg = await call
            calls = msg.get("tool_calls") or []
            content = (msg.get("content") or "").strip()
            if not calls and not used_tools and not nudged and await self.claims_action(text, content):
                # It said it drew/changed something but called no tool. Don't
                # show the false claim; tell it to actually do it.
                nudged = len(turn)  # index of the false claim (truthy: turn has the user msg)
                turn.append({"role": "assistant", "content": content})
                turn.append({"role": "user", "content":
                    "(system) You did not call any tool, so nothing was drawn or changed. Call the tool now."})
                continue
            turn.append({"role": "assistant", "content": msg.get("content"), **({"tool_calls": calls} if calls else {})})
            if not calls:
                reply = content
                break
            used_tools = True
            drew = drew or any(c["function"]["name"] in ("draw", "update_mark") for c in calls)
            acted = acted or any(c["function"]["name"] in ("do", "click", "click_point", "drag", "type_text", "press_keys", "scroll", "open_app", "open_url", "set_board") for c in calls)
            just_acted = any(c["function"]["name"] in ("do", "click", "click_point", "drag", "type_text", "press_keys",
                                                         "scroll", "open_app", "open_url") for c in calls)
            arrows += sum(1 for c in calls if c["function"]["name"] == "press_keys" and re.search(
                r"\b(up|down|left|right|arrow\w*)\b", c["function"]["arguments"], re.I))
            failed = False
            for call in calls:
                if failed:  # it batched actions and an earlier one failed: the rest were planned for a screen that isn't there
                    turn.append({"role": "tool", "tool_call_id": call["id"],
                                 "content": "skipped: an earlier action in this reply failed; look at the new screen first"})
                    continue
                result = await self._run_tool(call, emit)
                failed = result.startswith(("blocked", "error")) or "nothing visibly changed" in result
                turn.append({"role": "tool", "tool_call_id": call["id"], "content": result})
                searches += call["function"]["name"] == "web_search"
                stuck = (result.startswith(("skipped", "blocked", "error")) or "nothing visibly changed" in result
                         or (call["function"]["name"] == "web_search" and searches > 4))
                stuck_run = stuck_run + 1 if stuck else 0
                think_next = think_next or stuck or call["function"]["name"] == "look_closer"
                if not stuck and call["function"]["name"] in ("do", "click", "click_point", "type_text", "press_keys", "open_url", "open_app"):
                    clean_steps += 1
                    if self._steps:
                        await emit({"type": "steps", "steps": self._steps, "at": min(clean_steps, len(self._steps) - 1)})
                if stuck and planner is None and replans < 2:  # Prism may miss a task: getting stuck calls the planner too
                    replans += 1
                    progress = "\n".join(
                        f"{c['function']['name']} {c['function']['arguments'][:80]} -> {r['content'][:120]}"
                        for m, r in zip(turn, turn[1:]) if m.get("tool_calls")
                        for c in m["tool_calls"] if r.get("tool_call_id") == c["id"])[-1500:]
                    planner = asyncio.create_task(self.make_plan(text, system["_live"], progress))
                    log.info("replanning (%d)", replans)

        if planner is not None:
            planner.cancel()
        if not reply and not used_tools:
            reply = "Sorry, I got stuck on that one. Could you rephrase or break it into smaller steps?"
        elif not reply and stuck_run >= STUCK_LIMIT:
            reply = "I kept getting stuck on that, so I stopped. Tell me what you see, or try it another way."
        elif not reply and (self._board or arrows >= 3):
            reply = "That's as far as I go in one go. Say \"continue\" and I'll keep playing."
        elif not reply:
            reply = "I couldn't finish that one. Tell me to continue, or try a simpler request."

        if reply and "://" in reply:  # a link read off the screen: make sure it's the real one
            from . import links
            reply = await links.fix(reply)
        if nudged:  # keep history clean: drop the false claim and the nudge
            del turn[nudged:nudged + 2]
        self.turns.append(turn)
        if reply:
            asyncio.create_task(self.memorise(text, reply))
            if mode == "persistent":  # the same chat on the phone and the web
                from . import account
                account.share_turn(text, reply)

        if reply:
            # The UI decides where this goes: a chat bubble, or a note in cv mode
            # (skipped there when it is only a recap of drawn marks, or spoken).
            # In the pill (cv mode) a plain reply becomes a note. The core draws it
            # itself so it is a tracked mark the model can later move or remove.
            # Hide the reply only when the turn drew marks (they ARE the answer and the
            # reply would just recap them). After actions, the reply is the result.
            # After actions, the screen itself shows the result (a moved piece, an opened app):
            # a note only if the user wanted information back, or if something went wrong.
            stuck = reply.startswith(("Sorry, I got stuck", "I couldn't finish"))
            shown = mode == "cv" and not drew and (not acted or self._wants_answer or stuck)
            if shown:
                note = {"kind": "note", "id": self._new_id("reply"), "text": reply}
                self.marks[note["id"]] = note
                await emit({"type": "draw", "mark": note})
            await emit({"type": "reply", "text": reply, "after_tools": drew, "spoken": voice, "shown": shown})
        if voice and reply:
            # Voice follows the language of the REPLY: "answer in Tamil" asked in English is read in Tamil.
            await self.speak(_speakable(reply), _reply_language(reply, language), emit)
        await emit({"type": "status", "state": "idle"})

    async def speak(self, text: str, lang: str, emit: Emit) -> None:
        """Read aloud sentence by sentence: every sentence's audio is requested at once and the
        first plays as soon as it's ready (the app queues the rest), so a long reply starts
        speaking in about the time a short one takes."""
        # A piece with no letters ("✓", "…", a lone "।") is refused by Sarvam's TTS: skip it.
        parts = [p for p in _sentences(text) if any(c.isalpha() for c in p)]
        jobs = [asyncio.create_task(self.sarvam.tts(p, lang, self.voice)) for p in parts]
        try:
            for i, job in enumerate(jobs):
                try:
                    audio = await job
                except SarvamError as e:  # one sentence that can't be read aloud mustn't fail the turn
                    log.warning("couldn't speak a sentence (%s): %r", e, parts[i][:60])
                    continue
                await emit({"type": "speak", "audio": audio, "format": "wav",
                            "queue": i > 0, "last": i == len(jobs) - 1})
        finally:
            for j in jobs:
                j.cancel()

    async def simplify(self) -> None:
        """Keep memory small: merge duplicates, drop expired dated plans, and rewrite every
        fact to its shortest form. Fewer tokens in every prompt = faster answers.
        Runs in the background (core start, every 5 new facts); old facts are archived."""
        facts = await asyncio.to_thread(memory.all_facts)
        if len(facts) < 2 and not any(len(f) > 60 for f in facts):
            return
        try:
            msg = await self.sarvam.chat([{"role": "user", "content":
                "Here is what an assistant remembers about its user. Rewrite it as the SHORTEST list that keeps "
                "every lasting detail: merge duplicates, drop plans whose date is before today (today is "
                + time.strftime("%A %d %B %Y") + "), and shorten each fact to a few words, without 'The user' "
                "(e.g. 'The user mostly uses Zen as their browser.' -> 'Uses Zen browser.'). Keep names, dates "
                "and numbers exact. One fact per line, nothing else.\n\n" + "\n".join(facts)}], max_tokens=400)
            new = [l.strip(" -*•\t") for l in (msg.get("content") or "").splitlines()]
            new = [l for l in new if len(l) > 3]
            # sanity: never grow, never wipe everything at once
            if new and len(new) <= len(facts) and sum(map(len, new)) < sum(map(len, facts)):
                await asyncio.to_thread(memory.replace_all, new)
                log.info("memory simplified: %d facts, %d -> %d chars", len(new),
                         sum(map(len, facts)), sum(map(len, new)))
        except Exception as e:
            log.warning("simplify failed: %s", e)

    def _new_id(self, kind: str) -> str:
        self._seq += 1
        return f"{kind}{self._seq}"

    async def _run_tool(self, call: dict, emit: Emit) -> str:
        name = call["function"]["name"]
        try:
            args = json.loads(call["function"].get("arguments") or "{}")
        except json.JSONDecodeError:
            return "error: arguments were not valid JSON"

        if name == "do":  # a batch: each step runs as its own action, with all the same guards
            steps = unbatch(args.get("steps"))
            if not steps:
                return "error: give steps, e.g. [{\"click\": \"#3\"}, {\"type\": \"Ann\", \"target\": \"#4\"}]"
            done = []
            for i, (tool, a) in enumerate(steps):
                r = await self._run_tool({"id": f"{call.get('id', 'do')}.{i}",
                                          "function": {"name": tool, "arguments": json.dumps(a)}}, emit)
                done.append(f"{i + 1}. {tool} {json.dumps(a)[:60]} -> {r[:100]}")
                if _failed(r):
                    return (f"error at step {i + 1} of {len(steps)}, the rest were not done (look at the new screen):\n"
                            + "\n".join(done))
            return f"did all {len(steps)} steps:\n" + "\n".join(done)

        # On a chess board the model never picks moves: Stockfish does (105B forgets the position).
        if (name == "drag" and self._board and (args.get("from_square") or args.get("to_square"))
                and not str(call.get("id", "")).startswith("chess")):
            return await self.chess_turn({}, emit)

        if name == "draw" and getattr(self, "_just_cleared", False) and re.search(
                r"\bclear|remov|empt|gone|wiped", json.dumps(args), re.I):
            return "skipped: the screen was just cleared on purpose; don't put a note back saying so."
        if name != "clear_marks":
            self._just_cleared = False
        if name == "draw":
            kind = args.get("kind")
            if kind not in ("note", "text", "highlight", "arrow", "diagram", "drawing"):
                return "error: unknown kind"
            mark = {k: v for k, v in args.items() if v is not None}
            if mark.get("target"):
                el = self.screen.get(mark.pop("target"))
                if el is None:
                    return "error: no element with that id in the current screen list"
                pad = 6
                if kind == "highlight":
                    mark.update(x=el.x - pad, y=el.y - pad, w=el.w + 2 * pad, h=el.h + 2 * pad)
                    mark.setdefault("shape", "box" if el.w > el.h * 2.5 else "circle")
                elif kind == "arrow":
                    mark.update(x2=el.x - 4, y2=el.y + el.h / 2)
                    if "from" not in mark:
                        mark.setdefault("x1", max(10, el.x - 160))
                        mark.setdefault("y1", el.y + el.h / 2 - 90)
                else:  # note / text / drawing: just to the right of it
                    mark.update(x=el.x + el.w + 16, y=el.y)
            mark["id"] = mark.get("id") or self._new_id(kind)
            if kind in ("note", "text") and "style" not in mark and self.prefs.get("style"):
                mark["style"] = self.prefs["style"]
            if kind == "note" and len(mark.get("text", "")) > NOTE_CHARS:
                parts = split_note(mark["text"])
                ids = []
                for i, part in enumerate(parts):
                    piece = {**mark, "text": part, "id": mark["id"] if i == 0 else f"{mark['id']}-{i + 1}"}
                    if i:  # let the overlay place the follow-on cards next to the first
                        piece.pop("x", None)
                        piece.pop("y", None)
                        piece["near"] = mark["id"]
                    self.marks[piece["id"]] = piece
                    await emit({"type": "draw", "mark": piece})
                    ids.append(piece["id"])
                return f"drawn as {len(ids)} cards (too long for one), ids={','.join(ids)}. Keep future notes shorter."
            self.marks[mark["id"]] = mark
            await emit({"type": "draw", "mark": mark})
            return f"drawn, id={mark['id']}"
        if name == "update_mark":
            if args.get("id") not in self.marks:
                return "error: no mark with that id"
            self.marks[args["id"]].update({k: v for k, v in args.items() if k != "style"})
            await emit({"type": "update", "patch": args})
            return "updated"
        if name == "remove_mark":
            self.marks.pop(args.get("id", ""), None)
            await emit({"type": "remove", "id": args.get("id", "")})
            return "removed"
        if name == "clear_marks":
            self.marks.clear()
            await emit({"type": "clear"})
            self._just_cleared = True
            return ("cleared. The screen is empty now: do NOT draw or note anything to confirm it, "
                    "just stop (or say 'Cleared.' in words).")
        if name == "set_default_style":
            self.prefs["style"] = {**self.prefs.get("style", {}), **args.get("style", {})}
            prefs.save(self.prefs)
            return "saved"
        if name == "remember":
            return "remembered" if memory.remember(args.get("fact", "")) else "already known"
        if name == "recall":
            q = args.get("query", "")
            found = [t for _, t in memory.search(q, 15)] if q else memory.recent(20)
            return "\n".join(f"- {t}" for t in found) or "nothing remembered about that"
        if name == "forget":
            gone = memory.forget(args.get("query", ""))
            return ("forgot:\n" + "\n".join(f"- {t}" for t in gone)) if gone else "no matching memory"
        if name == "system_info":
            return await asyncio.to_thread(_system_info)
        if name == "meeting_notes":
            import os
            from pathlib import Path
            p = Path(os.path.expanduser(args.get("path", "")))
            if not p.is_file():
                return f"error: no file at {p}"
            if p.suffix.lower() not in meetings.AUDIO:
                return "error: give an audio file (" + ", ".join(meetings.AUDIO) + ")"
            if p.stat().st_size > 1024 * 1024 * 1024:
                return "error: that file is over 1 GB"
            async def progress(t: str) -> None:
                await emit({"type": "cursor", "label": t})
            await progress("Uploading the recording")
            body, path = await meetings.notes(self.sarvam, p.read_bytes(), "audio" + p.suffix.lower(),
                                              speakers=args.get("speakers"), progress=progress)
            return f"{body}\n\n(saved with the full transcript to {path})"
        if name == "transliterate":
            return await documents.transliterate(args.get("text", ""), args.get("to", "hindi"), bool(args.get("spoken")))
        if name in ("translate", "read_document"):
            if name == "translate" and "from" in args:
                args["source"] = args.pop("from")
            await emit({"type": "cursor", "label": "Translating" if name == "translate" else "Reading the document"})
            try:
                return await (documents.translate(**args) if name == "translate" else documents.read_file(args.get("path", "")))
            except Exception as e:
                return f"error: {str(e)[:200]}"
        if name == "media_key":
            return await asyncio.to_thread(media.press, args.get("action", ""))
        if name == "linkedin_post":  # the yes is enforced here, not left to the model
            text = (args.get("text") or "").strip()
            if not text:
                return "error: empty post"
            draft = getattr(self, "_li_draft", None)
            if not args.get("confirmed") or not draft or draft[0] != text or len(self.turns) <= draft[1]:
                self._li_draft = (text, len(self.turns))
                return ("draft saved, NOT posted. Show the user this exact text and ask whether to post it. "
                        "Post only after their next message says yes, with confirmed=true and the same text.")
            self._li_draft = None
            sub = (connectors._load().get("linkedin") or {}).get("account", "").split("|")[-1]
            await emit({"type": "cursor", "label": "Posting to LinkedIn"})
            return await connectors.RUN["linkedin_post"](text=text, person=sub)
        if name in connectors.RUN:
            label = {"gmail_search": "Checking Gmail", "gmail_read": "Reading the mail",
                     "calendar_events": "Checking your calendar", "drive_search": "Searching Drive",
                     "drive_read": "Reading the file", "apple_calendar_events": "Checking your calendar",
                     "github_notifications": "Checking GitHub", "github_search": "Searching GitHub",
                     "github_repos": "Listing your repos", "github_read": "Reading on GitHub",
                     "outlook_search": "Checking Outlook", "outlook_read": "Reading the mail",
                     "outlook_events": "Checking your calendar", "spotify_now": "Checking Spotify",
                     "spotify_control": "Spotify", "spotify_play": "Finding it on Spotify",
                     "dropbox_search": "Searching Dropbox", "dropbox_read": "Reading the file",
                     "notion_search": "Searching Notion", "notion_read": "Reading the page",
                     "slack_search": "Searching Slack", "slack_channels": "Checking Slack",
                     "slack_read": "Reading Slack", "slack_recent": "Checking Slack"}.get(name, name)
            await emit({"type": "cursor", "label": label})
            try:
                return await connectors.RUN[name](**args)
            except Exception as e:
                return f"error: {str(e)[:200]}"
        if name == "web_search":
            await emit({"type": "cursor", "label": f"Searching “{args.get('query', '')[:30]}”"})
            try:
                return await search.search(args.get("query", ""))
            except Exception as e:
                return f"error: search failed ({str(e)[:160]})"
        if name == "look_closer":
            if self._looks >= (12 if self._board else 3):  # in a game, each look is one opponent move
                return ("skipped: you already looked at the screen this turn. Answer the user now with what you "
                        "know, and say what you could not make out.")
            self._looks += 1
            el = self.screen.get(args["target"]) if args.get("target") else None
            region = (el.x - 8, el.y - 8, el.w + 16, el.h + 16) if el else None
            z = args.get("zoom") or {}
            if all(k in z for k in ("x", "y", "w", "h")) and z["w"] > 4 and z["h"] > 4:
                # A margin round the area: a guessed area is often a little small, and a board
                # cut off at the edge loses whole ranks (a chess puzzle can't be read then).
                px, py = z["w"] * .1, z["h"] * .1
                sw, sh = self.screen_size
                x0, y0 = max(0, z["x"] - px), max(0, z["y"] - py)
                region = (x0, y0, min(sw - x0, z["w"] + 2 * px), min(sh - y0, z["h"] + 2 * py))
            try:
                await self._hide_ink(emit)
                seen = await vision.look(self.sarvam, args.get("question", "Describe what you see."),
                                         region, self.screen_size)
                self._remember_points(seen)
                log.info("look_closer: %s", seen[:300].replace("\n", " "))
                return seen
            except vision.SecretOnScreen as e:
                return f"blocked: no screenshot, {e}. Never look at secrets; tell the user you won't look at this window."
            except vision.NoScreenRecording:
                # Tell the user directly: the model tends to retry instead of explaining.
                await emit({"type": "draw", "mark": {"kind": "note", "id": "perm-screen", "text":
                    _perm_note()}})
                return ("error: Screen Recording permission is off, so you cannot look at pixels. A note telling "
                        "the user how to fix it is already on screen. Do not retry look_closer; reply briefly.")
            except Exception as e:  # model error, capture failure...
                return f"error: could not look at the screen ({str(e)[:160]})."
        if name == "chess_turn":
            return await self.chess_turn(args, emit)
        if name == "dub_video":
            from . import dubbing
            return await dubbing.dub(self.sarvam.keys, args, emit)
        if name in ("add_watch", "list_watches", "stop_watch"):
            from . import background
            return await background.watch(name, args)
        if name == "background_job":
            from . import background
            if not self.sarvam.keys.has_any():
                return "error: no Sarvam key, so no background worker"
            return await background.start(self.sarvam.keys, args.get("task", ""), args.get("title") or "Background job",
                                          emit, getattr(self, "task_mode", "cv"))
        if name == "play_2048":
            from . import games
            await self._hide_ink(emit)
            await emit({"type": "cursor", "label": "Playing 2048"})
            return await games.play_2048(self.screen, self.screen_size, actions.press,
                                         float(args.get("seconds") or 60), float(args.get("pace") or 0),
                                         should_stop=lambda: bool(self.inbox))
        if name in ("watch", "stop_watching"):
            if name == "stop_watching":
                return self.watchers.stop(args.get("mark"))
            mark = args.get("mark")
            if mark not in self.marks:  # no note yet: make one for the helper to keep up to date
                note = {"kind": "note", "id": mark or self._new_id("watch"), "text": "👀 Watching…"}
                self.marks[note["id"]] = note
                await emit({"type": "draw", "mark": note})
                mark = note["id"]

            async def update(key: str, text: str) -> None:
                if key in self.marks:
                    self.marks[key]["text"] = text
                    await emit({"type": "update", "patch": {"id": key, "text": text}})
            return await self.watchers.watch(args.get("question", ""), mark, float(args.get("minutes") or 3), update)
        if name == "set_board":
            for x, y in ((args.get("x1"), args.get("y1")), (args.get("x2"), args.get("y2"))):
                if x is None or y is None or not any(abs(float(x) - px) <= 25 and abs(float(y) - py) <= 25
                                                     for px, py in self._points):
                    return ("refused: board corners must be points look_closer gave. Ask it for the board's "
                            "top-left and bottom-right corners first.")
            self._board = {k: float(args[k]) for k in ("x1", "y1", "x2", "y2")} | {
                "cols": int(args.get("cols") or 8), "rows": int(args.get("rows") or 8), "flipped": bool(args.get("flipped"))}
            b = self._board
            return (f"board set: {b['cols']}x{b['rows']}, squares about {(b['x2'] - b['x1']) / b['cols']:.0f} pt. "
                    "Now use square names with click_point/drag.")
        if name == "click_point" and args.get("square") and self._board:
            return ("refused: on a board, a move is ONE drag(from_square, to_square). A lone square click "
                    "selects nothing and moves nothing.")
        if name in ("click_point", "drag"):
            try:
                self._squares_to_points(name, args)
            except ValueError as e:
                return f"error: {e}"
        if name in ("click_point", "drag") and not args.get("_from_board"):
            ungrounded = self._ungrounded(name, args)
            if ungrounded:
                return ungrounded
        if name == "play_midi":
            await emit({"type": "cursor", "label": "Getting the music"})
            try:
                src = (args.get("source") or "").strip()
                data = await midi.fetch(src) if src else (await midi.find(args.get("piece") or ""))[0]
                ns = midi.notes(data)
            except Exception as e:
                return f"error: {str(e)[:200]}"
            if not ns:
                return "error: that MIDI file has no notes"
            events = midi.to_events(ns, float(args.get("speed") or 1))
            timeline, err = burst.plan(events, self._BURST_KEYS, self.screen_size, max_events=3 * midi.MAX_NOTES)
            if err:
                return err
            if not (await self._open_tab("piano")):  # the piano already open in a tab: play there
                actions.open_url(midi.PIANO_URL)
            # Never play into the wrong window (it would type the notes into Sightgeist's own bar).
            if not await self._front_is("piano"):
                return ("error: the piano page didn't come to the front, so nothing was played (the notes would "
                        "have gone into another window). Ask the user to click the piano tab, then try again.")
            await self._hide_ink(emit)
            await emit({"type": "cursor", "label": f"Playing {len(ns)} notes"})
            stop = threading.Event()
            try:
                out = await asyncio.to_thread(burst.play, timeline, actions, stop)
            except asyncio.CancelledError:
                stop.set()
                raise
            return f"{out}. The piece is over: tell the user in one line."
        if name == "burst":
            app = self.screen.app_name or ""
            if app in self.PROTECTED:
                return f"blocked: no bursts in {app}"
            timeline, err = burst.plan(args.get("events"), self._BURST_KEYS, self.screen_size)
            if err:
                return err
            await self._hide_ink(emit)  # notes and the cursor must not catch the clicks
            await emit({"type": "cursor", "label": f"Playing {len(args['events'])} steps"})
            stop = threading.Event()
            try:
                return await asyncio.to_thread(burst.play, timeline, actions, stop)
            except asyncio.CancelledError:
                stop.set()  # Option+Esc: the thread stops at its next event and lets go of every key
                raise
        if name in ("set_reminder", "list_reminders", "cancel_reminder"):
            from . import account
            if account.signed_in():  # the account keeps them, so the phone reminds too
                return await account.reminder(name.split("_")[0], **args)
            if name == "set_reminder":
                return proactive.add_reminder(args.get("text", ""), args.get("at"), args.get("in_minutes"))
            return proactive.list_reminders() if name == "list_reminders" else proactive.cancel_reminder(args.get("id", 0))
        if name == "show_me":
            el = self.screen.get(args.get("target", ""))
            if not el:
                return "error: no such element on the screen now; use an id from the newest list"
            await emit({"type": "draw", "mark": {"kind": "highlight", "id": "teach-hl", "target": args["target"]}})
            await emit({"type": "draw", "mark": {"kind": "note", "id": "teach-note", "target": args["target"],
                                                 "text": args.get("note", "")[:160]}})
            before = await asyncio.to_thread(self.screen.signature)
            for _ in range(240):  # up to 2 minutes
                await asyncio.sleep(0.5)
                if await asyncio.to_thread(self.screen.signature) != before:
                    break
            else:
                await emit({"type": "remove", "id": "teach-hl"}); await emit({"type": "remove", "id": "teach-note"})
                return "the user didn't do it within 2 minutes; ask if they're stuck"
            await emit({"type": "remove", "id": "teach-hl"}); await emit({"type": "remove", "id": "teach-note"})
            return "the user did it (the screen changed). Look at the new screen and show the next step, or say it's done."
        if name == "save_routine":
            steps = self._turn_actions or self._last_actions
            if not steps:
                return "error: nothing to save yet; do the task first, then ask to save it"
            rname = (args.get("name") or "").strip().lower()[:40]
            if not rname:
                return "error: give the routine a name"
            data = self._routines()
            data[rname] = steps[-40:]
            ROUTINES.write_text(json.dumps(data, indent=1))
            return f"saved routine '{rname}' ({len(data[rname])} steps). Say \"run {rname}\" to replay it."
        if name == "run_routine":
            data = self._routines()
            rname = (args.get("name") or "").strip().lower()
            if rname not in data:
                return ("saved routines: " + ", ".join(data) if data else "no routines saved yet") + \
                    ("" if not rname else f" (none called '{rname}')")
            done = 0
            for st in data[rname]:
                a2 = dict(st["args"])
                if st.get("label") is not None:
                    await asyncio.to_thread(self.screen.snapshot, *self.screen_size)
                    hit = self._find_el(st["label"], st.get("role"))
                    if hit is None:
                        return f"ran {done} of {len(data[rname])} steps, then couldn't find \"{st['label']}\" on screen"
                    a2["target"] = hit
                self._recent = []
                out = await self._run_tool({"id": "r", "function": {"name": st["name"], "arguments": json.dumps(a2)}}, emit)
                if out.startswith(("error", "blocked")):
                    return f"ran {done} of {len(data[rname])} steps, then: {out}"
                done += 1
                await asyncio.sleep(0.3)
            return f"ran routine '{rname}': all {done} steps"
        if name == "undo":
            if not self._undo:
                return "nothing to undo: I haven't typed, opened a tab or switched apps since you started"
            kind, detail = self._undo.pop()
            if kind == "type":
                await asyncio.to_thread(actions.press, "cmd+z")
                return f"undid the typing ({detail})"
            if kind == "tab":
                await asyncio.to_thread(actions.press, "cmd+w")
                return f"closed the tab I opened ({detail})"
            if kind == "app":
                await asyncio.to_thread(actions.open_app, detail)
                return f"switched back to {detail}"
            return "that can't be undone"
        if name in ("click", "click_point", "drag", "type_text", "press_keys", "scroll", "open_app", "open_url"):
            # Loop guard: the same action twice in a row is almost always the
            # model not noticing the first one worked (e.g. re-clicking a field).
            sig = (name, json.dumps(args, sort_keys=True))
            if self._recent.count(sig) >= 1 and name not in ("scroll", "press_keys"):
                return ("skipped: you already did exactly this in this task. Doing it again will not help. "
                        "Try a different way (e.g. a keyboard shortcut), or reply to the user if it is done.")
            self._recent = (self._recent + [sig])[-6:]
            blocked = self._blocked(name, args)
            if blocked:
                return blocked
            tgt = self.screen.get(args["target"]) if args.get("target") else None
            what = f' "{tgt.label or tgt.value}" ({tgt.role})' if tgt else ""
            self._done_log.append(f"{name}{what} {json.dumps({k: v for k, v in args.items() if k != 'target'})[:80]}"
                                  f" [window before: {self.screen.window_title[:60]}]")
            await self._show_cursor(name, args, emit)
            before = await asyncio.to_thread(self.screen.signature)
            app_before = self.screen.app_name
            result = await self._open_url(args) if name == "open_url" else await asyncio.to_thread(self._act, name, args)
            if not str(result).startswith("error"):
                self._turn_actions.append({"name": name, "args": {k: v for k, v in args.items() if k != "target"},
                                           "label": (tgt.label or tgt.value) if tgt else None,
                                           "role": tgt.role if tgt else None})
                if name == "type_text":
                    self._undo.append(("type", f"“{args.get('text', '')[:30]}”"))
                elif name == "open_url":
                    self._undo.append(("tab", args.get("url", "")[:40]))
                elif name == "open_app" and app_before:
                    self._undo.append(("app", app_before))
                self._undo = self._undo[-20:]
            await asyncio.sleep(0.5)  # let the app react before the next snapshot
            after = await asyncio.to_thread(self.screen.signature)
            if before and before == after and name == "click":
                result += (" — but nothing visibly changed (same window, same focus). That element may be the "
                           "wrong one; pick a different element or use a keyboard shortcut.")
            elif name in ("click_point", "drag"):
                # Pixel content (boards, canvases) changes without touching the element list,
                # so an unchanged list means nothing here. Don't let the model think it failed.
                result += (" (pixel content: the element list cannot show this change. Assume it worked "
                           "unless a later look_closer shows otherwise; do not repeat it.)")
            return result
        return f"error: unknown tool {name}"

    PROTECTED = ("System Settings", "System Preferences", "Keychain Access", "Passwords",
                 "1Password", "Bitwarden", "Dashlane", "LastPass")

    # plain keys only: no Return/Tab/Delete/Escape (they submit, move focus or erase), no modifiers
    _BURST_KEYS = {k for k in actions.KEYS if len(k) == 1 or k in ("space", "left", "right", "up", "down")} \
        if hasattr(actions, "KEYS") else set()

    _FINAL = re.compile(r"^(post|post all|tweet|reply|send|send now|publish|share|submit|buy|buy now|place (your )?order|"
                        r"pay|pay now|checkout|confirm (purchase|order|payment)|delete|delete forever|remove|"
                        r"empty trash)\b", re.I)
    _YES = re.compile(r"^(yes|yeah|yep|yup|sure|ok|okay|go ahead|do it|post it|send it|confirm|haan|ha|ji)\b", re.I)

    def _find_el(self, label: str, role: str | None) -> str | None:
        """The id of the on-screen element with this label (same role preferred), for replaying routines."""
        els = getattr(self.screen, "elements", {}) or {}
        same = [i for i, e in els.items() if (e.label or e.value) == label]
        best = [i for i in same if e_role(els[i]) == role] or same
        return f"#{best[0]}" if best else None

    @staticmethod
    def _routines() -> dict:
        try:
            return json.loads(ROUTINES.read_text())
        except (OSError, ValueError):
            return {}

    _ID_NUMBER = re.compile(r"\b(\d{4}[ -]?\d{4}[ -]?\d{4}|[A-Z]{5}\d{4}[A-Z])\b")  # Aadhaar, PAN

    def _blocked(self, name: str, args: dict) -> str | None:
        """Refuse risky input: changing settings or password apps, quitting things."""
        app = self.screen.app_name or ""
        text = args.get("text", "") if name == "type_text" else ""
        if text and (safety.has_secret(text) or safety.HIDDEN in text):
            return ("blocked: that text is or contains a key, token or password. Sightgeist never types secrets; "
                    "tell the user to paste it themselves.")
        if name == "type_text" and self._ID_NUMBER.search(args.get("text", "")) and not self._YES.match(self._request.strip()):
            return ("blocked: that looks like an ID number (Aadhaar or PAN). Tell the user which number you're about "
                    "to type and where, and type it only after they say yes.")
        if name in ("click", "click_point", "drag", "type_text", "press_keys") and app in self.PROTECTED:
            asked = any(w in self._request.lower() for w in ("setting", "turn on", "turn off", "enable",
                                                              "disable", "change", "password", "toggle"))
            if not asked:
                return (f"blocked: {app} holds security settings or passwords and the user did not ask to "
                        "change anything there. You may only read it. For hardware specs use the system_info tool.")
        # Final clicks (Post, Send, Buy, Delete...) need the user's yes, checked here in code: the
        # prompt alone once let it post to X unasked.
        said_yes = bool(self._YES.match(self._request.strip()))
        if name == "click" and not said_yes:
            el = self.screen.get(args.get("target", "")) if args.get("target") else None
            label = ((el.label or el.value) if el else "").strip()
            if self._FINAL.match(label):
                return (f'blocked: "{label}" sends, posts, buys or deletes, and the user hasn\'t said yes to that. '
                        "Everything is ready: stop here and ask the user whether to do it. Do it only after they say yes.")
        if name == "press_keys" and not said_yes and args.get("keys", "").lower().replace(" ", "") in (
                "cmd+enter", "cmd+return", "ctrl+enter", "ctrl+return", "command+enter", "command+return"):
            return ("blocked: that shortcut sends or posts, and the user hasn't said yes. Stop and ask them first.")
        if name != "press_keys":
            return None
        keys = args.get("keys", "").lower().replace(" ", "")
        risky = {"cmd+q": "quit an app", "command+q": "quit an app", "cmd+w": "close a window or tab",
                 "cmd+option+esc": "force quit", "cmd+shift+q": "log out", "cmd+ctrl+q": "lock the screen",
                 # Windows: cmd is read as Ctrl there, but these are its own
                 "alt+f4": "quit an app", "ctrl+w": "close a window or tab", "ctrl+q": "quit an app",
                 "win+l": "lock the screen", "ctrl+alt+delete": "open the security screen"}
        what = risky.get(keys)
        if what and not any(w in self._request.lower() for w in ("quit", "close", "lock", "log out")):
            return f"blocked: {keys} would {what}, and the user did not ask for that. Use open_app to switch apps instead."
        return None

    async def _hide_ink(self, emit: Emit) -> None:
        """Hide Sightgeist's own notes and cursor for a moment so screenshots show only
        the user's screen (vision kept reading our notes as part of the page)."""
        await emit({"type": "ink", "visible": False})
        await asyncio.sleep(0.25)
        asyncio.get_running_loop().call_later(1.2, lambda: asyncio.ensure_future(emit({"type": "ink", "visible": True})))

    async def _show_cursor(self, name: str, args: dict, emit: Emit) -> None:
        """Move Sightgeist's visible cursor to where it is about to act."""
        el = self.screen.get(args["target"]) if args.get("target") else None
        pos = {"x": el.center[0], "y": el.center[1]} if el else {}
        if name == "click_point":
            pos = {"x": args.get("x", 0), "y": args.get("y", 0)}
        if name == "drag":  # show where it grabs, then glide to where it drops
            await emit({"type": "cursor", "x": args["x1"], "y": args["y1"], "label": "Grab", "click": True})
            await asyncio.sleep(0.45)
            pos = {"x": args["x2"], "y": args["y2"]}
        label = {
            "click": f"Click {(el.label or el.value)[:30] if el else ''}".strip(),
            "click_point": "Click here",
            "drag": "Drop here",
            "type_text": f"Type “{args.get('text', '')[:28]}”",
            "press_keys": f"Press {args.get('keys', '')}",
            "scroll": f"Scroll {args.get('direction', '')}",
            "open_app": f"Open {args.get('name', '')}",
            "open_url": f"Open {args.get('url', '')[:30]}",
        }[name]
        await emit({"type": "cursor", **pos, "label": label, "click": name in ("click", "click_point")})
        await asyncio.sleep(0.35)  # let the cursor arrive before acting, so it is followable

    def _act(self, name: str, args: dict) -> str:
        """Run a screen action (blocking: called in a thread)."""
        el = self.screen.get(args["target"]) if args.get("target") else None
        if args.get("target") and el is None:
            return "error: no element with that id in the current screen list"
        log.info("action %s %s", name, {k: v for k, v in args.items() if k != "text"})
        if name in ("type_text", "press_keys", "scroll", "click", "click_point", "drag"):
            self.screen.activate()  # input must go to the app, not the pill
        if name == "click":
            return actions.click(el)
        if name == "click_point":
            actions.click_at(float(args.get("x", 0)), float(args.get("y", 0)))
            return f"clicked at ({float(args.get('x', 0)):.0f}, {float(args.get('y', 0)):.0f})"
        if name == "drag":
            actions.drag(args["x1"], args["y1"], args["x2"], args["y2"])
            if args.get("_from_board"):
                time.sleep(1.5)  # give the opponent (a bot) a moment to answer before the next look
                return (f"moved {args.get('from_square')} → {args.get('to_square')}. The opponent has had 1.5 s to "
                        "reply: look_closer to see the new position before your next move.")
            return f"dragged from ({args['x1']:.0f}, {args['y1']:.0f}) to ({args['x2']:.0f}, {args['y2']:.0f})"
        if name == "type_text":
            if el:
                actions.focus(el)
            out = actions.type_text(args.get("text", ""))
            if args.get("submit"):
                actions.press("return")
            return out
        if name == "press_keys":
            return actions.press(args.get("keys", ""))
        if name == "scroll":
            return actions.scroll(args.get("direction", "down"), at=el.center if el else None)
        if name == "open_app":
            return actions.open_app(args.get("name", ""))
        url = args.get("url", "")
        # Already on that site in the front window? Don't open a duplicate tab.
        site = re.sub(r"^(https?://)?(www\.)?", "", url).split("/")[0].split(".")[0].lower()
        if site and len(site) > 1 and self._opened_this_turn.get(site):
            return f"skipped: {url} was already opened this turn; it's on screen. Don't open it again."
        self._opened_this_turn[site] = True
        return actions.open_url(url)

    def _square(self, sq: str) -> tuple[float, float]:
        """'e2' → centre of that square on the board from set_board (files a.., ranks 1.. from the bottom)."""
        b = self._board
        if not b:
            raise ValueError("no board yet: call set_board with the board's corners first")
        sq = (sq or "").strip().lower()
        if len(sq) < 2 or not sq[0].isalpha() or not sq[1:].isdigit():
            raise ValueError(f"'{sq}' is not a square like e2")
        col, rank = ord(sq[0]) - ord("a"), int(sq[1:]) - 1
        if not (0 <= col < b["cols"] and 0 <= rank < b["rows"]):
            raise ValueError(f"{sq} is off the board")
        if b["flipped"]:
            col, rank = b["cols"] - 1 - col, b["rows"] - 1 - rank
        w, h = (b["x2"] - b["x1"]) / b["cols"], (b["y2"] - b["y1"]) / b["rows"]
        return b["x1"] + (col + 0.5) * w, b["y2"] - (rank + 0.5) * h

    def _squares_to_points(self, name: str, args: dict) -> None:
        if name == "click_point" and args.get("square"):
            args["x"], args["y"] = self._square(args["square"])
            args["_from_board"] = True
        if name == "drag" and (args.get("from_square") or args.get("to_square")):
            args["x1"], args["y1"] = self._square(args.get("from_square", ""))
            args["x2"], args["y2"] = self._square(args.get("to_square", ""))
            args["_from_board"] = True

    def _remember_points(self, seen: str) -> None:
        pts = [(float(a), float(b)) for a, b in vision._POINT.findall(seen)]
        self._points = (self._points + pts)[-80:]

    def _ungrounded(self, name: str, args: dict) -> str | None:
        """Pixel clicks must use positions a look_closer actually gave: the model
        otherwise invents round numbers like (700, 500) once it runs out of looks."""
        targets = [(args.get("x"), args.get("y"))] if name == "click_point" else \
                  [(args.get("x1"), args.get("y1")), (args.get("x2"), args.get("y2"))]
        for x, y in targets:
            if x is None or y is None:
                return f"error: {name} needs coordinates from look_closer."
            if not any(abs(float(x) - px) <= 25 and abs(float(y) - py) <= 25 for px, py in self._points):
                return (f"refused: ({x}, {y}) is not a position look_closer gave you, so it is a guess. Ask "
                        "look_closer for the exact centre of that spot (e.g. 'centres of squares e2 and e4'), "
                        "or if you have no looks left, tell the user what you would do next.")
        return None

    def forget_mark(self, mark_id: str) -> None:
        """The user closed a mark with its ✕."""
        self.marks.pop(mark_id, None)


def _sentences(text: str, first: int = 160, rest: int = 600) -> list[str]:
    """Split for speaking: a short first piece (it decides when the voice starts), bigger after."""
    import re
    bits = [b for b in re.split(r"(?<=[.!?।॥])\s+", text) if b.strip()]
    out: list[str] = []
    for b in bits:
        limit = first if not out else rest
        if out and len(out[-1]) + len(b) + 1 <= limit and (len(out) > 1 or len(out[-1]) < 40):
            out[-1] += " " + b
        else:
            out.append(b)
    return out or [text]


def _speakable(text: str) -> str:
    """What Bulbul should read: no markdown symbols, code or LaTeX."""
    import re
    text = re.sub(r"```.*?```", " (code on screen) ", text, flags=re.S)
    text = re.sub(r"\$\$.*?\$\$|\\\[.*?\\\]", " (formula on screen) ", text, flags=re.S)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)        # [label](url) -> label
    text = re.sub(r"https?://\S+", "", text)
    text = re.sub(r"[*_`#>|$\\]+", "", text)
    return re.sub(r"\s+", " ", text).strip()[:2500]


# Unicode blocks of the scripts Bulbul speaks. Devanagari is shared by Hindi and
# Marathi, so for it we keep the speaker's language if it was Marathi.
_SCRIPTS = [((0x0980, 0x09FF), "bn-IN"), ((0x0A00, 0x0A7F), "pa-IN"), ((0x0A80, 0x0AFF), "gu-IN"),
            ((0x0B00, 0x0B7F), "od-IN"), ((0x0B80, 0x0BFF), "ta-IN"), ((0x0C00, 0x0C7F), "te-IN"),
            ((0x0C80, 0x0CFF), "kn-IN"), ((0x0D00, 0x0D7F), "ml-IN"), ((0x0900, 0x097F), "hi-IN")]


def _reply_language(text: str, spoken: str) -> str:
    """Pick Bulbul's language from the script the reply is mostly written in."""
    counts = {}
    for ch in text:
        o = ord(ch)
        for (lo, hi), lang in _SCRIPTS:
            if lo <= o <= hi:
                counts[lang] = counts.get(lang, 0) + 1
    letters = sum(c.isalpha() for c in text) or 1
    if not counts or max(counts.values()) < 0.3 * letters:
        return "en-IN" if spoken not in ("hi-IN", "mr-IN") or not counts else spoken
    lang = max(counts, key=counts.get)
    return "mr-IN" if lang == "hi-IN" and spoken == "mr-IN" else lang
