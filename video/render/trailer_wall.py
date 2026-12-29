"""Both trailers. Nine live windows, with one voice in focus at a time."""
import json

from cut import B, info

DURATION = 9.4


def render_wall(ff, vert):
    name = "wall_v" if vert else "wall"
    clean = B / "clips-nocap"
    # The centre is Rohan's answer and cursor. Surround it with contrasting desktops.
    runs = [("answers", 11.1), ("conduct", 3.9), ("student", 2),
            ("treplies", 0), ("answers", 0), ("treplies", 0),
            ("ring", .4), ("chess", 2), ("student", 17)]
    # Speaker slot, trailer time, source, cue filename, caption index.
    speakers = [(4, .15, "answers", "out/rohan3/reply-1.wav", 0),
                (7, 3.03, "chess", "out/chess/reply-1.wav", 1),
                (3, 4.55, "answers", "out/ananya/reply-1.wav", 6),
                (5, 6.72, "answers", "out/aditya/reply-1.wav", 7)]
    cues = [dict(at=1.92, file="sfx/swoosh_low.wav", gain=-18),
            dict(at=7.07, file="sfx/click.wav", gain=-17)]
    captions, lights = [], {}
    for slot, start, scene, file, index in speakers:
        cue = next(c for c in info(scene)["cues"] if c["file"] == file)
        caption = json.loads((clean / f"{scene}.caps.json").read_text())[index]
        end = start + cue["dur"]
        cues.append(dict(cue, at=start, pan=(slot % 3 - 1)*.23))
        captions.append(dict(caption, a=start, b=end+.08))
        lights[slot] = (start, end)
    inputs, filters, positions = [], [], []
    for k, (scene, start) in enumerate(runs):
        inputs += ["-ss", str(start), "-t", str(DURATION), "-i", clean / f"{scene}.mp4"]
        chain = f"[{k}:v]fps=30,setpts=PTS-STARTPTS"
        if scene == "treplies":
            chain += f",crop=960:540:{0 if k == 3 else 960}:270,scale=1920:1080"
        if vert:
            # Keep the action in the middle of each phone window. The board
            # needs its full width, so give it a dark surround above and below.
            if k == 7:
                chain += ",crop=1080:1080:304:0,scale=704:704,pad=704:1080:0:188:color=0x262522"
            else:
                left = [1200, 608, 1200, 1200, 1200, 1200, 1120, None, 0][k]
                if k == 4:
                    # Follow the cursor to the left report tab, then the new note.
                    left = "600*(1+cos(PI*clip((t-4.8)/1.6,0,1)))+600*(1-cos(PI*clip((t-7.1)/1.1,0,1)))"
                elif k == 2:
                    left = "560+320*(1-cos(PI*clip((t-4.3)/1.2,0,1)))"
                chain += f",crop=704:1080:'{left}':0"
        elif k == 8:
            chain += ",crop=960:540:0:168,scale=1920:1080"
        if k in lights:
            a, b = lights[k]
            if k == 4:
                a = 2.12  # frame the centre only once its edges enter the shot
            chain += f",drawbox=color=0xff8a3d:t=12:enable='between(t,{a},{b})'"
        filters.append(chain + f",setsar=1[v{k}]")
        step = 744 if vert else 1960
        positions.append(f"{k%3*step}_{k//3*1120}")
    # Reserve space under the bottom row for both scripts. The camera starts
    # tight on the actual note, then centres the grid as it pulls back.
    if vert:
        pad, zoom, x, y, size = "2250:4000:29:174", 2250/644, 808, 1262, "1080x1920"
    else:
        pad, zoom, x, y, size = "6784:3816:472:64", 6784/1472, 2880, 1202, "1920x1080"
    filters.append("".join(f"[v{k}]" for k in range(9)) +
                   f"xstack=inputs=9:layout={'|'.join(positions)}:fill=0x101114:shortest=1,"
                   f"pad={pad}:color=0x101114[grid]")
    power = "(0.5+0.5*cos(PI*clip((on-54)/58,0,1)))"
    ratio = f"((1-1/zoom)/(1-1/{zoom}))"
    filters.append(f"[grid]zoompan=z='pow({zoom},{power})':x='{x}*{ratio}':"
                   f"y='{y}*{ratio}':d=1:s={size}:fps=30,setsar=1[vo]")
    out = clean / f"{name}.mp4"
    ff(*inputs, "-filter_complex", ";".join(filters), "-map", "[vo]", "-c:v", "libx264",
       "-crf", "16", "-pix_fmt", "yuv420p", out)
    for edge, seek in [("start", ["-frames:v", "1"]), ("end", ["-update", "1"])]:
        ff(*(["-sseof", "-0.2"] if edge == "end" else []), "-i", out, *seek, "-q:v", "2",
           B / "trailer" / f"wall-{edge}{'-v' if vert else ''}.jpg")
    (clean / f"{name}.json").write_text(json.dumps(dict(dur=DURATION, cues=cues)))
    (clean / f"{name}.caps.json").write_text(json.dumps(captions))
