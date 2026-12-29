"""Collect the real replies (out/) into build/data.js for the scenes: what Sightgeist said and
drew, its voice clips and their lengths, the people's lines, the chess moves, the piano plan.
Nothing here is written by hand: it is all read from out/.

    cd video && uv run --project ../core python render/data.py
"""
import json, subprocess
from pathlib import Path

V = Path(__file__).resolve().parent.parent
OUT = V / "out"


def dur(f: Path) -> float:
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)]))


def scene(name: str) -> dict:
    d = json.loads((OUT / name / "events.json").read_text())
    turns, cur = [], None
    for e in d["events"]:
        if e["type"] == "turn" or cur is None:
            cur = {"request": e.get("request", d.get("request")), "replies": [], "notes": [], "clips": [], "cursor": []}
            turns.append(cur)
            if e["type"] == "turn":
                continue
        if e["type"] == "reply":
            cur["replies"].append(e["text"])
        elif e["type"] == "draw" and e["mark"].get("kind") == "note":
            cur["notes"].append({"id": e["mark"]["id"], "text": e["mark"]["text"]})
        elif e["type"] == "speak":
            f = OUT / name / e["audio"]
            cur["clips"].append({"file": f"out/{name}/{e['audio']}", "dur": round(dur(f), 3), "t": e.get("t")})
        elif e["type"] == "cursor":
            cur["cursor"].append({k: e[k] for k in ("x", "y", "label", "click", "t") if k in e})
        elif e["type"] in ("nudge", "answered"):
            cur.setdefault("extra", []).append(e)
    return {"request": d.get("request") or d["requests"][0], "turns": turns, "blocked": d.get("blocked_actions", [])}


data = {name: scene(name) for name in ["rohan", "meena", "piano", "chess", "teen", "office", "remind", "piano2", "teen2", "ring",
                                    "rohan3", "ananya", "aditya", "student", "piano3", "piano4", "piano5"]}
lines = json.loads((OUT / "voices" / "lines.json").read_text())
for k, v in lines.items():
    v["file"] = f"out/voices/{k}.wav"
    v["dur"] = round(dur(OUT / "voices" / f"{k}.wav"), 3)
data["voices"] = lines
data["chess_moves"] = json.loads((OUT / "chess" / "moves.json").read_text())
(V / "build").mkdir(exist_ok=True)
(V / "build" / "data.js").write_text("const SG = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n")
print("wrote build/data.js")
