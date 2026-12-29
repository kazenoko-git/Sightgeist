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


# ---- the piano: Sightgeist's real Für Elise plan, played by a simple piano voice ----
def piano(sec=16.0):
    tl = json.loads((V / "out" / "piano2" / "timeline.json").read_text())
    MAP = "1234567890qwertyuiopasdfghjklzxcvbnm"
    low, down, notes = 48, {}, []
    for at, _, k, press in tl:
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
        f = 440 * 2 ** ((m - 69) / 12)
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
    save("furelise.wav", x + lp_fast(rev, 3000))
    (OUT / "furelise.json").write_text(json.dumps(notes))


if __name__ == "__main__":
    drone(); glitch("glitch1.wav", .5, 1); glitch("glitch2.wav", .35, 2); glitch("glitch3.wav", .8, 3)
    room(); click(); keys(); clack(); whoosh(); ringtone()
    tone("tone.wav", [523.25, 784.0], 3.5)
    tone("resolve.wav", [261.63, 392.0, 523.25, 659.25], 6, decay=.7, gain=.3)
    music(); piano()
    print("sounds in", OUT)
