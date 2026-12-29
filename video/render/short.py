"""The 30-second cut: (scene, in, out) in each scene's own seconds, from the second cut's scenes.
Every cut lands where a spoken line has ended or not begun, so no one is cut off mid-sentence."""

SHORT = [
    ("open", 9.4, 14.0),       # the tiled wall of chat apps, to the music's peak
    ("silence", 0.7, 2.7),     # black, "what if it just helped?"
    ("asks", 0.9, 3.9),        # Rohan: "What all can you do?" in Hindi
    ("asks", 3.9, 5.95),       # Meena, in Tamil
    ("answers", 7.4, 11.8),    # Sightgeist brings his Docs window forward: "Yes, of course, your ... is open."
    ("piano", 10.0, 12.6),     # Winter on the piano page, the notes rising
    ("chess", 12.6, 14.6),     # ...Nxh5, "Hey, my queen!"
    ("ring", 4.4, 8.3),        # Sightgeist calls: "Reminder. Call the client"
    ("end", 0.3, 5.6),         # the end card
]
W1, W2 = "music/w1-allegro-non-molto.wav", "music/w2-largo.wav"
SHORT_MUSIC = [
    # the crescendo's last seconds, cut on its peak (as in the full cut)
    dict(file=W1, src=56.45 + 9.4, at=("open", 0), to=("open", "end"), gain=-7, fadein=.3, fadeout=.02, duck=False),
    dict(file=W2, src=0.0, at=("asks", 0.0), to=("answers", "end"), gain=-12, fadein=1.0, fadeout=.4),
    # the piano scene plays its own Winter; then the 1st movement's last drive to its final chord on the end card
    dict(file=W1, src=197.0, at=("chess", 0.0), to=("end", "end"), gain=-12, fadein=.3, fadeout=1.0),
]
