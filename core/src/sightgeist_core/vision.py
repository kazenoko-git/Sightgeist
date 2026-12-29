"""Look at pixels, only when the Accessibility list is not enough
(videos, images, canvases, games, charts).

One screenshot (whole screen or a region) → resized JPEG → GLM-5.3 Flash on
Sarvam Token Factory, the cheapest image model there. Needs the Screen
Recording permission for the app running the core.

Precision: GLM is very good at pixel coordinates in its image (1-4 pt off in
our chess-board test). What used to go wrong was the main model converting
image pixels to screen points itself. So the core does that conversion here,
in exact maths, and rewrites every "(x, y)" in the answer into screen points
before the main model sees it. For small targets, zoom: a region is captured at
full resolution, so a chess square is several times bigger in the image.
"""

from __future__ import annotations

import base64
import io
import logging
import re
import subprocess
import tempfile
import time

import sys

from PIL import Image

if sys.platform == "darwin":
    from Quartz import CGPreflightScreenCaptureAccess, CGRequestScreenCaptureAccess


class SecretOnScreen(RuntimeError):
    """The front window shows a password or key: no screenshot of it leaves the computer."""


# Set by the agent: returns why the screen must not be captured now, or None.
guard = None


class NoScreenRecording(RuntimeError):
    pass


log = logging.getLogger(__name__)
VISION_MODEL = "glm5.3-flash"
MAX_SIDE = 1280  # px; enough detail, few tokens
_POINT = re.compile(r"\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)")


def capture(region: tuple[float, float, float, float] | None, screen_size: tuple[float, float],
            check: bool = True) -> tuple[str, tuple[float, float, float]]:
    """Screenshot (region in points, or the whole main screen) → (base64 JPEG, (origin_x, origin_y, points per pixel)).
    check=False only for a picture that stays on this computer."""
    why = guard() if guard and check else None
    if why:
        raise SecretOnScreen(why)
    if sys.platform == "win32":
        img = _grab_windows(region, screen_size)
    else:
        img = _grab_mac(region)
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    x, y, w, _ = region or (0, 0, screen_size[0], screen_size[1])
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85)
    return base64.b64encode(buf.getvalue()).decode(), (x, y, w / img.width)


def _grab_windows(region, screen_size) -> Image.Image:
    """Main screen in physical pixels (Pillow grabs DPI-aware), cropped to a region given in
    logical points: the same units as the page, the overlay and the mouse in this process."""
    from PIL import ImageGrab
    img = ImageGrab.grab().convert("RGB")
    if region:
        s = img.width / screen_size[0]  # 1.25 at 125% scaling, like the Mac's 2.0 on Retina
        x, y, w, h = region
        img = img.crop((round(x * s), round(y * s), round((x + w) * s), round((y + h) * s)))
    return img


def _grab_mac(region) -> Image.Image:
    if not CGPreflightScreenCaptureAccess():
        CGRequestScreenCaptureAccess()  # adds the app to the list / shows the prompt
        raise NoScreenRecording("Screen Recording permission is off")
    with tempfile.NamedTemporaryFile(suffix=".png") as f:
        cmd = ["screencapture", "-x", "-m", "-t", "png"]
        if region:
            region = tuple(int(round(v)) for v in region)
            cmd += ["-R", "{},{},{},{}".format(*region)]
        subprocess.run(cmd + [f.name], check=True, timeout=5)
        return Image.open(f.name).convert("RGB")


def to_screen(answer: str, frame: tuple[float, float, float]) -> str:
    """Rewrite every '(x, y)' image pixel in the answer as screen points."""
    ox, oy, k = frame
    return _POINT.sub(lambda m: f"({ox + float(m[1]) * k:.0f}, {oy + float(m[2]) * k:.0f})", answer)


async def look(sarvam, question: str, region: tuple[float, float, float, float] | None,
               screen_size: tuple[float, float]) -> str:
    """Ask the vision model about the screen. Positions in the answer are screen points."""
    t = time.perf_counter()
    b64, frame = capture(region, screen_size)
    prompt = (
        f"{question}\n\nAnswer briefly and precisely. Whenever you say where something is, give the "
        "pixel coordinates of its centre in this image as (x, y). For something large, also give its "
        "top-left and bottom-right corners as (x, y) to (x, y)."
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
        return "(The vision model returned nothing. Tell the user you could not read the screen this time.)"
    return (to_screen(answer, frame) +
            f"\n(All (x, y) above are already SCREEN points: pass them straight to click_point or drag. "
            f"For small targets, look_closer again with zoom around the area. Took {time.perf_counter() - t:.1f}s.)")


async def about(sarvam, images: list[str], request: str) -> str:
    """Pictures the user attached to a chat message (data: URLs), read by the vision model with
    their message in mind, so the text model can answer and act on them."""
    content: list[dict] = [{"type": "text", "text":
        f"The user attached {'this picture' if len(images) == 1 else 'these pictures'} to the message: \"{request}\"\n"
        "Describe what's relevant to it precisely: all readable text, numbers, names, errors, code, and what the "
        "picture is (screenshot of which app, photo of what). If the message asks a question about it, answer it. "
        'Name an app only from what the picture shows (its title bar, logo or name), never from a word in its text. A screen with a white ghost logo or the word "Sightgeist" is Sightgeist itself (this assistant), even when it mentions other products such as Sarvam Cowork. '
        "Under 250 words."}]
    content += [{"type": "image_url", "image_url": {"url": u}} for u in images[:4]]
    for _ in range(2):
        msg = await sarvam.chat([{"role": "user", "content": content}], model=VISION_MODEL,
                                reasoning_effort=None, max_tokens=3000)
        answer = (msg.get("content") or "").strip() or (msg.get("reasoning_content") or "").strip()
        if answer:
            return answer
    return "(the vision model couldn't read it)"
