"""Rebuild both trailers from the full cut's clean renders, without rebuilding the full cut.

From video/, run with uv run --project ../core --with playwright python
    render/render.py topen topen_v treplies --nocap
    render/trailer.py wall
    render/render.py tasks tasks_v tcard tcard_v --nocap
    render/trailer.py cut

Append wide or vertical to wall and cut for a single format. Each question montage
uses the first frame of wall, and both title scenes need its last frame.
"""
import subprocess
import sys

from trailer_wall import render_wall
from cut import B, BED, EQ, W1, build

TR = B / "trailer"
TR.mkdir(exist_ok=True)
CLEAN = B / "clips-nocap"


def ff(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def wall(vert):
    render_wall(ff, vert)


def cut(vert):
    suffix = "_v" if vert else ""
    opening, asks, answer, card = [s + suffix for s in ("topen", "tasks", "wall", "tcard")]
    # cut.build reads metadata in clips/ even when it reads the clean pictures.
    # Only publish trailer metadata there, never write into the film's scenes.
    for scene in (opening, asks, answer, card):
        for ext in (".json", ".caps.json"):
            file = scene + ext
            (B / "clips" / file).write_bytes((CLEAN / file).read_bytes())

    # Winter I. Land the first ask at 70.30 and the answer at 78.76.
    # Both walls resolve at 88.14.
    edl = [(opening, None, None),
           (asks, .8, 3.3), (asks, 3.9, 5.733), (asks, 5.966, 7.9), (asks, 8, 10.2),
           (answer, None, None), (card, None, None)]
    # The level knots select the film's measured bed and its voice envelope.
    music = [
        dict(file=W1, src=58.10, at=(opening, 0), to=(card, 3.5), eq=EQ,
             level=[((opening, 0), BED), ((asks, 0), BED-2), ((answer, 3), BED)],
             fadein=.15, fadeout=.18),
        dict(file=W1, src=204.40, at=(card, 3.46), to=(card, "end"), eq=EQ,
             level=[((card, 3.5), BED)], fadein=.04, fadeout=.55),
    ]
    out = B / ("sightgeist-trailer-30s-vertical.mp4" if vert else "sightgeist-trailer-30s.mp4")
    build(edl, out, music, layout=[None]*len(edl), caps_bottom=24 if vert else 12,
          size=(1080, 1920) if vert else (1920, 1080))


if __name__ == "__main__":
    action = {"wall": wall, "cut": cut}[sys.argv[1] if len(sys.argv) > 1 else "cut"]
    formats = {"wide": (False,), "vertical": (True,), "both": (False, True)}
    for vertical in formats[sys.argv[2] if len(sys.argv) > 2 else "both"]:
        action(vertical)
