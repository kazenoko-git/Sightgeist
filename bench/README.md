# Sightgeist Bench

A benchmark for autonomous, instant-speed computer-use agents. Each task runs in a
sandbox app we wrote ourselves (no real accounts, no network), so every run is repeatable
and the grader reads the app's exact internal state instead of guessing from pixels.

## Layout
- `apps/<slug>/index.html`: one self-contained app (inline CSS/JS, no network). Viewport 1512x982.
- `apps/<slug>/app.json`: `{name, aliases}`, used by `open_app` / `open_url`.
- `apps/_kit.js`: shared state saving (see the comment at its top).
- `tasks/<slug>.json`: the tasks for that app (schema below).
- `harness/run.py`: runs agents on tasks in Chrome via Playwright and grades them.
- `results/`: one JSONL per run.

## App contract
- Include `<script src="../_kit.js"></script>` and call `benchKit.register(slug, {state, load, setup})`.
- Use real controls (`button`, `input`, `textarea`, `select`, `[role]`) with visible text or
  `aria-label`, so the agent's element list can name them, like macOS Accessibility does.
- Things that are only drawn (canvas, SVG art, waveforms) need `look_closer` (vision): that is on purpose.
- Mark elements a task may need clicked precisely with `data-bench="name"`: click precision is
  measured as the distance from that element's centre.
- No randomness unless seeded from `setup`. No timers that change state on their own
  unless the task is about them.

## Task schema
```json
{ "id": "mail-03", "app": "mail", "tier": 2,
  "prompt": "Reply to Priya's latest email saying I'll send the slides tonight.",
  "setup": {},                       // passed to the app's setup()
  "steps": 5,                        // the fewest actions a perfect agent needs
  "check": "const m = s.mail; ... return {pass: bool, partial: 0..1, note: '...'};" }
```
`check` is a JS function body. `s` holds every app's saved state by slug (`s.mail`, `s.files`, ...).
Tiers: 1 easy (1-3 actions), 2 medium (4-8), 3 hard (9-20, several screens), 4 very hard
(long, precise, or across apps).

## Other agents: Freefall

`harness/freefall.py` runs [Freefall](https://github.com/walidboulanouar/freefall) on the same tasks. The
harness acts as a Freefall client: it sends the page's screenshot and element table to a real Freefall brain
over Freefall's own protocol, runs the command lines it sends back in the page, and grades the app the same way.

    git clone https://github.com/walidboulanouar/freefall <dir> && cd <dir> && uv venv .venv --python 3.11 && uv pip install --python .venv/bin/python -e .
    cd bench && uv run --project ../core --with playwright --with websockets python harness/freefall.py \
        --freefall <dir> --model glm5.3-flash --tasks mail-01

Freefall's planner needs a model that reads images. `--model fake:demo --dry-run` tests the wiring for free.
Token counts come from Freefall's `model.call` events, which don't report cached tokens, so cost is an upper bound.
