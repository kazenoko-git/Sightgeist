"""Fast see-think-act loops for games, run on this computer (no model call per move).

2048: each move it READS the board from the page's own elements (the tiles are text with
positions, so no screenshot is needed: ~0.1 s), picks the best move with a small expectimax
search (milliseconds), presses the arrow key, then reads again to see what really happened.
That's 5-10 moves a second, each one based on the board as it actually is.
"""

from __future__ import annotations

import asyncio
import logging
import math
import time

log = logging.getLogger(__name__)

MOVES = ("left", "up", "right", "down")
POWERS = {2 ** i for i in range(1, 18)}

# ---- reading the board ----

_anchor: dict = {}  # the board's top-left tile centre and cell size, learnt across reads


def read_board(screen, screen_size) -> list[list[int]] | None:
    """The 4x4 board from the front window's elements: numbered tiles, placed by position."""
    w, h = screen_size
    screen.snapshot(w, h)
    tiles = []
    for e in screen.elements.values():
        t = (e.label or e.value or "").strip()
        if t.isdigit() and int(t) in POWERS and e.w < 200 and e.h < 200:
            tiles.append((e.x + e.w / 2, e.y + e.h / 2, int(t), max(e.w, e.h)))
    if len(tiles) < 2:
        return None
    # The board's cell size: tiles are about one cell wide; spread of centres gives the grid.
    xs = sorted(t[0] for t in tiles)
    ys = sorted(t[1] for t in tiles)
    cell = max(t[3] for t in tiles) * 1.1
    span_x, span_y = xs[-1] - xs[0], ys[-1] - ys[0]
    cell = max(cell, span_x / 3 if span_x > 2 * cell else cell, span_y / 3 if span_y > 2 * cell else cell)
    # Anchor the grid so every tile lands in 0..3: use the minimum centre, and if the spread is
    # under 3 cells, the board's other columns are empty (we can't see them), which is fine.
    # Remember the board's edges across reads: once tiles have touched the left/top edge the grid
    # is exact; until then, a far tile tells us the true edge is further left/up.
    a = _anchor
    if a.get("cell") and abs(a["cell"] - cell) > cell * 0.3:
        a.clear()  # a different board (zoomed, other page)
    a["cell"] = cell
    a["x0"] = min(a.get("x0", xs[0]), xs[0])
    a["y0"] = min(a.get("y0", ys[0]), ys[0])
    x0 = max(a["x0"], xs[-1] - 3 * cell)
    y0 = max(a["y0"], ys[-1] - 3 * cell)
    board = [[0] * 4 for _ in range(4)]
    for cx, cy, v, _ in tiles:
        c, r = round((cx - x0) / cell), round((cy - y0) / cell)
        if not (0 <= c < 4 and 0 <= r < 4):
            return None
        board[r][c] = max(board[r][c], v)
    return board


# ---- the solver ----

def _slide_row(row: list[int]) -> tuple[list[int], int]:
    tiles = [v for v in row if v]
    out, score, i = [], 0, 0
    while i < len(tiles):
        if i + 1 < len(tiles) and tiles[i] == tiles[i + 1]:
            out.append(tiles[i] * 2)
            score += tiles[i] * 2
            i += 2
        else:
            out.append(tiles[i])
            i += 1
    return out + [0] * (4 - len(out)), score


def move(board: list[list[int]], d: str) -> tuple[list[list[int]], int]:
    b = [r[:] for r in board]
    if d in ("up", "down"):
        b = [list(c) for c in zip(*b)]
    if d in ("right", "down"):
        b = [r[::-1] for r in b]
    score = 0
    for i, r in enumerate(b):
        b[i], s = _slide_row(r)
        score += s
    if d in ("right", "down"):
        b = [r[::-1] for r in b]
    if d in ("up", "down"):
        b = [list(c) for c in zip(*b)]
    return b, score


_SNAKE = [[2 ** 15, 2 ** 14, 2 ** 13, 2 ** 12], [2 ** 8, 2 ** 9, 2 ** 10, 2 ** 11],
          [2 ** 7, 2 ** 6, 2 ** 5, 2 ** 4], [1, 2, 4, 8]]


def _value(b: list[list[int]]) -> float:
    """Heuristic: big tiles snaked from a corner, lots of empty cells."""
    best = 0.0
    empty = sum(v == 0 for r in b for v in r)
    for grid in (b, [r[::-1] for r in b]):  # top-left or top-right corner
        for g in (grid, grid[::-1]):  # and the bottom corners
            s = sum(_SNAKE[i][j] * g[i][j] for i in range(4) for j in range(4))
            best = max(best, s)
    return best + empty * 4096 * max(max(r) for r in b) ** 0.5


def _chance(b, depth) -> float:
    empties = [(i, j) for i in range(4) for j in range(4) if b[i][j] == 0]
    if not empties:
        return _value(b)
    if len(empties) > 6 and depth > 1:  # many empty cells: sample a few, it's a good estimate
        empties = empties[:: max(1, len(empties) // 4)]
    total = 0.0
    for i, j in empties:
        for v, p in ((2, 0.9), (4, 0.1)):
            b[i][j] = v
            total += p * _max(b, depth - 1)
            b[i][j] = 0
    return total / len(empties)


def _max(b, depth) -> float:
    if depth <= 0:
        return _value(b)
    best = -math.inf
    for d in MOVES:
        nb, _ = move(b, d)
        if nb != b:
            best = max(best, _chance(nb, depth))
    return best if best > -math.inf else _value(b) * 0.1


def best_move(board: list[list[int]]) -> str | None:
    empty = sum(v == 0 for r in board for v in r)
    depth = 2 if empty > 4 else 3
    best, choice = -math.inf, None
    for d in MOVES:
        nb, _ = move(board, d)
        if nb == board:
            continue
        v = _chance(nb, depth)
        if v > best:
            best, choice = v, d
    return choice


# ---- the loop ----

async def play_2048(screen, screen_size, press, seconds: float = 60, pace: float = 0.0,
                    should_stop=lambda: False) -> str:
    """Read, think, act, until the time's up, the game ends or the user says something.
    pace: seconds to wait between moves (0 = as fast as the page can show them)."""
    _anchor.clear()
    t0, moves, misses, top = time.time(), 0, 0, 0
    last = None
    while time.time() - t0 < seconds:
        if should_stop():
            break
        board = await asyncio.to_thread(read_board, screen, screen_size)
        if board is None:
            misses += 1
            if misses > 8:
                return ("error: couldn't read the 2048 board from the page (no numbered tiles in the element list). "
                        "Fall back to press_keys with arrow keys, looking closer now and then.") if not moves \
                    else f"Stopped after {moves} moves: the board disappeared (game over or another page). Best tile {top}."
            await asyncio.sleep(0.15)
            continue
        misses = 0
        top = max(top, max(max(r) for r in board))
        if board == last:  # the page hasn't drawn the last move yet: look again shortly
            await asyncio.sleep(0.05)
            last = None
            continue
        # The first moves teach the reader where the board's edges are: tiles slide against them.
        d = ("left", "up")[moves] if moves < 2 else best_move(board)
        if d and move(board, d)[0] == board:
            d = best_move(board)
        if d is None:
            return f"Game over after {moves} moves. Best tile {top}."
        await asyncio.to_thread(press, d)
        moves += 1
        last = board
        await asyncio.sleep(max(0.06, pace))  # 2048's slide animation takes ~0.1 s
    rate = moves / max(0.1, time.time() - t0)
    return f"Played {moves} moves ({rate:.1f} a second). Best tile so far: {top}."


TOOL = {"type": "function", "function": {"name": "play_2048", "description":
    "Play 2048 by itself, fast: each move it reads the board from the page, works out the best move on this "
    "computer and presses the key, about 5-10 moves a second. Use it when the user wants Sightgeist to play 2048 "
    "itself (\"play it yourself\", \"go faster\"). The game must be open and in front. For moves the user dictates "
    "(\"left, down\"), just press those keys instead.",
    "parameters": {"type": "object", "properties": {
        "seconds": {"type": "number", "description": "how long to play (default 60)"},
        "pace": {"type": "number", "description": "seconds between moves: 0 = as fast as possible (default), 0.5 = watchable"}}}}}
