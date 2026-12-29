"""Edit the rendered scenes into the finished videos: picture cut from build/clips/*.mp4,
sound mixed from every scene's cues (voices, sfx) plus the music bed, loudness-matched.

    cd video && uv run --project ../core python render/cut.py full      # build/sightgeist-demo.mp4
    ... cut.py short                                                    # build/sightgeist-30s.mp4
    ... cut.py vertical                                                 # build/sightgeist-30s-vertical.mp4
"""
from __future__ import annotations

import json, re, subprocess, sys
from pathlib import Path

V = Path(__file__).resolve().parent.parent
B = V / "build"

# (scene, in, out) in each scene's own seconds; None = its start / end
FULL = [
    ("open", None, None),
    ("silence", None, None),
    ("discover", 0.5, 12.7),
    ("rohan", 0.4, None),
    ("quick", None, None),
    ("meena", 0.4, None),
    ("montage", None, None),
    ("piano", None, None),
    ("chess", 0.3, None),
    ("teen", None, None),
    ("office", None, None),
    ("end", None, None),
]
# the music bed: (from, to) in the edit's seconds, filled in from the scenes' names
MUSIC = {"full": [("montage", "start", "end", -17), ("piano", "start", "start+0.5", -24), ("end", "start", "end", -20)]}


def info(scene: str) -> dict:
    return json.loads((B / "clips" / f"{scene}.json").read_text())


def path(f: str) -> Path:
    return B / f if f.startswith("sfx/") else V / f


def dur_of(f: Path) -> float:
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)]))


def build(edl, out: Path, music=None, vertical=False):
    starts, t = {}, 0.0
    segs = []
    for scene, a, b in edl:
        i = info(scene)
        a = a or 0.0
        b = b if b is not None else i["dur"]
        segs.append((scene, a, b, t))
        starts.setdefault(scene, (t, t + b - a))
        t += b - a
    total = t
    # ---- picture ----
    vin, vf = [], []
    for k, (scene, a, b, _) in enumerate(segs):
        vin += ["-i", str(B / "clips" / f"{scene}.mp4")]
        vf.append(f"[{k}:v]trim=start={a:.3f}:end={b:.3f},setpts=PTS-STARTPTS,fps=30[v{k}]")
    vf.append("".join(f"[v{k}]" for k in range(len(segs))) + f"concat=n={len(segs)}:v=1:a=0[vc]")
    if vertical:  # 1080x1350: the picture centred, a soft blurred fill above and below
        vf.append("[vc]split[a][b];[a]scale=1080:-2,boxblur=30:3,scale=1080:1350:force_original_aspect_ratio=increase,crop=1080:1350[bg];"
                  "[b]scale=1080:-2[fg];[bg][fg]overlay=0:(H-h)/2[vo]")
    else:
        vf.append("[vc]null[vo]")
    # ---- sound ----
    ain, af, n = [], [], len(segs)
    cues = []
    for scene, a, b, at in segs:
        for c in info(scene)["cues"]:
            if c["at"] >= b or c["at"] + c.get("dur", 999) <= a and c["at"] < a:
                continue
            f = path(c["file"])
            length = c.get("dur") or dur_of(f) - c.get("offset", 0)
            start, off = c["at"], c.get("offset", 0)
            if start < a:  # began before this cut's in point
                off += a - start; length -= a - start; start = a
            length = min(length, b - start)  # hard cuts cut the sound too
            if length <= 0.02:
                continue
            cues.append({**c, "file": f, "start": at + start - a, "off": off, "len": length})
    for scene, s0, s1, g in (music or []):
        t0, t1 = starts[scene]
        fa = eval(s0.replace("start", str(t0)).replace("end", str(t1)))
        fb = eval(s1.replace("start", str(t0)).replace("end", str(t1)))
        cues.append({"file": B / "sfx" / "music.wav", "start": fa, "off": fa % 40, "len": fb - fa, "gain": g, "fadein": .8, "fadeout": 1.2})
    for k, c in enumerate(cues):
        ain += ["-i", str(c["file"])]
        pan = c.get("pan", 0)
        l, r = min(1, 1 - pan), min(1, 1 + pan)
        chain = (f"[{n + k}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=start={c['off']:.3f}:duration={c['len']:.3f},"
                 f"asetpts=PTS-STARTPTS,volume={c.get('gain', 0)}dB,pan=stereo|c0={l:.2f}*c0|c1={r:.2f}*c1")
        if c.get("fadein"): chain += f",afade=t=in:d={c['fadein']}"
        fo = c.get("fadeout", 0.015)
        chain += f",afade=t=out:st={max(0, c['len'] - fo):.3f}:d={fo}"
        ms = int(c["start"] * 1000)
        chain += f",adelay={ms}|{ms}[a{k}]"
        af.append(chain)
    af.append("".join(f"[a{k}]" for k in range(len(cues))) + f"amix=inputs={len(cues)}:normalize=0:dropout_transition=0,"
              f"atrim=duration={total:.3f},apad=whole_dur={total:.3f}[mix]")
    mixwav = out.with_suffix(".mix.wav")
    run(["ffmpeg", "-v", "error", "-y", *ain, "-filter_complex", ";".join(shift(af, n)), "-map", "[mix]", "-c:a", "pcm_f32le", str(mixwav)])
    # loudness: two passes to -16 LUFS, true peak under -1.5
    m = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(mixwav), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    j = json.loads(m[m.rindex("{"):m.rindex("}") + 1])
    ln = (f"loudnorm=I=-16:TP=-1.5:LRA=11:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:"
          f"measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true")
    run(["ffmpeg", "-v", "error", "-y", *vin, "-i", str(mixwav), "-filter_complex", ";".join(vf) + f";[{n}:a]{ln},aresample=48000,alimiter=limit=0.82:level=false:attack=2:release=60[ao]",
         "-map", "[vo]", "-map", "[ao]", "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
         "-c:a", "aac", "-b:a", "192k", str(out)])
    print(f"wrote {out} ({total:.1f} s)")
    for scene, a, b, at in segs:
        print(f"  {at:7.2f}  {scene} [{a:.1f}-{b:.1f}]")


def shift(af, n):  # inputs are numbered without the video inputs in the mix pass
    return [re.sub(r"\[(\d+):a\]", lambda m: f"[{int(m[1]) - n}:a]", x) for x in af]


def run(cmd):
    r = subprocess.run(cmd)
    if r.returncode:
        sys.exit(f"ffmpeg failed: {' '.join(cmd)[:400]}")


if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "full"
    if which == "full":
        build(FULL, B / "sightgeist-demo.mp4", MUSIC["full"])
    elif which == "test":
        build([(s, None, None) for s in sys.argv[2:]], B / "test.mp4")
    elif which in ("short", "vertical"):
        from short import SHORT, SHORT_MUSIC
        build(SHORT, B / ("sightgeist-30s.mp4" if which == "short" else "sightgeist-30s-vertical.mp4"), SHORT_MUSIC, vertical=which == "vertical")
