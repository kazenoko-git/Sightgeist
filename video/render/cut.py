"""Edit the rendered scenes into the finished videos: picture cut from build/clips/*.mp4,
sound mixed from every scene's cues (voices, sfx) plus the music bed, loudness-matched.

    cd video && uv run --project ../core python render/cut.py full      # build/sightgeist-demo.mp4
    ... cut.py full --audio                                             # just its sound, to check the mix
    ... cut.py short                                                    # build/sightgeist-30s.mp4
    ... cut.py vertical                                                 # build/sightgeist-30s-vertical.mp4
"""
from __future__ import annotations

import json, math, re, subprocess, sys
from array import array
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
BED = -21.0   # the music's level where nobody speaks, short-term LUFS in the finished video
LOW = -26.5   # ... lower where Rohan's lines come thick and fast (home, discover, asks, answers)
DIP = dict(db=6.0, down=.6, up=1.2, hold=1.5)   # under voices: 6 dB, 600 ms down, 1.2 s back, held across gaps under 1.5 s
EQ = "highpass=f=120:poles=2,lowshelf=f=200:g=-5:t=q:w=0.7"   # the take's low end: the bass drums sit back
MUSIC = {"full": [
    # the overwhelm: the 1st movement's quiet solo stretch, then its crescendo to the tutti at 70.4 s;
    # the hard cut to silence lands on the peak. In at once: the hook is the first frame. Left as it is
    dict(file=W1, src=56.45, at=("open", 0), to=("open", "end"), gain=-7, fadein=.25, fadeout=.02, duck=False),
    # ONE take of the 1st movement from Sightgeist's piano to the end of the student's call, never restarted.
    # The piano plays the plan's first two bars at 0.6x; on its bar 3 downbeat (piano+5.714 s, 16 eighths;
    # scenes/conduct.js HAND) the quartet takes the same bar of its recording (6.655 s; chroma and onset
    # matched), at the piano's tempo (1.15x, pitch kept) and its loudness. In the black before the boot it
    # eases to its own tempo and down to the bed level, and plays on under Rohan, the asks, the answers,
    # chess, the reminder and the night before the exam; voices only dip it. It stays low (LOW) through
    # Rohan's scenes and rises to BED over chess's first seconds; its bass is cut (EQ)
    dict(file=W1, src=6.655 - .6 * 1.15, at=("conduct", "piano+5.114"), to=("student", "end"), fadein=.6, fadeout=1.0, eq=EQ,
         tempo=[(("home", 0.0), 1.15), (("home", 3.0), 1.0)],
         level=[(("home", 0.0), "piano"), (("home", 1.6), LOW), (("chess", 0.0), LOW), (("chess", 3.0), BED)]),
    # the ending: the 1st movement's last drive (from its phrase start at 192.25 s) to its final chord on the end card
    dict(file=W1, src=192.25, at=("outro", 0.0), to=("outro", "end"), fadein=.05, fadeout=1.2, level=[(("outro", 0.0), BED + 1)]),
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


def build(edl, out: Path, music=None, vertical=False, clean: Path | None = None, layout=None, caps_bottom=None, size=None, audio_only=False):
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
        tempo = m.get("tempo")
        if isinstance(tempo, list):  # a tempo that changes along the take: (place in the edit, tempo) knots
            tempo = [(when(*w) - fa, x) for w, x in tempo]
        cues.append({"file": path(m["file"]), "start": fa, "off": m["src"], "len": fb - fa, "gain": m.get("gain", 0), "fadein": m.get("fadein", .5),
                     "fadeout": m.get("fadeout", 1.0), "music": True, "duck": m.get("duck", True), "tempo": tempo, "eq": m.get("eq"),
                     "level": [(when(*w), x) for w, x in m["level"]] if m.get("level") else None})
    def chain(c, i, k):
        pan = c.get("pan", 0)
        l, r = min(1, 1 - pan), min(1, 1 + pan)
        tp = c.get("tempo") or 1.0   # a pitch-kept speed-up: `len` seconds of output take len*tempo of the source
        if isinstance(tp, list):     # one atempo, retuned on the way (asendcmd at the source's own times): no joins
            src, u, last, cmds = 0.0, 0.0, None, []
            while u < c["len"]:
                x = knot(tp, u)
                if last is None or abs(x - last) > 1e-4:
                    cmds.append(f"{src:.3f} atempo@t{k} tempo {x:.4f}"); last = x
                src += x * .05; u += .05
            speed = (f"asetpts=PTS-STARTPTS," + (f"asendcmd=c='{';'.join(cmds[1:])}'," if len(cmds) > 1 else "") +
                     f"atempo@t{k}={knot(tp, 0):.4f},asetpts=PTS-STARTPTS,atrim=duration={c['len']:.3f},")
            srclen = src + .5
        else:
            speed, srclen = (f"asetpts=PTS-STARTPTS,atempo={tp:.4f}," if tp != 1.0 else ""), c["len"] * tp
        ch = (f"[{i}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=start={c['off']:.3f}:duration={srclen:.3f}," + speed +
              f"asetpts=PTS-STARTPTS,volume={c.get('gain', 0)}dB,pan=stereo|c0={l:.2f}*c0|c1={r:.2f}*c1" + (f",{c['eq']}" if c.get("eq") else ""))
        if c.get("fadein"): ch += f",afade=t=in:d={c['fadein']}"
        fo = c.get("fadeout", 0.015)
        ch += f",afade=t=out:st={max(0, c['len'] - fo):.3f}:d={fo}"
        ms = int(c["start"] * 1000)
        return ch + f",adelay={ms}|{ms}[a{k}]"
    def bus(ids, name):
        if not ids: return f"anullsrc=r=48000:cl=stereo,atrim=duration={total:.3f}[{name}]"
        return "".join(f"[a{k}]" for k in ids) + (f"amix=inputs={len(ids)}:normalize=0:dropout_transition=0" if len(ids) > 1 else "anull") + f"[{name}]"
    for k, c in enumerate(cues):
        ain += ["-i", str(c["file"])]
        af.append(chain(c, n + k, k))
    vox = [k for k, c in enumerate(cues) if c.get("voice")]
    oth = [k for k, c in enumerate(cues) if not c.get("music") and not c.get("voice")]
    mixwav = out.with_suffix(".mix.wav")
    pad = f"atrim=duration={total:.3f},apad=whole_dur={total:.3f}"
    if not any(c.get("level") for c in cues):
        # (the trailers) three buses: music (ducked by a sidechain on the voices), voices, everything else; loudnorm
        duck = [k for k, c in enumerate(cues) if c.get("music") and c.get("duck")]
        free = [k for k, c in enumerate(cues) if c.get("music") and not c.get("duck")]
        af += [bus(duck, "mduck0"), bus(free, "mfree"), bus(vox, "vox0"), bus(oth, "oth")]
        af.append("[vox0]asplit[vox][key]")
        af.append("[mduck0][key]sidechaincompress=threshold=0.015:ratio=6:attack=25:release=450:knee=4[mduck]")
        af.append(f"[mduck][mfree][vox][oth]amix=inputs=4:normalize=0:dropout_transition=0,{pad}[mix]")
        run(["ffmpeg", "-v", "error", "-y", *ain, "-filter_complex", ";".join(shift(af, n)), "-map", "[mix]", "-c:a", "pcm_f32le", str(mixwav)])
        # loudness: two passes to -16 LUFS, true peak under -1.5
        m = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(mixwav), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json", "-f", "null", "-"],
                           capture_output=True, text=True).stderr
        j = json.loads(m[m.rindex("{"):m.rindex("}") + 1])
        final = (f"loudnorm=I=-16:TP=-1.5:LRA=11:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:"
                 f"measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true")
    else:
        final = f"volume={bed_mix(cues, af, ain, n, total, chain, bus, vox, oth, pad, segs, out, mixwav):.2f}dB"
    if audio_only:  # just the sound (build/<name>.mix.wav and .bed.wav), to check the mix quickly
        return
    run(["ffmpeg", "-v", "error", "-y", *vin, "-i", str(mixwav), "-filter_complex", ";".join(vf) + f";[{len(vin) // 2}:a]{final},aresample=48000,alimiter=limit=0.82:level=false:attack=2:release=60[ao]",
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


def knot(pts, x):
    """Straight lines between (x, y) knots, held flat before the first and after the last."""
    if x <= pts[0][0]: return pts[0][1]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        if x <= x1: return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return pts[-1][1]


def loudness(inputs, graph, grid):
    """EBU R128 momentary (400 ms) and short-term (3 s, the window ending at t) loudness of an ffmpeg
    graph's output, sampled on grid (seconds)."""
    log = B / "loudness.log"
    run(["ffmpeg", "-v", "error", "-nostats", "-y", *inputs, "-filter_complex",
         f"{graph},ebur128=metadata=1,ametadata=mode=print:file={log}[o]", "-map", "[o]", "-f", "null", "-"])
    ts, M, S = [], [], []
    for line in log.read_text().splitlines():
        if line.startswith("frame:"): ts.append(float(line.rsplit("pts_time:", 1)[1])); M.append(-120.0); S.append(-120.0)
        elif line.startswith("lavfi.r128.M="): M[-1] = max(-120.0, float(line.split("=")[1]))
        elif line.startswith("lavfi.r128.S="): S[-1] = max(-120.0, float(line.split("=")[1]))
    def on(series):
        res, j = [], 0
        for t in grid:
            while j + 1 < len(ts) and ts[j + 1] <= t: j += 1
            res.append(series[j] if ts else -120.0)
        return res
    return on(M), on(S)


def integrated(wav: Path) -> float:
    e = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(wav), "-af", "ebur128=framelog=verbose", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", e)[-1])


def bed_mix(cues, af, ain, n, total, chain, bus, vox, oth, pad, segs, out, mixwav):
    """The music bed at one loudness. The levelled music cues are mixed alone and measured; a gain curve
    brings their short-term loudness to each cue's level knots (BED, or "piano": the piano cue's own
    loudness as the strings take over from it), and dips them under every spoken line (DIP: gently,
    held across short gaps; never muted). The whole mix then takes one gain to -16 LUFS, which the knots allow
    for, so they hold in the finished video. Writes the mix, and the bed alone as heard (.bed.wav, before
    that gain), prints the bed's level per scene, and returns the gain."""
    lev = [k for k, c in enumerate(cues) if c.get("level")]
    free = [k for k, c in enumerate(cues) if c.get("music") and not c.get("level")]
    def bus(ids, name):  # over a silent base from 0 s, as adelay'd streams start late (and atrim then drops them)
        return (f"anullsrc=r=48000:cl=stereo,atrim=duration={total:.3f}[z{name}];[z{name}]" + "".join(f"[a{k}]" for k in ids) +
                f"amix=inputs={len(ids) + 1}:normalize=0:dropout_transition=0[{name}]")   # amix takes its first input's clock
    R = 10
    grid = [i / R for i in range(int(total * R) + 2)]
    raw, envf, bedwav = out.with_suffix(".bedraw.wav"), out.with_suffix(".env.f32"), out.with_suffix(".bed.wav")
    run(["ffmpeg", "-v", "error", "-y", *sum((["-i", str(cues[k]["file"])] for k in lev), []), "-filter_complex",
         ";".join([chain(cues[k], j, k) for j, k in enumerate(lev)] + [bus(lev, "b0"), f"[b0]{pad}[b]"]), "-map", "[b]", "-c:a", "pcm_f32le", str(raw)])
    def cover(t):  # the levelled cue playing steadily at t (past its fades)
        for k in lev:
            c = cues[k]
            if c["start"] + c["fadein"] + .3 <= t <= c["start"] + c["len"] - c["fadeout"]: return c
    pc = next((c for c in cues if c.get("piano")), None)
    plevel = {}
    def piano_level(c):  # the piano's short-term loudness over the second before the strings are fully in
        pg = [x / R for x in range(int(pc["len"] * R) + 1)]
        _, S = loudness(["-i", str(pc["file"])], f"[0:a]volume={pc.get('gain', 0)}dB", pg)
        t1 = c["start"] + c["fadein"] - pc["start"]
        v = [S[i] for i, t in enumerate(pg) if t1 - 1 <= t <= t1 and S[i] > -60]
        return sum(v) / len(v)
    def target(c, t, G):  # in the terms of the bed before the final gain G
        if "piano" in [y for _, y in c["level"]] and id(c) not in plevel: plevel[id(c)] = piano_level(c)
        return knot([(x, plevel[id(c)] if y == "piano" else y - G) for x, y in c["level"]], t)
    iv = sorted((cues[k]["start"], cues[k]["start"] + cues[k]["len"]) for k in vox)
    merged = []
    for a0, b0 in iv:
        if merged and a0 - merged[-1][1] < DIP["hold"]: merged[-1][1] = max(merged[-1][1], b0)
        else: merged.append([a0, b0])
    def dip(t):  # 0 to 1: how far the bed is down under a voice (raised-cosine ramps)
        w = 0.0
        for a0, b0 in merged:
            dn, up = DIP["down"], DIP["up"]
            if a0 - dn <= t <= b0 + up:
                x = 1.0 if a0 <= t <= b0 else (t - a0 + dn) / dn if t < a0 else 1 - (t - b0) / up
                w = max(w, .5 - .5 * math.cos(math.pi * x))
        return w
    envin = ["-f", "f32le", "-ar", "100", "-ac", "1", "-i", str(envf)]
    fmt = "aformat=sample_fmts=flt:sample_rates=48000:channel_layouts=stereo"
    def write_env(g, duck):
        vals = array("f")
        for i in range(int((total + 1) * 100)):
            t = i / 100
            j = min(int(t * R), len(g) - 2); fr = t * R - j
            vals.append(10 ** ((g[j] * (1 - fr) + g[j + 1] * fr - (DIP["db"] * dip(t) if duck else 0)) / 20))
        envf.write_bytes(vals.tobytes())
    def mult(b, e):  # the bed times the gain curve
        return f"[{e}:a]aresample=48000,pan=stereo|c0=c0|c1=c0,{fmt}[env];[{b}]{fmt}[bf];[bf][env]amultiply"
    centred = lambda S: [S[min(i + int(1.5 * R), len(S) - 1)] for i in range(len(S))]   # S at t covers t-3..t
    def smooth(g):  # gaps take the nearest value; then a 3 s moving average
        last = next((v for v in g if v is not None), 0.0)
        g = [last := (v if v is not None else last) for v in g]
        w = int(1.5 * R)
        return [sum(g[max(0, i - w):i + w + 1]) / len(g[max(0, i - w):i + w + 1]) for i in range(len(g))]
    _, S0 = loudness(["-i", str(raw)], "[0:a]anull", grid)
    S0 = centred(S0)
    G = 0.0
    for _ in range(4):
        g = smooth([max(-15, min(15, target(c, t, G) - S0[i])) if (c := cover(t)) and S0[i] > -50 else None for i, t in enumerate(grid)])
        for _ in range(3):  # take out what the smoothing and the 3 s window left
            write_env(g, False)
            _, S1 = loudness(["-i", str(raw), *envin], mult("0:a", 1), grid)
            S1 = centred(S1)
            g = smooth([g[i] + .8 * (target(c, t, G) - S1[i]) if (c := cover(t)) and S1[i] > -50 else g[i] for i, t in enumerate(grid)])
        write_env(g, True)
        e = n + len(cues)
        graph = af + [bus(lev, "b0"), bus(free, "mfree"), bus(vox, "vox"), bus(oth, "oth"), mult("b0", e) + ",asplit[bed][bedc]",
                      f"[bed][mfree][vox][oth]amix=inputs=4:normalize=0:dropout_transition=0,{pad}[mix]", f"[bedc]{pad}[bedo]"]
        run(["ffmpeg", "-v", "error", "-y", *ain, *envin, "-filter_complex", ";".join(shift(graph, n)), "-map", "[mix]", "-c:a", "pcm_f32le", str(mixwav),
             "-map", "[bedo]", "-c:a", "pcm_f32le", str(bedwav)])
        G1 = -16 - integrated(mixwav)
        done = abs(G1 - G) < .3
        G = G1
        if done: break
    # the check, in the finished video's terms: the levelled bed before its dips (all along), and the bed
    # as heard wherever nobody is speaking
    write_env(g, False)
    _, L = loudness(["-i", str(raw), *envin], mult("0:a", 1) + f",volume={G:.2f}dB", grid)
    M, S = loudness(["-i", str(bedwav)], f"[0:a]volume={G:.2f}dB", grid)
    free_of = lambda t0, t1: not any(a0 - DIP["down"] < t1 and b0 + DIP["up"] > t0 for a0, b0 in merged)
    rng = lambda v: f"{min(v):6.1f} to {max(v):6.1f} ({len(v) / R:5.1f} s)" if v else f"{'none':>26s}"
    print(f"final gain {G:+.2f} dB. The bed, LUFS: levelled, before the dips (S, 3 s) | where nobody speaks (S, 3 s) | (M, 400 ms)")
    for scene, a, b, at in segs:
        span = [(i, t) for i, t in enumerate(grid) if at <= t <= at + b - a]
        lv = [L[i] for i, t in span if cover(t - 3) is cover(t) is not None]
        s = [S[i] for i, t in span if cover(t - 3) is cover(t) is not None and free_of(t - 3, t)]
        m = [M[i] for i, t in span if cover(t - .4) is cover(t) is not None and free_of(t - .4, t)]
        if lv or m:
            print(f"  {scene:9s} {rng(lv)} | {rng(s)} | {rng(m)}")
    return G


def shift(af, n):  # inputs are numbered without the video inputs in the mix pass
    return [re.sub(r"\[(\d+):a\]", lambda m: f"[{int(m[1]) - n}:a]", x) for x in af]


def run(cmd):
    r = subprocess.run(cmd)
    if r.returncode:
        sys.exit(f"ffmpeg failed: {' '.join(cmd)[:400]}")


if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "full"
    if which == "full":
        build(FULL, B / "sightgeist-demo.mp4", MUSIC["full"], clean=B / "sightgeist-demo-youtube.mp4", audio_only="--audio" in sys.argv)
    elif which == "test":
        build([(s, None, None) for s in sys.argv[2:]], B / "test.mp4")
    elif which in ("short", "vertical"):
        from short import SHORT, SHORT_MUSIC
        build(SHORT, B / ("sightgeist-30s.mp4" if which == "short" else "sightgeist-30s-vertical.mp4"), SHORT_MUSIC, vertical=which == "vertical")
