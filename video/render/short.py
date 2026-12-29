"""The 30-second cut (script.md, "30-second cut"): (scene, in, out) in each scene's own seconds.
Every cut lands where a spoken line has ended or not begun, so no one is cut off mid-sentence."""

SHORT = [
    ("open", 9.0, 13.0),       # the overwhelm, at its loudest
    ("silence", 0.7, 2.2),     # black, "what if it just helped?"
    ("rohan", 1.3, 3.25),      # "What all can you do?" in Hindi
    ("meena", 1.0, 2.75),      # ... in Tamil
    ("quick", 0.0, 2.3),       # ... in Bengali
    ("meena", 9.75, 11.3),     # Sightgeist: "Shall I fix it?" (its deploy offer)
    ("piano", 14.6, 16.5),     # Für Elise on the piano page
    ("chess", 10.1, 14.0),     # Qh5?? Nxh5, "Hey! My queen!"
    ("teen", 19.95, 22.1),      # the call: "You're not bothering me at all by sharing this."
    ("office", 23.2, 24.85),   # Sightgeist calling: the reminder
    ("office", 25.35, 27.4),   # answered: "Reminder. Call the client"
    ("end", 0.3, 5.6),         # the end card
]
SHORT_MUSIC = [("piano", "start", "start+15.2", -18), ("end", "start", "end", -20)]
