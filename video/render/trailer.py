"""Rebuild both trailers from the full cut's clean renders, without rebuilding the full cut.

From video/, run with uv run --project ../core --with playwright python
    render/render.py topen topen_v tasks tasks_v --nocap
    render/trailer.py wall
    render/render.py tcard tcard_v --nocap
    render/trailer.py cut
"""
import json
import subprocess
import sys

from cut import B, BED, EQ, W1, build, info

TR = B / "trailer"
TR.mkdir(exist_ok=True)
CLEAN = B / "clips-nocap"
WALL_DUR = 7.2


def ff(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


def wall(vert):
    """Start on the spoken answer. Reveal complete desktops, stacked on a phone."""
    name = "wall_v" if vert else "wall"
    inputs, filters = [], []
    # Jump over the follow-up question to the real tab click, as the camera widens.
    runs = [("answers", 0, 3), ("answers", 5.4, WALL_DUR - 3),
            ("chess", 7.1, WALL_DUR), ("conduct", 6.5, WALL_DUR)]
    if not vert:
        runs.append(("ring", 1.7, WALL_DUR))
    for k, (scene, start, duration) in enumerate(runs):
        inputs.extend(["-ss", str(start), "-t", str(duration), "-i", CLEAN / f"{scene}.mp4"])
        filters.append(f"[{k}:v]fps=30,setpts=PTS-STARTPTS,setsar=1[v{k}]")
    filters.append("[v0][v1]concat=n=2:v=1:a=0[answer]")
    # Leave a dark gutter around each window. No edge crops on the settled wall.
    if vert:
        stack = "[answer][v2][v3]xstack=inputs=3:layout=0_0|0_1120|0_2240"
        canvas, origin, size = "1998:3552:39:116", (1260, 0), "1080x1920"
        zoom = 1998 / 666
    else:
        stack = "[answer][v2][v3][v4]xstack=inputs=4:layout=0_0|1960_0|0_1120|1960_1120"
        canvas, origin, size = "4096:2304:108:52", (560, 70), "1920x1080"
        zoom = 4096 / 1472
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
       TR / ("wall-end-v.jpg" if vert else "wall-end.jpg"))

    cues = [c for c in info("answers")["cues"] if c["at"] < 3]
    cues += [dict(at=1.8, file="sfx/swoosh_low.wav", gain=-21),
             dict(at=7.07-5.4+3, file="sfx/click.wav", gain=-16)]
    cues += [{**c, "at": c["at"]-7.1, "gain": -20} for c in info("chess")["cues"]
             if c["file"] == "sfx/clack.wav" and c["at"] > 10.7]
    (CLEAN / f"{name}.json").write_text(json.dumps(dict(dur=WALL_DUR, cues=cues)))
    captions = json.loads((CLEAN / "answers.caps.json").read_text())
    (CLEAN / f"{name}.caps.json").write_text(json.dumps(captions[:1]))


if __name__ == "__main__":
    for vertical in (False, True):
        wall(vertical)
