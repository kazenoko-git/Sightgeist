# Sightgeist 👁️

**An assistant for your Mac that sees your screen, acts on it, and draws its answers right where you're looking.**

Built for the [Sarvam Year-End Hackathon 2026](https://www.sarvam.ai/year-end-hackathon) (Open Initiative track).

Sightgeist is a small pill at the edge of your screen. Ask it something and it answers with notes, highlights, arrows, LaTeX and diagrams drawn directly over your screen. Ask it to do something and it clicks, types and switches apps for you, with a visible cursor so you can follow along. It remembers what matters about you between sessions, and replies in the language you write in.

## Two modes, one brain

| | **CV mode** (the pill) | **Persistent mode** (the chat) |
|---|---|---|
| Looks like | A small pill: text box + mic | An iMessage-style chat box (click the 👁️) |
| Sees your screen | ✅ Accessibility tree + vision on demand | ❌ |
| Acts on your Mac | ✅ Click, type, keys, scroll, open apps | Open apps and URLs only |
| Answers | Drawn anywhere on screen, placed so they don't cover what matters | Chat bubbles |

Both modes share one conversation and one long-term memory.

## What it can do

- **See:** reads the front app through macOS Accessibility (every button, field and text, with ids and positions). For pixel-only content like videos, images, games and charts, it takes one screenshot and asks a vision model.
- **Act:** clicks, types, presses shortcuts, scrolls, opens apps and URLs. An orange cursor shows every action before it happens.
- **Draw:** notes with colour and highlights, LaTeX, Mermaid diagrams, arrows and highlights pointing at real UI elements, and free-form SVG drawings. Notes stay until you close them (✕ on hover) or ask it to remove them.
- **Look things up:** web search through Exa, answered from the results without touching your screen.
- **Remember:** long-term memory on your Mac (SQLite). Facts are saved in the background after a reply and recalled in parallel with routing, so memory adds no delay.
- **Stay safe:** asks before sending, buying or deleting. It won't quit apps or touch System Settings and password managers unless you ask. It catches repeated actions and actions that changed nothing.

## How Sarvam powers it

| Sarvam product | Role |
|---|---|
| **Sarvam 105B** | The main agent (executor), the **planner**, and memory extraction |
| **Sarvam Prism** | One call per turn routes everything: speak or write? draw? needs to see pixels? needs reasoning? multi-step? It also guards against replies that claim actions never taken |
| **Token Factory** (GLM-5.3 Flash) | Vision, only when the Accessibility tree isn't enough |
| **Saaras v4 / Bulbul v4** | Speech in and out (core ready, mic in progress) |

### big.LITTLE agents

For multi-step tasks, Prism starts a **planner** (Sarvam 105B *with* reasoning) **in parallel** with the **executor** (Sarvam 105B *without* reasoning). The executor starts acting immediately. The plan is slipped in when it's ready, and the planner runs again if the executor gets stuck. You pay for thinking once per task, not once per step, so simple turns stay at about 0.3–0.5 s.

### Elephant + goldfish memory

The executor (goldfish) only sees the current task, the screen and recent turns. Long-term memory (elephant) runs beside it: recalled in parallel at the start of each turn, written in the background after each reply. Relative dates are stored as absolute ones.

## Architecture

```
┌──────────── Tauri app (Rust + TypeScript) ────────────┐
│  bar window: pill ↔ chat   overlay window: notes,     │
│  snaps to 6 spots          diagrams, cursor           │
│                            (click-through, ✕ on hover)│
└───────────────┬───────────────────────────────────────┘
                │ WebSocket (ws://127.0.0.1:8765)
┌───────────────┴──── Python core (FastAPI) ────────────┐
│  Prism routing → executor ⇄ planner (parallel)        │
│  perception (AX tree) · actions (CGEvent) · vision    │
│  memory (SQLite FTS) · search (Exa) · key failover    │
└───────────────────────────────────────────────────────┘
```

- `app/`: the Tauri v2 app. `bar` is the pill and chat. `overlay` is a full-screen transparent window for everything drawn.
- `core/`: the Python agent. The app starts and stops it automatically.

## Running it

Requirements: macOS, [Node](https://nodejs.org), [Rust](https://rustup.rs), [uv](https://docs.astral.sh/uv/).

```bash
git clone https://github.com/kazenoko-git/Sightgeist && cd Sightgeist
cp .env.example .env        # add your keys
(cd core && uv sync)
(cd app && npm install && npm run tauri dev)
```

`.env`:

```
SARVAM_A_KEY=...     # a Sarvam API key (SARVAM_B_KEY, if set, is used first until its credit runs out)
EXA_KEY=...          # optional: enables web search
```

**Permissions:** give the terminal you launch from (Terminal, Warp…) these two:
- **Accessibility** (on macOS 27: Privacy & Security → *System & App Protection Override*), to see and control apps
- **Screen & System Audio Recording**, for vision

Click the Dock icon to bring the pill back after closing it. In the pill, ⌘. toggles the chat and Esc clears notes.

## Privacy

- Memory and settings stay in `~/.sightgeist/` on your Mac.
- Your requests, the Accessibility text of the front app and a few recalled memories go to Sarvam's API. A screenshot is sent only when vision is needed, with Sightgeist's own notes hidden.
- Search queries go to Exa.

## License

Apache 2.0
