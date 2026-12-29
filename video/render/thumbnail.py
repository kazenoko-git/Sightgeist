"""Typeset both covers from local footage. From video/:
uv run --project ../core --with playwright python render/thumbnail.py
"""
import argparse
import array
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

VIDEO = Path(__file__).resolve().parents[1]
BUILD = VIDEO / "build"
FRAMES = BUILD / "trailer" / "covers"
FRAMES.mkdir(parents=True, exist_ok=True)


def prepare(control=False):
    frames = [("chess", "chess", 11.7), ("keys", "conduct", 12.5),
                            ("notes", "student", 10), ("call", "ring", 5),
                            ("code", "answers", 17), ("report", "answers", 10)]
    if control:
        frames = [("tab", "answers", 6.95), ("drag", "chess", 11.13),
                  ("playing", "conduct", 7.7), ("active", "conduct", 12.5),
                  ("sales", "answers", 10)]
    for name, scene, at in frames:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(at), "-i",
                        BUILD / "clips-nocap" / f"{scene}.mp4", "-frames:v", "1",
                        "-q:v", "2", FRAMES / f"{name}.jpg"], check=True)
    # The graphic in the pill follows Rohan's actual question.
    samples = array.array("f", subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", VIDEO / "out/voices/rohan.wav",
        "-ac", "1", "-ar", "8000", "-f", "f32le", "-"]))
    step = len(samples) // 47
    peaks = [max(map(abs, samples[i*step:(i+1)*step])) for i in range(47)]
    return [(v / max(peaks)) ** .65 for v in peaks]


def local(route):
    path = (VIDEO.parent / route.request.url.split(".local/", 1)[1].split("?")[0]).resolve()
    allowed = (VIDEO / "render", FRAMES, BUILD / "fonts", VIDEO.parent / "app")
    if path.is_file() and any(path.is_relative_to(folder) for folder in allowed):
        route.fulfill(path=path)
    else:
        route.abort()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--play", action="store_true", help="Add the white ghost cursor clicking play")
    mode.add_argument("--minimal", action="store_true", help="Render the flat listening ghost covers")
    mode.add_argument("--control", action="store_true", help="Render computer control covers")
    mode.add_argument("--actions", action="store_true", help="Render the chess, study and reminder covers")
    mode.add_argument("--hello", action="store_true", help="Render the hi, sightgeist. title covers")
    mode.add_argument("--bold", action="store_true", help="Render the cursor covers separately")
    args = parser.parse_args()
    variant = "-hello" if args.hello else "-bold" if args.bold else ""
    if args.minimal or args.play:
        variant = "-minimal"
    peaks = [] if args.hello or args.minimal or args.play else prepare(args.control)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", args=["--force-color-profile=srgb"])
        for portrait in (False, True):
            w, h = (1080, 1920) if portrait else (1920, 1080)
            page = browser.new_page(viewport=dict(width=w, height=h))
            page.route("**/*", local)
            suffix = "-vertical" if portrait else ""
            template, designs = variant, ("",)
            if args.play:
                designs = ("play",)
            if args.actions:
                template, designs = "-actions", ("chess", "study", "reminder")
            if args.control:
                template, designs = "-control", ("click", "desktop", "piano")
            for design in designs:
                page.goto(f"http://cover.local/video/render/thumbnail{template}.html")
                page.evaluate("compose", dict(w=w, h=h, peaks=peaks, design=design))
                label = f"-{design}" if design else variant
                output = BUILD / f"sightgeist-thumbnail{label}{suffix}"
                if args.minimal or args.play:
                    page.screenshot(path=output.with_suffix(".png"))
                else:
                    page.screenshot(path=output.with_suffix(".jpg"), quality=96)
            page.close()
        browser.close()
