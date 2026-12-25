# Sightgeist — Architecture (v0 plan)

> Rapid computer use + a persistent, proactive assistant with shared memory.
> Indian-language first, built on Sarvam AI. Target: macOS.

## 1. The core problem: "video" is too slow

Streaming video (or even screenshots every second) into an LLM is slow and
expensive. Skydive feels fast because the model is **not** looking at pixels
every step.

**Key idea: turn the screen into text locally, and send only text to Sarvam.**

```
Screen ──► Local Perception (fast, on-device) ──► "Screen State" text ──► Sarvam LLM
                                                    (only when it changes)
```

The LLM never guesses raw pixels. It picks an **element ID** from a list, and
we already know that element's coordinates.

## 2. Perception pipeline (local, cheapest/fastest first)

| Layer | What it gives | Speed | Tool |
|---|---|---|---|
| 1. Accessibility tree | Exact buttons, fields, labels, **exact frames (x,y,w,h)** | ~10–50 ms | macOS AX API (`pyobjc` / `ApplicationServices`) |
| 2. OCR | All visible text + boxes, for apps with poor AX (Electron, canvas, web) | ~100–300 ms | Apple Vision framework (`ocrmac`), runs on-device |
| 3. UI grounding model | Icons/buttons with no text and no AX node | ~0.5–2 s | **OmniParser v2** (Microsoft, open). Fallbacks: UGround, OS-Atlas, ShowUI |
| 4. Vision LLM (rare) | "What is this chart / image?" | slow | Sarvam vision model, if available; else skip |

**Change detection:** capture frames with ScreenCaptureKit / `mss` at a low rate
(2–5 fps), compute a cheap perceptual hash per region, and only re-run
perception on regions that changed. That turns "video" into a stream of
**events**: `app switched`, `dialog opened`, `text changed in field X`.

**Set-of-Marks:** every detected element gets a short ID:

```
[app: Chrome — "Gmail - Inbox"]
#12 button "Compose"        (40,180,90,36)
#13 textfield "Search mail" (300,60,600,40)
#27 link "Sarvam hackathon update" ...
```

The LLM replies `click #12`, and we turn #12 into its coordinates. That's how
we get "approximate pixel destinations" without the model ever seeing pixels.

## 3. The two modes (one brain, shared memory)

```
                 ┌──────────────── Shared Core ────────────────┐
                 │  Agent loop (Sarvam LLM, tool calling)       │
                 │  Memory store (SQLite + local embeddings)    │
                 │  Voice I/O (Sarvam STT/TTS)                  │
                 │  Key manager (B key first, then A key)       │
                 └──────────────────────────────────────────────┘
                        ▲                          ▲
        ┌───────────────┴───────┐      ┌───────────┴────────────┐
        │  Mode 1: CV mode      │      │  Mode 2: Persistent    │
        │  (Skydive + Dots)     │      │  (assistant, no CV)    │
        │  - screen perception  │      │  - no screen access    │
        │  - click/type actions │      │  - general tools:      │
        │  - overlay drawing    │      │    files, apps, web,   │
        │  - small floating bar │      │    reminders, shell*   │
        └───────────────────────┘      └────────────────────────┘
```

- **CV mode UI:** a small always-on-top bar with a text box + mic. Replies by
  voice by default if the user spoke, in the language they spoke. Otherwise it
  draws on screen: text bubbles, arrows/highlights on elements (`#12`), simple
  diagrams, on a transparent click-through overlay.
- **Persistent mode:** a normal chat window, with the same memory. It can do
  tasks through APIs and OS automation (AppleScript/Shortcuts), not by looking.
- Screen access is **opt-in, only in CV mode**, with a clear on-screen
  indicator. That's our privacy answer.

## 4. Sarvam usage (verify exact model names in the Indus dashboard)

| Need | Sarvam product (expected) |
|---|---|
| Reasoning, tool calls, planning | Sarvam 105B (main brain) |
| Speech → text, language detection | Sarvam STT (Saarika / Saaras) |
| Text → speech in the user's language | Sarvam TTS (Bulbul) |
| Documents / images, if needed | Sarvam Prism / vision (TBD) |
| Translation (overlay text) | Sarvam translate (Mayura), if needed |

Agent loop per user turn:

1. STT → text + detected language
2. Pull relevant memories (embedding search)
3. Build the prompt: memories + current Screen State (CV mode) + request
4. Sarvam 105B → tool calls (`click #12`, `type #13 "..."`, `draw`, `speak`, `remember`)
5. Execute → re-perceive (only the changed regions) → loop until done
6. Reply via TTS in the detected language, and/or the overlay

## 5. Key manager

- Order: `SARVAM_B_KEY` (₹87, used first) → `SARVAM_A_KEY` (₹1000).
- If a request fails with an out-of-credit / quota error (HTTP 402/403/429 with
  a credit message), mark B as exhausted, retry the same request with A, and
  save that state to disk so it isn't retried every launch.
- Keys come from `.env` only and are never committed.

## 6. Memory

- SQLite: `episodes` (what happened), `facts` (user preferences, people,
  recurring tasks), `observations` (CV-mode events, summarised, never raw
  screenshots).
- Local embedding model (e.g. `multilingual-e5-small`) for Indic-friendly
  search. No embedding API cost.
- "Proactive": a background job looks for repeated patterns in observations
  and offers help ("You've renamed these files 3 times, want me to do it?").
  It only offers, and never acts on its own.

## 7. Proposed tech stack

| Part | Choice | Why |
|---|---|---|
| Overlay + windows | **Tauri** or **Electron** (transparent, always-on-top) | Fast to build good-looking UI |
| Core / agent | **Python** sidecar (FastAPI + WebSocket) | Best ecosystem for OmniParser, OCR, pyobjc |
| Perception | pyobjc (AX), ocrmac (Vision OCR), mss/ScreenCaptureKit, OmniParser v2 | Local, fast |
| Actions | pyobjc Quartz events (click/type), AppleScript | Native macOS |
| Memory | SQLite + sentence-transformers | Local, free |

## 8. Build order

1. Overlay bar UI (main screen) + Python core talking over WebSocket
2. Sarvam client + key manager + STT → LLM → TTS round trip
3. Perception layer 1 (AX tree) + Set-of-Marks + click/type → **first demo loop**
4. Overlay drawing (highlights, bubbles)
5. OCR layer, then OmniParser for elements AX misses
6. Memory + Persistent mode
7. Proactive suggestions, polish, README, demo video
