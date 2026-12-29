"""Rebuild both trailers from the full cut's clean renders, without rebuilding the full cut.

From video/, run with uv run --project ../core --with playwright python
    render/render.py topen topen_v treplies --nocap
    render/trailer.py wall
    render/render.py tasks tasks_v tcard tcard_v --nocap
    render/trailer.py cut

Append wide or vertical to wall and cut for a single format. Landscape tasks
uses the first frame of wall, and both title scenes need its last frame.
"""
import json
import subprocess
import sys

from trailer_wall import wide_wall
from cut import B, BED, EQ, W1, build, info

TR = B / "trailer"
TR.mkdir(exist_ok=True)
CLEAN = B / "clips-nocap"
WALL_DUR = 7.2


def ff(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def wall(vert):
    """Start on the spoken answer. Reveal complete desktops, stacked on a phone."""
    if not vert:
        return wide_wall(ff)
    name = "wall_v"
    inputs, filters = [], []
    # Jump over the follow-up question to the real tab click, as the camera widens.
    runs = [("answers", 0, 3), ("answers", 5.4, WALL_DUR - 3),
            ("chess", 7.1, WALL_DUR), ("conduct", 6.5, WALL_DUR)]
    for k, (scene, start, duration) in enumerate(runs):
        inputs.extend(["-ss", str(start), "-t", str(duration), "-i", CLEAN / f"{scene}.mp4"])
        filters.append(f"[{k}:v]fps=30,setpts=PTS-STARTPTS,setsar=1[v{k}]")
    filters.append("[v0][v1]concat=n=2:v=1:a=0[answer]")
    # Leave a dark gutter around each window. No edge crops on the settled wall.
    stack = "[answer][v2][v3]xstack=inputs=3:layout=0_0|0_1120|0_2240"
    canvas, origin, size = "1998:3552:39:116", (1260, 0), "1080x1920"
    zoom = 1998 / 666
    filters.append(f"{stack}:fill=0x101118:shortest=1,pad={canvas}:color=0x101118[grid]")
    # A cosine ease on log magnification from the right-hand note to the whole wall.
    u = "(0.5+0.5*cos(PI*clip((on-55)/55,0,1)))"
    ratio = f"((1-1/zoom)/(1-1/{zoom}))"
    filters.append(f"[grid]zoompan=z='pow({zoom},{u})':x='{origin[0]}*{ratio}':"
                   f"y='{origin[1]}*{ratio}':d=1:s={size}:fps=30,setsar=1[vo]")
    out = CLEAN / f"{name}.mp4"
    ff(*inputs, "-filter_complex", ";".join(filters), "-map", "[vo]", "-c:v", "libx264",
       "-crf", "16", "-pix_fmt", "yuv420p", out)
    ff("-sseof", "-0.2", "-i", out, "-update", "1", "-q:v", "2",
       TR / "wall-end-v.jpg")

    cues = [c for c in info("answers")["cues"] if c["at"] < 3]
    cues += [dict(at=1.8, file="sfx/swoosh_low.wav", gain=-21),
             dict(at=7.07-5.4+3, file="sfx/click.wav", gain=-16)]
    cues += [{**c, "at": c["at"]-7.1, "gain": -20} for c in info("chess")["cues"]
             if c["file"] == "sfx/clack.wav" and c["at"] > 10.7]
    (CLEAN / f"{name}.json").write_text(json.dumps(dict(dur=WALL_DUR, cues=cues)))
    captions = json.loads((CLEAN / "answers.caps.json").read_text())
    (CLEAN / f"{name}.caps.json").write_text(json.dumps(captions[:1]))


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
    # The longer landscape wall resolves at 88.14, the Short at 85.94.
    intro = [(opening, 0, 5), (opening, 11.8, 14)] if vert else [(opening, None, None)]
    edl = intro + [
           (asks, .8, 3.3), (asks, 3.9, 5.733), (asks, 5.966, 7.9), (asks, 8, 10.2),
           (answer, None, None), (card, None, None)]
    # The level knots select the film's measured bed and its voice envelope.
    music = [
        dict(file=W1, src=63.10 if vert else 58.10, at=(opening, 0), to=(card, 3.5), eq=EQ,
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
