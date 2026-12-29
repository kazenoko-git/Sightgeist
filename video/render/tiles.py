"""Frames of the rendered scenes for the outro's wall of screens (build/tiles/<i>.jpg).
Run after the scenes are rendered:   cd video && uv run --project ../core python render/tiles.py
A negative time counts from the scene's end. Tile 5 is the student's last frame (the outro starts
on it, then pulls back)."""
import json, subprocess
from pathlib import Path

B = Path(__file__).resolve().parent.parent / "build"
TILES = [("asks", 2.5), ("answers", 17.0), ("answers", 22.5), ("answers", 25.0), ("conduct", 13.0), ("student", -0.04),
         ("chess", 11.0), ("ring", 6.5), ("answers", 9.6), ("discover", 4.0), ("home", 6.5), ("answers", 33.0)]
out = B / "tiles"
out.mkdir(exist_ok=True)
for i, (scene, t) in enumerate(TILES):
    dur = json.loads((B / "clips" / f"{scene}.json").read_text())["dur"]
    at = min(dur - .04, t if t >= 0 else dur + t)
    q = ["-q:v", "3"] if i != 5 else ["-q:v", "2"]
    (out / f"{i}.jpg").unlink(missing_ok=True)   # a seek past the last frame writes nothing, silently: never keep a stale tile
    seek = ["-sseof", "-0.3"] if t < 0 else ["-ss", f"{at:.3f}"]   # from the end: decode the last 0.3 s, keep its final frame
    subprocess.run(["ffmpeg", "-v", "error", "-y", *seek, "-i", str((B / "clips-nocap" if (B / "clips-nocap" / f"{scene}.mp4").exists() else B / "clips") / f"{scene}.mp4"), *(["-update", "1"] if t < 0 else ["-frames:v", "1"]),
                    *(["-vf", "scale=1280:-2"] if i != 5 else []), *q, str(out / f"{i}.jpg")], check=True)
missing = [i for i in range(len(TILES)) if not (out / f"{i}.jpg").exists()]
assert not missing, f"no frame for tiles {missing}"
print("tiles in", out)
