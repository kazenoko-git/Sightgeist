"""The team's logo for the video: refs/wingit-logo.webp (white script on near-black) keyed onto
transparency by its brightness and trimmed, as build/brand/wingit.png.

    cd video && uv run --with pillow --with numpy python render/brand.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

V = Path(__file__).resolve().parent.parent
im = np.asarray(Image.open(V / "refs" / "wingit-logo.webp").convert("L")).astype(float)
a = np.clip((im - 28) * 1.25, 0, 255)   # the near-black ground goes fully clear; the white strokes stay
ys, xs = np.nonzero(a > 40)
a = a[ys.min() - 20: ys.max() + 20, xs.min() - 20: xs.max() + 20]
out = np.zeros(a.shape + (4,), np.uint8)
out[..., :3] = 255
out[..., 3] = a.astype(np.uint8)
(V / "build" / "brand").mkdir(parents=True, exist_ok=True)
Image.fromarray(out).save(V / "build" / "brand" / "wingit.png")
print("wrote build/brand/wingit.png", out.shape)
