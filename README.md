<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/wordmark-dark.png">
    <img src="brand/wordmark-light.png" alt="Sightgeist" width="420">
  </picture>
</p>

> [!WARNING]
> **Windows users:** don't use Sightgeist with untrusted web pages until the next update.

<p align="center">
  <a href="https://sightgeist.wingit.tech"><b>Website</b></a> ·
  <a href="https://sightgeist.wingit.tech/app"><b>Try it in your browser</b></a> ·
  <a href="https://youtu.be/1hXYo26jT5Y"><b>Watch the film (2:40)</b></a> ·
  <a href="https://github.com/kazenoko-git/Sightgeist/releases/tag/v1.0.1"><b>Download v1.0.1</b></a> ·
  <a href="https://sightgeist.wingit.tech/benchmarks"><b>Benchmarks</b></a>
</p>

![Sightgeist navigating a chess site](assets/open-chess.gif)

**An assistant that uses your computer for you, in your language.** Say what you want and Sightgeist clicks, types and switches apps to get it done, with each action taking about 0.3 s. It answers by drawing straight onto your screen, chats with you on your phone and the web, and can call you. All of it runs on Sarvam AI, in 11 Indian languages.

Built for the [Sarvam Year-End Hackathon 2026](https://www.sarvam.ai/year-end-hackathon) (Open Initiative track) by Wing It.

### Note to reviewers — Post-submission security update

I apologise for committing changes after the submission deadline. During a routine security audit, I discovered a serious vulnerability in Sightgeist's desktop application that could permit unauthorised access to its privileged automation capabilities. There was no confirmed evidence of exploitation yet.

This update is strictly a security patch, not a feature or performance improvement. The original submission remains available in the commit history for evaluation.

I would rather risk a penalty for a post-submission commit than knowingly leave a reviewer's computer vulnerable.

#### Every change made after the deadline

The deadline was 30 December 2026, 12:00 AM IST. The last commit before it is `c6e16c2` (29 Dec, 11:52 PM IST). The v1.0 Mac and Windows downloads were last changed at 11:36 PM IST on 29 Dec, also before it. All times below are IST.

**30 December, 2:12 to 2:23 AM: the web chat and the README.** The desktop app wasn't changed.

- **2:12 AM, `d81b34c` (fix):** in the web chat, Skip now hides the API key card, and a reply no longer shows twice while it's being sent.
- **2:14 AM, `45c58cc` and `afcc3a9` (docs):** the README links the website, web chat, film, download and benchmarks. It also gets four screenshots from the film, and links to code lines that had moved are fixed.
- **2:21 AM, `fc70aa6` (add):** if Sarvam fails (out of credit, down or too slow), the web chat answers with Gemini 3.5 Flash, then Gemma 4 31B, on Google AI Studio. This keeps the web demo working for reviewers who don't have their own Sarvam key. Sarvam is always tried first. This one is a small addition, not a fix.
- **2:22 AM:** the website was deployed with these changes, and the Google AI Studio key was added to the server.
- **2:23 AM:** the Android app in v1.0 was replaced with a rebuild that includes the web chat fix, because the phone app uses the same chat page.

**31 December, from 1:05 AM: security.**

- **1:05 AM, `f850b67` and `155ff4f` (docs):** a warning at the top of this README that a security fix was coming.
- **1:17 AM, `16096d7` (fix):** the desktop app's local connection only accepts the app itself. Released as v1.0.1, with this note.
- **1:19 AM, `dc702f1` (docs):** this note says there was no confirmed evidence of exploitation.
- **1:31 AM, `73bbd6c` (fix):** a second security fix, found in the same audit. Signing in from an app now asks for a code that the app shows.
- **This commit (docs):** this list.

Thank you for your understanding.

### Try it without installing anything

The [web chat](https://sightgeist.wingit.tech/app) works in any browser: sign in with Google and start talking. It runs on a shared Sarvam key, so no API key is needed. (Google may say the app isn't verified yet: press **Advanced → Go to Sightgeist**.) Computer mode needs the desktop app below.

### From the film

| Plays the piano on its own | Fixes a failed deploy, in Tamil |
|---|---|
| ![Sightgeist playing a piece on the Sightgeist piano](assets/film-piano.jpg) | ![Sightgeist reading a terminal error and offering a fix in Tamil](assets/film-tamil-debugging.jpg) |
| **Plays chess with a ten-year-old** | **Explains a derivation step by step** |
| ![Sightgeist playing chess on a chess site](assets/film-chess.jpg) | ![Sightgeist explaining the simple pendulum next to the notes](assets/film-pendulum.jpg) |

## Download

**[v1.0.1 - Sightgeist 1.0.1 for macOS, Windows and Android →](https://github.com/kazenoko-git/Sightgeist/releases/tag/v1.0.1)**

| | File | |
|---|---|---|
| 🪟 **Windows 10/11** | `Sightgeist_1.0.1_x64-setup.exe` | Run it; Sightgeist appears in the Start menu. |
| 🤖 **Android** | `Sightgeist_1.0.0_android.apk` | Open it on your phone and allow installing from your browser. Sign in with the same Google account as on your computer to share chats and memory. |
| 🍎 **macOS (Apple silicon)** | `Sightgeist_1.0.1_aarch64.dmg` | Drag Sightgeist to Applications and open it. It isn't notarised yet, so macOS says it "can't be opened": press **Done**, then go to **System Settings → Privacy & Security**, scroll down and press **Open Anyway** (once). |

On first launch a **Get started** screen walks you through it: paste your Sarvam API key ([free at dashboard.sarvam.ai](https://dashboard.sarvam.ai); stored on your computer in `~/.sightgeist/.env`, and encrypted on your Sightgeist account if you sign in, so your other devices don't ask for it), then on macOS turn on **Accessibility** and **Screen Recording** (each button opens the right Settings page and ticks itself off). No Python or anything else to install: the core ships inside the app. On Windows it works straight away.

Sightgeist is an AI assistant at the edge of your screen. Ask it something and it answers with notes, highlights, arrows, LaTeX and diagrams drawn directly over your screen. Ask it to do something and it clicks, types and switches apps for you, with a visible cursor so you can follow along. It remembers what matters about you between sessions, and replies in the language you write in.

![An example showing Sightgeist explaining the Hartree Fock Equation](assets/hartree-fock-explanation.png)


### Background jobs on Sarvam Managed Agents

Work that doesn't need your screen (research, comparisons, reports, number-crunching, making a PDF or spreadsheet) goes to a **"Sightgeist Background" agent hosted on [Sarvam Managed Agents](https://docs.sarvam.ai/managed-agents/overview)**, with web search and a code sandbox. Sightgeist decides this by itself. If you're signed in, research and write-ups run on Sightgeist's own servers instead (DeepSeek V4.1 Flash with web search, far cheaper on credit), and only jobs that need files or code go to Sarvam; **Settings › Background tasks** can fix it either way. The agent is created and deployed on **your own Sarvam account** the first time, with your key, through the official `sarvam-managed-agents` SDK ([`core/src/sightgeist_core/background.py`](core/src/sightgeist_core/background.py)). You keep using Sightgeist while it works. The answer arrives as a message, files land in `~/Downloads/Sightgeist`, and if you're signed in, your phone gets it too. Example: "Compare the 3 best laptops under ₹80,000 and make me a PDF" returned a 2-page PDF in about a minute.


### Dubbing with Sarvam Content Studio

"Dub this video into Hindi" dubs the file you name, or the one selected in Finder, or your newest video, into any of 12 Indian languages, **keeping the speakers' own voices** ([Sarvam Dubbing API](https://docs.sarvam.ai/creative/api/dubbing/overview), official `sarvamai` SDK, [`core/src/sightgeist_core/dubbing.py`](core/src/sightgeist_core/dubbing.py)). Dubbing costs ₹40 a minute per language, so Sightgeist tells you the price first and only starts after you say yes. It runs in the background. The dubbed video and its subtitles land in `~/Downloads/Sightgeist`.


### Calls: Bulbul or Sarvam Voice Agents

The 📞 button starts a hands-free call in the chat. **Bulbul** (default): Saaras hears you, Sightgeist answers in a few spoken sentences with all its memory and tools, and Bulbul speaks the answer. In a test, a spoken question was heard in 0.3 s and the spoken answer was ready in 1.7 s. **Sarvam Voice Agents** (optional, ₹3.50/min): Sarvam's real-time voice agent through the official browser SDK `@sarvam/voice-agents-sdk` ([`app/src/voiceagents.ts`](app/src/voiceagents.ts)). Sightgeist gives it what it knows about you at the start of the call, and the transcript joins the conversation afterwards. To use it, make an agent once in Sarvam's Samvaad dashboard and paste its ids in Settings.

## Two modes, single memory

![Switching between Computer mode and persistent mode, and clearing notes](assets/two-modes.gif)

### Computer mode
A small pill at the edge of your screen, with a text box and a mic. This is Sightgeist with instant computer use. It reads whatever app you're using and can click, type, scroll and switch apps for you, with an orange cursor showing each step. Answers aren't stuck inside the pill: they're drawn straight onto your screen as notes, highlights, arrows, diagrams or LaTeX, placed where they won't cover what you're working on. They stay until you close them or ask it to. 

### Persistent mode
Click the 👁️ and the pill opens into a chat window, like iMessage. This is for talking things through: questions, explanations, planning, follow-ups. It can't see your screen here, but it can still search the web, open apps and links, and remember things for you. Replies arrive as chat bubbles you can scroll back through.

Switch between them whenever you like. Both modes share the same conversation and the same long-term memory, so you can ask something in the pill and pick it up in the chat, or the other way round.

## What it can do

- **See:** reads the front app through macOS Accessibility or Windows UI Automation (every button, field and text, with ids and positions). For pixel-only content like videos, images, games and charts, it takes one screenshot and asks a vision model.
- **Act:** clicks, types, presses shortcuts, scrolls, opens apps and URLs. An orange cursor shows every action before it happens.
- **Draw:** notes with colour and highlights, LaTeX, Mermaid diagrams, arrows and highlights pointing at real UI elements, and free-form SVG drawings. Notes stay until you close them (✕ on hover) or ask it to remove them.
- **Play:** chess with Stockfish choosing the moves (it reads the board, or the move list, and plays by dragging pieces), and pieces on the Sightgeist piano from a MIDI file.
- **Look things up:** web search through Exa, answered from the results without touching your screen.
- **Remember:** long-term memory on your computer (SQLite), shared with your phone and the web chat when you sign in. Facts are saved in the background after a reply and recalled in parallel with routing, so memory adds no delay.
- **Connect your apps:** Gmail, Google Calendar and Drive, Outlook, Apple Calendar, GitHub, Dropbox, Notion, Slack and LinkedIn, from the Connections page. Tokens stay on your computer.
  > **Google shows "Google hasn't verified this app".** Verification for Gmail and Drive access takes weeks, so click **Advanced → Go to Sightgeist** to continue. Sightgeist only reads; see the [privacy policy](https://sightgeist.wingit.tech/privacy).
- **Dictate anywhere:** hold **⌥ Space** (Alt+Space on Windows) in any text field, speak, let go. Sarvam Dictate removes fillers and self-corrections and types the clean text; Hinglish comes out in English letters.
- **Stay safe:** asks before sending, buying or deleting. It won't quit apps or touch System Settings and password managers unless you ask. It catches repeated actions and actions that changed nothing. Keys, tokens and passwords are hidden from everything sent to a model, a window showing one is never screenshotted, and Sightgeist never types or remembers one ([`safety.py`](core/src/sightgeist_core/safety.py)).

## Indian languages

These work out of the box, with no setting to change. Sightgeist detects the language from what you type or say, and answers in it.

| Language | Typed | Spoken (mic → reply out loud) |
|---|---|---|
| Hindi · हिन्दी | ✅ | ✅ |
| Bengali · বাংলা | ✅ | ✅ |
| Tamil · தமிழ் | ✅ | ✅ |
| Telugu · తెలుగు | ✅ | ✅ |
| Kannada · ಕನ್ನಡ | ✅ | ✅ |
| Malayalam · മലയാളം | ✅ | ✅ |
| Marathi · मराठी | ✅ | ✅ |
| Gujarati · ગુજરાતી | ✅ | ✅ |
| Punjabi · ਪੰਜਾਬੀ | ✅ | ✅ |
| Odia · ଓଡ଼ିଆ | ✅ | ✅ |
| English (Indian) | ✅ | ✅ |

Speech is checked with a round trip: Bulbul speaks a sentence in each language and Saaras transcribes it back word for word, detecting the right language every time.

## How Sarvam powers it

| Sarvam product | Role | Where in the code |
|---|---|---|
| **Sarvam 105B** | The agent in Persistent mode, and memory extraction | [`sarvam.py` chat()](core/src/sightgeist_core/sarvam.py#L104), used by [`agent.py`](core/src/sightgeist_core/agent.py) |
| **Sarvam Prism** | One call per turn routes everything: speak or write? draw? needs to see pixels? needs reasoning? multi-step? It also guards against replies that claim actions never taken | [`sarvam.py` decide() (/v2/systemone)](core/src/sightgeist_core/sarvam.py#L143), `plan()` in [`agent.py`](core/src/sightgeist_core/agent.py) |
| **Token Factory** (DeepSeek V4.1 Flash) | Computer mode's step-by-step actions (picks each click, keystroke and batch of steps, thinking only when a step gets stuck) and its **planner** | [`sarvam.py` ACT_MODEL](core/src/sightgeist_core/sarvam.py#L32), used by [`agent.py`](core/src/sightgeist_core/agent.py) |
| **Token Factory** (GLM-5.3 Flash) | Vision, only when the Accessibility tree isn't enough | [`vision.py`](core/src/sightgeist_core/vision.py#L47) |
| **Saaras v4** | Speech to text, with language detection: tap the mic and speak in any of 11 languages | [`sarvam.py` stt()](core/src/sightgeist_core/sarvam.py#L153), mic in [`voice.ts`](app/src/voice.ts) |
| **Bulbul v4 Flash** | Text to speech: spoken replies in the language you used | [`sarvam.py` tts()](core/src/sightgeist_core/sarvam.py#L263) |

### big.LITTLE agents

For multi-step tasks, Prism starts a **planner** (DeepSeek V4.1 Flash) **in parallel** with the **executor** (DeepSeek V4.1 Flash, thinking only on the first step, after a failure and when the plan arrives). The executor starts acting immediately. The plan is slipped in when it's ready, and the planner runs again if the executor gets stuck. You pay for thinking once per task, not once per step, so simple turns stay at about 0.3–0.5 s.

### Elephant + goldfish memory

The executor (goldfish) only sees the current task, the screen and recent turns. Long-term memory (elephant) keeps everything, but only lends what matters: at the start of each turn the closest facts are recalled from a local SQLite index, then **Prism judges each one** ("does this fact help answer this message?") in the same call it already makes. A prompt that's barely related to anything remembered runs with **no memory at all**, so stale or unrelated facts never steer an answer. New facts are written in the background after each reply, only things still true next week, with relative dates stored as absolute ones.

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

- `app/`: the Tauri v2 desktop app for macOS and Windows. `bar` is the pill and chat. `overlay` is a full-screen transparent window for everything drawn.
- `core/`: the Python agent. The app starts and stops it automatically.
- `phone/`: the Android app (Tauri mobile), with notifications and calls.
- `site/`: the Cloudflare Worker behind [sightgeist.wingit.tech](https://sightgeist.wingit.tech): the website, the [web chat](https://sightgeist.wingit.tech/app), sign-in and sync between devices.

## Running it

Requirements: macOS or Windows 10/11, [Node](https://nodejs.org), [Rust](https://rustup.rs), [uv](https://docs.astral.sh/uv/).

```bash
git clone https://github.com/kazenoko-git/Sightgeist && cd Sightgeist
cp .env.example .env        # add your keys
(cd core && uv sync)
(cd app && npm install && npm run tauri dev)
```

`.env`:

```
SARVAM_A_KEY=...     
EXA_KEY=...          # optional: enables web search
```

**Permissions:** give the terminal you launch from (Terminal, Warp…) these two:
- **Accessibility** (on macOS 27: Privacy & Security → *System & App Protection Override*), to see and control apps
- **Screen & System Audio Recording**, for vision

Click the Dock icon to bring the pill back after closing it. In the pill, ⌘. toggles the chat and Esc clears notes.

### Building Windows setup.exe when GitHub times out

For the locked Tauri CLI 2.13.1, download [nsis-3.13.zip](https://github.com/tauri-apps/binary-releases/releases/download/nsis-3.13/nsis-3.13.zip) and [nsis_tauri_utils.zip](https://github.com/tauri-apps/nsis-tauri-utils/releases/download/nsis_tauri_utils-v0.6.1/nsis_tauri_utils.zip) on a working connection. Copy both ZIPs to the Windows build user's Downloads folder. From the repo root in PowerShell, run this once per build account.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\prepare-nsis.ps1 -ArchiveDir "$HOME\Downloads"
```

The script verifies both archives and populates the versioned compiler and plugin folders under `%LOCALAPPDATA%\tauri`. Tauri checks all three plugin DLLs even for x64 builds.

Close any running copy from `target\release` to release the file lock. With app dependencies installed and the frozen core in `app/src-tauri/binaries` as in the [release workflow](.github/workflows/release.yml), run `npm --prefix app run build:setup`. The installer lands in `app/src-tauri/target/release/bundle/nsis/`. This skips MSI and its separate WiX download. Other build dependencies may still need network access.

## Privacy

- Memory and settings stay in `~/.sightgeist/` on your computer. If you sign in, your chats and memory sync to your Sightgeist account so your phone and the web chat share them ([privacy policy](https://sightgeist.wingit.tech/privacy)).
- Your requests, the Accessibility text of the front app and a few recalled memories go to Sarvam's API. A screenshot is sent only when vision is needed, with Sightgeist's own notes hidden.
- Search queries go to Exa.

## License

Apache 2.0
