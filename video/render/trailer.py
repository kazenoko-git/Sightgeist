"""The 30-second trailer, landscape (X, LinkedIn) and vertical (YouTube Short), from the rendered scenes:

  1. the intro, condensed (its hook, then its pile-up and the hard cut on Winter's tutti);
  2. a quick montage of everyone asking (match cuts on the pill);
  3. the wall: the mirror of the intro's. It opens full-frame on one Sightgeist screen, then pulls
     back to nine of them tiling the frame, each one playing its real run: calm, everything working;
  4. the owner's line, then the end card (scenes/tcard.js; tcard_v for vertical).

    cd video && uv run --project ../core --with playwright python render/trailer.py wall     # the wall clips (needs the scenes)
    ... render/render.py tcard tcard_v --nocap                                               # the cards, over the wall's last frame
    ... render/trailer.py cut                                                                # build/sightgeist-trailer-30s{,-vertical}.mp4

Captions sit at the very bottom of the frame (capimg.py pictures). The vertical cut is composed for
9:16 from the start: every shot is cropped onto its action and enlarged, and its wall is nine vertical tiles.
"""
from __future__ import annotations

import json, math, subprocess, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cut
from cut import B, W1, build, info

TR = B / "trailer"
TR.mkdir(exist_ok=True)
WALL_DUR, HOLD, ZOOM = 6.4, 1.2, 2.5
# the wall's nine screens, row by row; the middle one (Rohan's report click) is where it starts
# (scene, start, vertical crop centre as a fraction of the width)
TILES = [("answers", 0.15, .80), ("answers", 13.4, .80), ("conduct", 9.0, .50),
         ("chess", 6.5, .40), ("answers", 5.6, .78), ("student", 6.5, .82),
         ("ring", 3.0, .74), ("student", 16.5, .16), ("answers", 23.5, .80)]

# the edit: (scene, in, out, vertical crop: (centre x as a fraction, crop width in px of 1920) or None)
EDL = [
    ("open", 0.0, 3.0, (.5, 820)), ("open", 10.6, 14.0, (.5, 820)),
    ("asks", 1.05, 2.3, (.5, 780)), ("asks", 3.95, 5.2, (.58, 780)), ("asks", 6.0, 7.25, (.40, 780)), ("asks", 8.05, 9.3, (.55, 780)),
    ("chess", 1.65, 2.9, (.47, 780)), ("student", 0.5, 1.75, (.5, 780)),
    ("wall", None, None, None), ("tcard", None, None, None),
]
MUSIC = [
    # Winter's crescendo under the intro, its tutti (70.37 s) on the hard cut, running on under the asks and the wall
    dict(file=W1, src=70.37 - 6.4, at=("open", 0), to=("tcard", 3.3), gain=-8, fadein=.2, fadeout=.6, duck=True),
    # the final chord on the end card (the 1st movement's last bars)
    dict(file=W1, src=202.4, at=("tcard", 3.3), to=("tcard", "end"), gain=-8, fadein=.15, fadeout=.6, duck=False),
]


def ff(*a):
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", *a])
    if r.returncode:
        sys.exit("ffmpeg failed")


def wall(vert: bool):
    """Nine screens on a dark warm ground; a scale per frame pulls back from the middle one to all nine."""
    tw, th = (1080, 1920) if vert else (1920, 1080)
    g = 60
    cw, chh = 3 * tw + 4 * g, 3 * th + 4 * g
    if vert:
        chh = max(chh, round(cw * 16 / 9))
    else:
        cw = max(cw, round(chh * 16 / 9))
    ox, oy = (cw - (3 * tw + 2 * g)) // 2, (chh - (3 * th + 2 * g)) // 2
    ins, fl = [], []
    for k, (scene, s, cx) in enumerate(TILES):
        ins += ["-ss", f"{s:.3f}", "-t", f"{WALL_DUR:.3f}", "-i", str(B / "clips-nocap" / f"{scene}.mp4")]
        if vert:
            x = min(1920 - 608, max(0, round(cx * 1920 - 304)))
            fl.append(f"[{k}:v]fps=30,crop=608:1080:{x}:0,scale=1080:1920:flags=lanczos,setsar=1[t{k}]")
        else:
            fl.append(f"[{k}:v]fps=30,scale=1920:1080,setsar=1[t{k}]")
    fl.append(f"color=c=0x130d09:s={cw}x{chh}:r=30:d={WALL_DUR}[bg0]")
    last = "bg0"
    for k in range(9):
        c, r = k % 3, k // 3
        fl.append(f"[{last}][t{k}]overlay={ox + c * (tw + g)}:{oy + r * (th + g)}:eof_action=pass[bg{k + 1}]")
        last = f"bg{k + 1}"
    # the pull-back: the middle tile fills the frame, then the whole wall does (an eased, exponential zoom)
    s1 = tw / cw
    e = f"(max(0,min(1,(t-{HOLD})/{ZOOM})))"
    ease = f"({e}*{e}*(3-2*{e}))"
    sc = f"exp(log({s1})*{ease})"
    fl.append(f"[{last}]scale=w='trunc({cw}*{sc}/2)*2':h='trunc({chh}*{sc}/2)*2':eval=frame:flags=bicubic,"
              f"crop={tw}:{th}:(iw-{tw})/2:(ih-{th})/2,setsar=1,format=yuv420p[vo]")
    name = "wall_v" if vert else "wall"
    for d in ("clips", "clips-nocap"):
        (B / d).mkdir(exist_ok=True)
    out = B / "clips-nocap" / f"{name}.mp4"
    ff(*ins, "-filter_complex", ";".join(fl), "-map", "[vo]", "-t", f"{WALL_DUR}", "-c:v", "libx264", "-crf", "17", "-preset", "medium", "-r", "30", str(out))
    (B / "clips" / f"{name}.mp4").unlink(missing_ok=True)
    (B / "clips" / f"{name}.mp4").symlink_to(out)
    # its sound: the middle screen's own (Sightgeist's reply about the report), and a soft swoosh on the pull-back
    a0 = TILES[4][1]
    cues = [{**c, "at": c["at"] - a0, "gain": c.get("gain", 0) - 3} for c in info("answers")["cues"] if a0 <= c["at"] < a0 + WALL_DUR - .5]
    cues.append({"at": HOLD - .15, "file": "sfx/swoosh_low.wav", "gain": -20})
    for d in ("clips", "clips-nocap"):
        (B / d / f"{name}.json").write_text(json.dumps({"dur": WALL_DUR, "cues": cues}, ensure_ascii=False, indent=1))
    ff("-sseof", "-0.2", "-i", str(out), "-update", "1", "-q:v", "2", str(TR / f"wall-end{'-v' if vert else ''}.jpg"))
    print("wrote", out)


def note_png(out: Path):
    """The intro's "*Heavily dramatised." as a small transparent picture, as the intro draws it (scenes/open.js)."""
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
    f = ImageFont.truetype(str(B / "fonts" / "Inter-Variable.ttf"), 26)
    f.set_variation_by_axes([500])
    im = Image.new("RGBA", (360, 50), (0, 0, 0, 0))
    sh = Image.new("RGBA", im.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).text((6, 10), "*Heavily dramatised.", font=f, fill=(0, 0, 0, 230))
    im = Image.alpha_composite(im, sh.filter(ImageFilter.GaussianBlur(3)))
    ImageDraw.Draw(im).text((6, 8), "*Heavily dramatised.", font=f, fill=(200, 200, 208, 205))
    im.save(out)


def vlayout(spec):
    """A landscape shot recomposed for 9:16: cropped onto its action, enlarged to the full width, over a blurred fill."""
    if spec is None:
        return None
    cx, w = spec
    x = min(1920 - w, max(0, round(cx * 1920 - w / 2)))
    hh = round(1080 * 1080 / w)
    return (f"split[{{i}}a][{{i}}b];[{{i}}a]crop={w}:1080:{x}:0,scale=-2:1920,crop=1080:1920,boxblur=28:3,eq=brightness=-0.3:saturation=.7[{{i}}bg];"
            f"[{{i}}b]crop={w}:1080:{x}:0,scale=1080:{hh}:flags=lanczos[{{i}}fg];[{{i}}bg][{{i}}fg]overlay=0:(H-h)/2")


if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "cut"
    if which == "wall":
        wall(False); wall(True)
    else:
        edl = [(s, a, b) for s, a, b, _ in EDL]
        build(edl, B / "sightgeist-trailer-30s.mp4", MUSIC, layout=[None] * len(EDL), caps_bottom=14)
        vedl = [(s + "_v" if s in ("wall", "tcard") else s, a, b) for s, a, b, _ in EDL]
        vmusic = [{**m, "at": (m["at"][0] + ("_v" if m["at"][0] == "tcard" else ""), m["at"][1]), "to": (m["to"][0] + ("_v" if m["to"][0] == "tcard" else ""), m["to"][1])} for m in MUSIC]
        vout = B / "sightgeist-trailer-30s-vertical.mp4"
        build(vedl, vout, vmusic, layout=[vlayout(v) for *_, v in EDL], caps_bottom=60, size=(1080, 1920))
        # the intro's "*Heavily dramatised." sits in a corner the vertical crop leaves out: put it back, for the intro only
        intro = sum(b - a for s, a, b, _ in EDL if s == "open")
        tmp = vout.with_suffix(".tmp.mp4")
        png = TR / "dramatised.png"
        note_png(png)
        ff("-i", str(vout), "-i", str(png), "-filter_complex", f"[0:v][1:v]overlay=x=34:y=H-h-26:enable='lt(t,{intro:.2f})'[v]", "-map", "[v]", "-map", "0:a",
           "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-c:a", "copy", str(tmp))
        tmp.replace(vout)
        print("added the intro's note to", vout)
