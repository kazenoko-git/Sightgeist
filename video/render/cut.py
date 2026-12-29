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
    ("silence", 0.3, None),
    ("conduct", None, None),
    ("home", None, None),
    ("discover", None, 9.65),
    ("asks", 0.35, None),
    ("answers", None, None),
    ("chess", None, None),
    ("ring", None, None),
    ("student", None, None),
    ("outro", None, None),
]
# The soundtrack: Vivaldi's Winter for string quartet (music/, Pixabay licence). Each entry plays
# `src` seconds of a movement from a point in the edit: (scene, offset) where offset is seconds
# from the scene's start, or "end-x" / "piano+x" (the piano scene's first note). Cuts sit on the
# music's own phrase ends (render/energy and fine onset scans, see the comments).
W1, W2 = "music/w1-allegro-non-molto.wav", "music/w2-largo.wav"
MUSIC = {"full": [
    # the overwhelm: the 1st movement's quiet solo stretch, then its crescendo to the tutti at 70.4 s;
    # the hard cut to silence lands on the peak. In at once: the hook is the first frame
    dict(file=W1, src=56.45, at=("open", 0), to=("open", "end"), gain=-7, fadein=.25, fadeout=.02, duck=False),
    # Sightgeist's own piano plays Winter at 0.6x; on its bar 4 downbeat (plan 8.571 s, where the fourth
    # voice comes in) the quartet takes the same bar of its recording (10.047 s; chroma and onset matched,
    # render/scenes/conduct.js HAND), sped to the piano's tempo, and carries on under the door into Rohan's room
    dict(file=W1, src=10.047 - .6 * 1.15, at=("conduct", "piano+7.971"), to=("home", 1.3), gain=-5, fadein=.6, fadeout=1.3, duck=False, tempo=1.15),
    # Rohan, the discovery and every answer: the Largo
    dict(file=W2, src=0.0, at=("home", 3.2), to=("answers", "end"), gain=-10, fadein=3.0, fadeout=1.4),
    # chess: the 1st movement's opening again, low
    dict(file=W1, src=3.0, at=("chess", 0.0), to=("student", 0.9), gain=-14, fadein=1.0, fadeout=2.2),
    # the night before the exam: the Largo again, low
    dict(file=W2, src=62.0, at=("ring", "end-1.6"), to=("student", "end"), gain=-14, fadein=1.3, fadeout=.8),
    # the ending: the 1st movement's last drive (from its phrase start at 192.25 s) to its final chord on the end card
    dict(file=W1, src=192.25, at=("outro", 0.0), to=("outro", "end"), gain=-8, fadein=.05, fadeout=1.2, duck=False),
]}


def info(scene: str) -> dict:
    return json.loads((B / "clips" / f"{scene}.json").read_text())


def path(f: str) -> Path:
    return B / f if f.startswith(("sfx/", "music/")) else V / f


def dur_of(f: Path) -> float:
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)]))


def srt_time(x: float) -> str:
    ms = int(round(x * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def caption_rows(segs):
    """Every caption in the cut, from the scenes' own caption timelines: (start, end, line, english, is Sightgeist)."""
    rows = []
    for scene, a, b, at in segs:
        f = B / "clips" / f"{scene}.caps.json"
        if not f.exists():
            continue
        for c in json.loads(f.read_text()):
            s, e = max(c["a"], a), min(c["b"], b)
            if e - s < .2:
                continue
            rows.append((at + s - a, at + e - a, c["text"], c["en"], c.get("sg", False)))
    return sorted(rows)


def captions(segs, out: Path):
    """Two .srt files: the lines as said (in their own script) and their English. Timed to the cut,
    so they fit both the captioned and the clean video."""
    rows0 = caption_rows(segs)
    said = [(s, e, t) for s, e, t, en, sg in rows0]
    english = [(s, e, en or t) for s, e, t, en, sg in rows0]   # a line said in English is its own translation
    for name, rows in (("", said), (".en", english)):
        rows.sort()
        rows = [(s, min(e, rows[i + 1][0] - .02) if i + 1 < len(rows) else e, t) for i, (s, e, t) in enumerate(rows)]   # no overlaps
        p = out.with_name(out.stem + name + ".srt")
        p.write_text("".join(f"{i}\n{srt_time(s)} --> {srt_time(e)}\n{t}\n\n" for i, (s, e, t) in enumerate(rows, 1)), encoding="utf-8")
        print(f"wrote {p} ({len(rows)} captions)")


def build(edl, out: Path, music=None, vertical=False, clean: Path | None = None, layout=None, caps_bottom=None, size=None):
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
    src = "clips-nocap" if vertical or layout else "clips"   # these cuts draw their own captions
    for k, (scene, a, b, _) in enumerate(segs):
        vin += ["-i", str(B / src / f"{scene}.mp4")]
        lay = layout[k] if layout else None   # a per-shot picture filter (render/trailer.py), {i} for its labels
        vf.append(f"[{k}:v]trim=start={a:.3f}:end={b:.3f},setpts=PTS-STARTPTS,fps=30" + (f",{lay.format(i=f's{k}')}" if lay else "") + f",setsar=1[v{k}]")
    vf.append("".join(f"[v{k}]" for k in range(len(segs))) + f"concat=n={len(segs)}:v=1:a=0[vc]")
    if layout:  # captions at the very bottom of the frame, one transparent picture per line (capimg.py)
        from capimg import render_caps
        rows = caption_rows(segs)
        pngs = render_caps(rows, out.with_suffix(".caps"))
        last = "vc"
        for i, ((s0, e0, *_), png) in enumerate(zip(rows, pngs)):
            vin += ["-i", str(png)]
            vf.append(f"[{last}][{len(segs) + i}:v]overlay=x=(W-w)/2:y=H-h-{caps_bottom or 14}:enable='between(t,{s0:.3f},{e0:.3f})'[cc{i}]")
            last = f"cc{i}"
        vf.append(f"[{last}]null[vo]")
    elif vertical:  # 1080x1350: the picture centred, a soft blurred fill above and below
        vf.append("[vc]split[a][b];[a]scale=1080:-2,boxblur=30:3,eq=brightness=-0.22:saturation=0.8,scale=1080:1350:force_original_aspect_ratio=increase,crop=1080:1350[bg];"
                  "[b]scale=1080:-2[fg];[bg][fg]overlay=0:(H-h)/2[vv0]")
        # captions under the picture, 8% from the bottom edge: one transparent picture per line (capimg.py)
        from capimg import render_caps
        rows = caption_rows(segs)
        pngs = render_caps(rows, B / "caps-vertical")
        last = "vv0"
        for i, ((s, e, *_), png) in enumerate(zip(rows, pngs)):
            vin += ["-i", str(png)]
            nxt = f"vv{i + 1}"
            vf.append(f"[{last}][{len(segs) + i}:v]overlay=x=(W-w)/2:y=H-h-108:enable='between(t,{s:.3f},{e:.3f})'[{nxt}]")
            last = nxt
        vf.append(f"[{last}]null[vo]")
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
    def when(scene, off):
        t0, t1 = starts[scene]
        if off == "end": return t1
        if isinstance(off, str) and off.startswith("end-"): return t1 - float(off[4:])
        if isinstance(off, str) and off.startswith("piano+"):
            first = next(c["at"] for c in info(scene)["cues"] if c.get("piano"))
            return t0 + first + float(off[6:])
        return t0 + off
    for m in (music or []):
        fa, fb = when(*m["at"]), when(*m["to"])
        cues.append({"file": path(m["file"]), "start": fa, "off": m["src"], "len": fb - fa, "gain": m["gain"], "fadein": m.get("fadein", .5),
                     "fadeout": m.get("fadeout", 1.0), "music": True, "duck": m.get("duck", True), "tempo": m.get("tempo")})
    for k, c in enumerate(cues):
        ain += ["-i", str(c["file"])]
        pan = c.get("pan", 0)
        l, r = min(1, 1 - pan), min(1, 1 + pan)
        tp = c.get("tempo") or 1.0   # a pitch-kept speed-up: `len` seconds of output take len*tempo of the source
        chain = (f"[{n + k}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=start={c['off']:.3f}:duration={c['len'] * tp:.3f},"
                 + (f"asetpts=PTS-STARTPTS,atempo={tp:.4f}," if tp != 1.0 else "") +
                 f"asetpts=PTS-STARTPTS,volume={c.get('gain', 0)}dB,pan=stereo|c0={l:.2f}*c0|c1={r:.2f}*c1")
        if c.get("fadein"): chain += f",afade=t=in:d={c['fadein']}"
        fo = c.get("fadeout", 0.015)
        chain += f",afade=t=out:st={max(0, c['len'] - fo):.3f}:d={fo}"
        ms = int(c["start"] * 1000)
        chain += f",adelay={ms}|{ms}[a{k}]"
        af.append(chain)
    # three buses: music (ducked under the voices), voices, everything else
    def bus(ids, name):
        if not ids: af.append(f"anullsrc=r=48000:cl=stereo,atrim=duration={total:.3f}[{name}]"); return
        af.append("".join(f"[a{k}]" for k in ids) + (f"amix=inputs={len(ids)}:normalize=0:dropout_transition=0" if len(ids) > 1 else "anull") + f"[{name}]")
    duck = [k for k, c in enumerate(cues) if c.get("music") and c.get("duck")]
    free = [k for k, c in enumerate(cues) if c.get("music") and not c.get("duck")]
    vox = [k for k, c in enumerate(cues) if c.get("voice")]
    oth = [k for k, c in enumerate(cues) if not c.get("music") and not c.get("voice")]
    bus(duck, "mduck0"); bus(free, "mfree"); bus(vox, "vox0"); bus(oth, "oth")
    af.append("[vox0]asplit[vox][key]")
    af.append("[mduck0][key]sidechaincompress=threshold=0.015:ratio=6:attack=25:release=450:knee=4[mduck]")
    af.append(f"[mduck][mfree][vox][oth]amix=inputs=4:normalize=0:dropout_transition=0,atrim=duration={total:.3f},apad=whole_dur={total:.3f}[mix]")
    mixwav = out.with_suffix(".mix.wav")
    run(["ffmpeg", "-v", "error", "-y", *ain, "-filter_complex", ";".join(shift(af, n)), "-map", "[mix]", "-c:a", "pcm_f32le", str(mixwav)])
    # loudness: two passes to -16 LUFS, true peak under -1.5
    m = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(mixwav), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    j = json.loads(m[m.rindex("{"):m.rindex("}") + 1])
    ln = (f"loudnorm=I=-16:TP=-1.5:LRA=11:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:"
          f"measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true")
    run(["ffmpeg", "-v", "error", "-y", *vin, "-i", str(mixwav), "-filter_complex", ";".join(vf) + f";[{len(vin) // 2}:a]{ln},aresample=48000,alimiter=limit=0.82:level=false:attack=2:release=60[ao]",
         "-map", "[vo]", "-map", "[ao]", "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
         "-c:a", "aac", "-b:a", "192k", str(out)])
    print(f"wrote {out} ({total:.1f} s)")
    if clean:  # the same cut and sound, from the clips rendered without captions
        vin2 = [x.replace(f"{B}/clips/", f"{B}/clips-nocap/") if x.endswith(".mp4") else x for x in vin]
        run(["ffmpeg", "-v", "error", "-y", *vin2, "-i", str(out), "-filter_complex", ";".join(vf), "-map", "[vo]", "-map", f"{n}:a",
             "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-c:a", "copy", str(clean)])
        print(f"wrote {clean}")
        captions(segs, clean)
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
        build(FULL, B / "sightgeist-demo.mp4", MUSIC["full"], clean=B / "sightgeist-demo-youtube.mp4")
    elif which == "test":
        build([(s, None, None) for s in sys.argv[2:]], B / "test.mp4")
    elif which in ("short", "vertical"):
        from short import SHORT, SHORT_MUSIC
        build(SHORT, B / ("sightgeist-30s.mp4" if which == "short" else "sightgeist-30s-vertical.mp4"), SHORT_MUSIC, vertical=which == "vertical")
