"""Every sound in the video that isn't a voice, synthesised here (nothing sampled or copied):
the opening's drone and glitches, room tone, clicks, typing, the soft tone, the music bed,
Sightgeist's ringtone (the app's own: 880/660 Hz beeps every 3 s), chess clacks, and the
piano playing Sightgeist's real Für Elise plan (out/piano2/timeline.json).

    cd video && uv run --with numpy python render/sounds.py
"""
import json, wave
from pathlib import Path

import numpy as np

V = Path(__file__).resolve().parent.parent
OUT = V / "build" / "sfx"
OUT.mkdir(parents=True, exist_ok=True)
SR = 48000
rng = np.random.default_rng(7)


def save(name, x, stereo=None):
    x = np.asarray(x, dtype=np.float64)
    if stereo is not None:
        x = np.stack([x, stereo], axis=1)
    peak = np.max(np.abs(x)) or 1
    if peak > 0.98:
        x = x / peak * 0.98
    data = (x * 32767).astype(np.int16)
    with wave.open(str(OUT / name), "wb") as w:
        w.setnchannels(2 if data.ndim == 2 else 1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())


def t_(sec):
    return np.arange(int(sec * SR)) / SR


def env(n, a, r, sus=1.0):
    e = np.ones(n) * sus
    ai, ri = int(a * SR), int(r * SR)
    if ai: e[:ai] = np.linspace(0, sus, ai)
    if ri: e[-ri:] *= np.linspace(1, 0, ri)
    return e


def lowpass(x, cutoff):
    a = np.exp(-2 * np.pi * cutoff / SR)
    y = np.zeros_like(x)
    acc = 0.0
    for i in range(len(x)):  # one-pole, fine for our short clips
        acc = (1 - a) * x[i] + a * acc
        y[i] = acc
    return y


def lp_fast(x, cutoff):
    # one-pole low-pass via FFT-domain shaping (fast for long clips)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X /= np.sqrt(1 + (f / cutoff) ** 2)
    return np.fft.irfft(X, len(x))


def pink(n):
    X = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / SR)
    f[0] = 1
    X /= np.sqrt(f)
    y = np.fft.irfft(X, n)
    return y / np.max(np.abs(y))


# ---- the opening: a low drone that swells, beating, with digital glitches ----
def drone(sec=15.0):
    t = t_(sec)
    rise = (t / sec) ** 1.6
    base = 0
    for f, a in [(55, .5), (55.7, .4), (82.4, .25), (110.9, .18), (164.2, .08), (233.1, .05)]:
        base = base + a * np.sin(2 * np.pi * f * t + rng.uniform(0, 6))
    wob = 1 + 0.35 * np.sin(2 * np.pi * 0.23 * t) * rise
    hiss = lp_fast(pink(len(t)), 1800) * (0.08 + 0.35 * rise)
    high = 0.06 * rise * np.sin(2 * np.pi * (880 + 40 * np.sin(2 * np.pi * .5 * t)) * t) * (0.5 + 0.5 * np.sin(2 * np.pi * 7 * t))
    x = (base * wob * (0.35 + 0.65 * rise) + hiss + high) * env(len(t), 1.5, 0.01)
    L = x + 0.02 * rng.standard_normal(len(t)) * rise
    R = np.roll(x, 240) + 0.02 * rng.standard_normal(len(t)) * rise
    save("drone.wav", L * .6, R * .6)


def glitch(name, sec, seed):
    g = np.random.default_rng(seed)
    n = int(sec * SR)
    x = np.zeros(n)
    i = 0
    while i < n:
        L = int(g.uniform(.008, .06) * SR)
        kind = g.integers(0, 3)
        seg = np.arange(min(L, n - i))
        if kind == 0:
            x[i:i + len(seg)] = np.sign(np.sin(2 * np.pi * g.uniform(200, 3000) * seg / SR)) * .5
        elif kind == 1:
            x[i:i + len(seg)] = g.standard_normal(len(seg)) * .6
        else:
            x[i:i + len(seg)] = np.round(np.sin(2 * np.pi * g.uniform(60, 400) * seg / SR) * 3) / 3 * .6
        i += len(seg) + int(g.uniform(0, .05) * SR)
    save(name, x * env(n, .002, .02))


# ---- calm sounds ----
def room(sec=60):
    x = lp_fast(pink(int(sec * SR)), 400) * .5
    save("room.wav", x)


def click():
    t = t_(.05)
    x = (rng.standard_normal(len(t)) * np.exp(-t * 400) * .6 + np.sin(2 * np.pi * 2200 * t) * np.exp(-t * 300) * .4)
    save("click.wav", lp_fast(x, 5000))


def keys(sec=1.2, cps=14):
    n = int(sec * SR)
    x = np.zeros(n)
    k = t_(.03)
    for i in range(int(sec * cps)):
        at = int((i / cps + rng.uniform(-.015, .015)) * SR)
        if at < 0 or at + len(k) >= n: continue
        x[at:at + len(k)] += (rng.standard_normal(len(k)) * np.exp(-k * 300) * rng.uniform(.3, .6))
    save("type.wav", lp_fast(x, 3500))


def tone(name, freqs, sec, decay=1.6, gain=.35):
    t = t_(sec)
    x = sum(np.sin(2 * np.pi * f * t) * (0.6 ** i) for i, f in enumerate(freqs))
    x = x + 0.15 * np.sin(2 * np.pi * freqs[0] * 2 * t) * np.exp(-t * 3)
    save(name, x * np.exp(-t * decay) * env(len(t), .02, .3) * gain)


def ringtone(sec=12):
    """The app's ringtone (main.ts ringtone()): 880, 660, 880, 660 Hz, gain 0.18, every 3 s."""
    n = int(sec * SR)
    x = np.zeros(n)
    def beep(at, f):
        t = t_(.4)
        g = np.interp(t, [0, .03, .35, .4], [0, .18, 0, 0])
        i = int(at * SR)
        x[i:i + len(t)] += (np.sin(2 * np.pi * f * t) * g)[: max(0, n - i)]
    s = 0.0
    while s < sec - 2:
        beep(s, 880); beep(s + .42, 660); beep(s + 1.0, 880); beep(s + 1.42, 660)
        s += 3
    save("ring.wav", x * 3)


def clack():
    t = t_(.12)
    x = np.sin(2 * np.pi * 950 * t) * np.exp(-t * 60) * .5 + rng.standard_normal(len(t)) * np.exp(-t * 200) * .4
    save("clack.wav", lp_fast(x, 4000))


def whoosh(sec=.6):
    t = t_(sec)
    x = pink(len(t)) * np.sin(np.pi * t / sec) ** 2
    save("whoosh.wav", lp_fast(x, 2500) * .7)


# ---- the music bed: warm pads and a soft plucked pattern, 96 bpm, written here ----
def music(sec=150, bpm=96):
    t = t_(sec)
    beat = 60 / bpm
    chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 66]]  # Am7 Fmaj7 Cmaj7 G(add)
    mtof = lambda m: 440 * 2 ** ((m - 69) / 12)
    pad = np.zeros(len(t))
    pl = np.zeros(len(t))
    bar = beat * 4
    for b in range(int(sec / bar) + 1):
        ch = chords[b % 4]
        s, e = int(b * bar * SR), int(min(sec, (b + 1) * bar + .5) * SR)
        if s >= len(t): break
        tt = np.arange(e - s) / SR
        w = env(e - s, .6, .6)
        for m in ch:
            f = mtof(m - 12)
            pad[s:e] += w * (np.sin(2 * np.pi * f * tt) + .3 * np.sin(2 * np.pi * f * 1.003 * tt) + .15 * np.sin(2 * np.pi * 2 * f * tt)) * .08
        pattern = [0, 2, 1, 3, 2, 1, 3, 2]
        for k, idx in enumerate(pattern):
            at = int((b * bar + k * beat / 2) * SR)
            if at >= len(t): break
            nt = t_(.9)
            f = mtof(ch[idx] + 12)
            note = (np.sin(2 * np.pi * f * nt) + .4 * np.sin(2 * np.pi * 2 * f * nt) * np.exp(-nt * 8)) * np.exp(-nt * 4.5) * .09
            L = min(len(note), len(t) - at)
            pl[at:at + L] += note[:L]
        # a soft kick on 1 and 3, a shaker on the off-beats
        for k in (0, 2):
            at = int((b * bar + k * beat) * SR)
            kt = t_(.25)
            kick = np.sin(2 * np.pi * (50 + 60 * np.exp(-kt * 30)) * kt) * np.exp(-kt * 14) * .22
            L = min(len(kick), len(t) - at)
            if L > 0: pad[at:at + L] += kick[:L]
        for k in range(8):
            at = int((b * bar + k * beat / 2 + beat / 4) * SR)
            st = t_(.06)
            sh = rng.standard_normal(len(st)) * np.exp(-st * 70) * .025
            L = min(len(sh), len(t) - at)
            if L > 0: pl[at:at + L] += sh[:L]
    L = lp_fast(pad + pl, 6000)
    R = lp_fast(pad + np.roll(pl, 600), 6000)
    save("music.wav", L, R)


# ---- Rohan comes home: built from filtered noise and sines, nothing sampled ----
def reverb(x, amt=.35, tail=(.023, .041, .067, .097, .139, .19, .26)):
    y = x.copy()
    for i, d in enumerate(tail):
        k = int(d * SR)
        y[k:] += x[:-k] * amt * (.75 ** i)
    return lp_fast(y, 6000)


def door():
    """a front door swinging shut: a soft whoosh of air, the slab's low thud, the latch's click"""
    n = int(1.6 * SR); x = np.zeros(n)
    t = t_(.35); air = lp_fast(pink(len(t)), 900) * np.sin(np.pi * t / .35) ** 2 * .25
    x[:len(t)] += air
    i = int(.32 * SR); tt = t_(.5)
    thud = (np.sin(2 * np.pi * 62 * tt) * .9 + np.sin(2 * np.pi * 97 * tt) * .5) * np.exp(-tt * 14)
    thud += lp_fast(rng.standard_normal(len(tt)), 500) * np.exp(-tt * 30) * 1.4
    x[i:i + len(tt)] += thud
    j = int(.36 * SR); ct = t_(.06)
    latch = (rng.standard_normal(len(ct)) * np.exp(-ct * 220) + np.sin(2 * np.pi * 3100 * ct) * np.exp(-ct * 160) * .6) * .5
    x[j:j + len(ct)] += latch
    j2 = int(.47 * SR); x[j2:j2 + len(ct)] += latch * .45
    save("door.wav", reverb(x, .45))


def steps(count=5, gap=.52):
    n = int((count * gap + .8) * SR); x = np.zeros(n)
    for k in range(count):
        i = int((.1 + k * gap + rng.uniform(-.03, .03)) * SR); tt = t_(.22)
        heel = np.sin(2 * np.pi * (80 + 20 * rng.random()) * tt) * np.exp(-tt * 28) * .7
        scuff = lp_fast(rng.standard_normal(len(tt)), 1800) * np.exp(-tt * 45) * .5
        x[i:i + len(tt)] += (heel + scuff) * (.7 + .3 * rng.random()) * (1 - k * .06)
    save("steps.wav", reverb(x, .3))


def chair():
    """a desk chair pulled out and sat in: casters rolling, a spring's creak, the seat taking weight"""
    n = int(1.5 * SR); x = np.zeros(n)
    t = t_(.55); roll = lp_fast(rng.standard_normal(len(t)), 260) * (np.sin(np.pi * t / .55) ** 1.5) * .9
    roll *= 1 + .5 * np.sin(2 * np.pi * 23 * t)
    x[:len(t)] += roll
    i = int(.62 * SR); ct = t_(.32)
    f = 520 + 160 * np.sin(np.pi * ct / .32)
    creak = np.sin(2 * np.pi * np.cumsum(f) / SR) * (np.abs(np.sin(2 * np.pi * 38 * ct)) ** 3) * np.sin(np.pi * ct / .32) * .28
    x[i:i + len(ct)] += creak
    j = int(.66 * SR); st = t_(.3)
    x[j:j + len(st)] += np.sin(2 * np.pi * 70 * st) * np.exp(-st * 16) * .55
    save("chair.wav", reverb(x, .25))


def pc_on(sec=6.0):
    """the power button's click, then the fans spinning up into a steady, quiet hum"""
    n = int(sec * SR); t = t_(sec)
    x = np.zeros(n)
    ct = t_(.04); x[:len(ct)] += rng.standard_normal(len(ct)) * np.exp(-ct * 300) * .6
    spin = np.clip((t - .15) / 1.6, 0, 1) ** .7
    f = 40 + 95 * spin
    hum = np.sin(2 * np.pi * np.cumsum(f) / SR) * .12 * spin + np.sin(2 * np.pi * np.cumsum(f * 2) / SR) * .04 * spin
    fan = lp_fast(pink(n), 700) * .22 * spin
    x += (hum + fan) * env(n, .01, .4)
    save("pc_on.wav", x)


def chime():
    """a soft two-chord swell when the desktop comes up (our own, not any system's sound)"""
    t = t_(3.2)
    x = np.zeros(len(t))
    for i, m in enumerate([65, 72, 77, 81]):
        f = 440 * 2 ** ((m - 69) / 12)
        a = np.clip((t - i * .08) / .6, 0, 1)
        x += np.sin(2 * np.pi * f * t) * a * np.exp(-t * 1.1) * (.6 ** (i * .5))
    save("chime.wav", x * env(len(t), .02, .8) * .25)


def riser(sec=1.6):
    t = t_(sec)
    x = lp_fast(pink(len(t)), 3500) * (t / sec) ** 2.2
    x += np.sin(2 * np.pi * np.cumsum(200 + 900 * (t / sec) ** 2) / SR) * .15 * (t / sec) ** 2
    save("riser.wav", x * .6)


def hit():
    t = t_(2.2)
    x = (np.sin(2 * np.pi * 48 * t) * np.exp(-t * 3.5) + lp_fast(rng.standard_normal(len(t)), 900) * np.exp(-t * 9) * .7)
    save("hit.wav", reverb(x, .4) * .8)


def swoosh(name, sec, lo, hi):
    t = t_(sec)
    x = pink(len(t)) * np.sin(np.pi * t / sec) ** 3
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= np.exp(-((np.log(f + 1) - np.log((lo + hi) / 2)) ** 2) / 1.4)
    save(name, np.fft.irfft(X, len(x)) * 3)


def keyclick():
    t = t_(.05)
    save("key.wav", lp_fast(rng.standard_normal(len(t)) * np.exp(-t * 500), 4000) * .7)


# ---- the piano: Sightgeist's real plans, played by a simple piano voice ----
def piano(sec=16.0, run="piano2", out="furelise", cents=0.0, scale=1.0):
    """scale: the plan's times multiplied by this (0.6 = the same notes 1/0.6 times as fast)"""
    tl = json.loads((V / "out" / run / "timeline.json").read_text())
    MAP = "1234567890qwertyuiopasdfghjklzxcvbnm"
    low, down, notes = 48, {}, []
    for at, _, k, press in tl:
        at *= scale
        if at > sec: break
        if k in ("left", "right"):
            if press: low = max(24, min(72, low + (12 if k == "right" else -12)))
            continue
        if press:
            if k in down: notes.append((down[k][0], at, down[k][1]))
            down[k] = (at, low + MAP.index(k))
        elif k in down:
            s, n = down.pop(k)
            notes.append((s, at, n))
    n = int((sec + 2) * SR)
    x = np.zeros(n)
    for s, e, m in notes:
        f = 440 * 2 ** ((m - 69 + cents / 100) / 12)
        dur = max(.15, e - s) + .35
        tt = t_(dur)
        v = sum((1 / k ** 1.4) * np.sin(2 * np.pi * f * k * tt) * np.exp(-tt * (2.2 + k * .9)) for k in range(1, 7))
        v *= env(len(tt), .004, .25) * .22
        i = int(s * SR)
        L = min(len(v), n - i)
        x[i:i + L] += v[:L]
    rev = np.zeros_like(x)
    for d, g in [(.031, .35), (.047, .28), (.071, .2), (.11, .14), (.17, .09)]:
        rev[int(d * SR):] += x[: -int(d * SR)] * g
    save(f"{out}.wav", x + lp_fast(rev, 3000))
    (OUT / f"{out}.json").write_text(json.dumps(notes))


def sigh():
    """a tired out-breath through the nose and mouth: breathy noise, falling, no voice"""
    t = t_(1.4)
    x = rng.standard_normal(len(t))
    lo = lp_fast(x, 900) * .8 + lp_fast(x, 2600) * .25
    e = np.clip(t / .18, 0, 1) * np.exp(-np.maximum(0, t - .25) * 2.6)
    save("sigh.wav", reverb(lo * e * .5, .18))


def switch():
    """a wall light switch: a small plastic snap and its thump"""
    t = t_(.25)
    x = rng.standard_normal(len(t)) * np.exp(-t * 260) * .6
    x += np.sin(2 * np.pi * 140 * t) * np.exp(-t * 40) * .35
    save("switch.wav", reverb(x, .15))


def fan(sec=20.0):
    """a desktop PC's fan: a soft airy whir with a low hum, steady"""
    t = t_(sec)
    x = lp_fast(rng.standard_normal(len(t)), 700) * .25 + np.sin(2 * np.pi * 118 * t) * .03 + np.sin(2 * np.pi * 236 * t) * .012
    x *= np.clip(t / 1.5, 0, 1) * (1 + .04 * np.sin(2 * np.pi * .3 * t))
    save("fan.wav", x)


def shutter():
    """a camera shutter: two quick mechanical clicks"""
    n = int(.3 * SR); x = np.zeros(n)
    for at, g in ((0, .7), (.075, .5)):
        tt = t_(.05); i = int(at * SR)
        x[i:i + len(tt)] += rng.standard_normal(len(tt)) * np.exp(-tt * 180) * g
    save("shutter.wav", reverb(lp_fast(x, 6000), .12))


IMOVIE = Path("/Applications/iMovie.app/Contents/Resources")
# Recorded effects, not synthesized: a free-licence file in music/sfx/<name>.* wins; else iMovie's own
# library (recorded, royalty-free in your own projects); else a short silence, so the cue is quiet
# rather than fake until a real recording is dropped in.
REC = {
    "door": [IMOVIE / "iMovie Sound Effects/Door close 1.mp3"],
    "steps": [IMOVIE / "iMovie Sound Effects/Footsteps.mp3"],
    "shutter": [IMOVIE / "iLife Sound Effects/Foley/Camera Shutter.caf"],
    "switch": [], "fan": [], "beep": [],
}


def recorded():
    import subprocess
    mine = V / "music" / "sfx"
    for name, fallbacks in REC.items():
        cands = sorted(mine.glob(name + ".*")) if mine.exists() else []
        src = next((f for f in cands + fallbacks if f.exists()), None)
        out = OUT / f"rec_{name}.wav"
        if src:
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-ar", str(SR), "-ac", "2", str(out)], check=True)
        else:
            save(f"rec_{name}.wav", np.zeros(int(.1 * SR)))
        print(f"rec_{name}: {src or 'none yet (silent)'}")


if __name__ == "__main__":
    drone(); glitch("glitch1.wav", .5, 1); glitch("glitch2.wav", .35, 2); glitch("glitch3.wav", .8, 3)
    room(); click(); keys(); clack(); whoosh(); ringtone()
    tone("tone.wav", [523.25, 784.0], 3.5)
    tone("resolve.wav", [261.63, 392.0, 523.25, 659.25], 6, decay=.7, gain=.3)
    piano()
    # Winter: the recording in music/ sits about 20 cents under A440, so the piano is tuned to it
    piano(30.0, "piano3", "winter_piano", cents=-20)
    piano(40.0, "piano5", "winter_piano5", cents=-20)   # the owner's own vivaldi-winter.mid, at the 0.6x the request asked for
    door(); steps(); chair(); pc_on(); chime(); riser(); hit(); keyclick(); shutter(); recorded()
    swoosh("swish.wav", .45, 900, 5000); swoosh("swoosh_low.wav", .9, 200, 1600)
    print("sounds in", OUT)
