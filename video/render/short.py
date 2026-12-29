"""The 30-second cut: its own scene (scenes/ad.js, one idea per beat on a clean stage), then the end card."""

SHORT = [
    ("ad", None, None),
    ("end", 0.3, 5.0),
]
W1 = "music/w1-allegro-non-molto.wav"
SHORT_MUSIC = [
    # Winter's opening pulse under the beats, building
    dict(file=W1, src=0.0, at=("ad", 0.0), to=("ad", "end"), gain=-13, fadein=.4, fadeout=.6),
    # the final chord on the end card (the 1st movement's last bars, ending at 207.2 s)
    dict(file=W1, src=202.4, at=("end", 0.0), to=("end", "end"), gain=-9, fadein=.1, fadeout=.6, duck=False),
]
