"""Look at pixels, only when the Accessibility list is not enough
(videos, images, canvases, games, charts).

One screenshot (whole screen or a region) → resized JPEG → GLM-5.3 Flash on
Sarvam Token Factory, the cheapest image model there. Needs the Screen
Recording permission for the app running the core.
"""

from __future__ import annotations

import base64
import io
import subprocess
import tempfile
import logging
import time

from PIL import Image
from Quartz import CGPreflightScreenCaptureAccess, CGRequestScreenCaptureAccess


class NoScreenRecording(RuntimeError):
    pass

log = logging.getLogger(__name__)
VISION_MODEL = "glm5.3-flash"
MAX_SIDE = 1280  # px; enough detail, few tokens


def capture(region: tuple[float, float, float, float] | None = None) -> tuple[str, float]:
    """Screenshot (logical px region or whole main screen) → (base64 JPEG, scale).

    scale converts image pixels back to screen points: screen = image * scale.
    """
    if not CGPreflightScreenCaptureAccess():
        CGRequestScreenCaptureAccess()  # adds the app to the list / shows the prompt
        raise NoScreenRecording("Screen Recording permission is off")
    with tempfile.NamedTemporaryFile(suffix=".png") as f:
        cmd = ["screencapture", "-x", "-m", "-t", "png"]
        if region:
            x, y, w, h = (int(round(v)) for v in region)
            cmd += ["-R", f"{x},{y},{w},{h}"]
        subprocess.run(cmd + [f.name], check=True, timeout=5)
        img = Image.open(f.name).convert("RGB")
    # screencapture returns retina pixels; work out points per image pixel
    points_w = region[2] if region else None
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=82)
    scale = (points_w / img.width) if points_w else 0.0
    return base64.b64encode(buf.getvalue()).decode(), scale


async def look(sarvam, question: str, region: tuple[float, float, float, float] | None = None,
               screen_size: tuple[float, float] | None = None) -> str:
    """Ask the vision model about the screen. Returns its answer as text."""
    t = time.perf_counter()
    b64, scale = capture(region)
    if not scale and screen_size:
        img_w = Image.open(io.BytesIO(base64.b64decode(b64))).width
        scale = screen_size[0] / img_w
    ox, oy = (region[0], region[1]) if region else (0, 0)
    prompt = (
        f"{question}\n\nAnswer briefly and precisely. If you mention where something is, give its "
        f"position as image pixel coordinates (x, y) of its centre."
    )
    messages = [{"role": "user", "content": [
        {"type": "text", "text": prompt},
        {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
    ]}]
    answer = ""
    # GLM sometimes spends its budget thinking and returns empty content: give it
    # room, fall back to its reasoning, and retry once.
    for _ in range(2):
        msg = await sarvam.chat(messages, model=VISION_MODEL, reasoning_effort=None, max_tokens=3000)
        answer = (msg.get("content") or "").strip() or (msg.get("reasoning_content") or "").strip()
        if answer:
            break
        log.warning("vision returned nothing: %s", {k: str(v)[:200] for k, v in msg.items()})
    if not answer:
        answer = "(The vision model returned nothing. Tell the user you could not read the screen this time.)"
    note = (f"\n(Image pixels → screen: screen_x = {ox:.0f} + x*{scale:.3f}, "
            f"screen_y = {oy:.0f} + y*{scale:.3f}. Took {time.perf_counter() - t:.1f}s.)")
    return answer + note
