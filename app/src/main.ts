import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Note } from "./notes";
import { connectCore } from "./core";

type Mode = "cv" | "persistent";

const win = getCurrentWindow();
const body = document.body;
const form = document.querySelector<HTMLFormElement>("#bar")!;
const input = document.querySelector<HTMLInputElement>("#prompt")!;
const modeBtn = document.querySelector<HTMLButtonElement>("#mode")!;
const micBtn = document.querySelector<HTMLButtonElement>("#mic")!;
const closeBtn = document.querySelector<HTMLButtonElement>("#close")!;

/** Replies are not part of the pill: they are drawn on the full-screen overlay. */
const note = (n: Note) => emitTo("overlay", "note", n);
const clearNotes = () => emitTo("overlay", "clear");

function setMode(mode: Mode) {
  body.dataset.mode = mode;
  input.placeholder = mode === "cv" ? "Control computer" : "Ask anything";
}

closeBtn.addEventListener("click", () => { clearNotes(); win.hide(); });
modeBtn.addEventListener("click", () => setMode(body.dataset.mode === "cv" ? "persistent" : "cv"));
micBtn.addEventListener("click", () => {
  if ("listening" in body.dataset) delete body.dataset.listening;
  else body.dataset.listening = "";
});

let audio: HTMLAudioElement | null = null;

const send = connectCore((e) => {
  switch (e.type) {
    case "status":
      if (e.state === "thinking") body.dataset.thinking = ""; else delete body.dataset.thinking;
      break;
    case "note": note(e.note); break;
    case "remove": emitTo("overlay", "remove", e.id); break;
    case "clear": clearNotes(); break;
    case "speak":
      audio?.pause();
      audio = new Audio(`data:audio/${e.format};base64,${e.audio}`);
      audio.play();
      break;
    case "error": note({ id: "error", text: `⚠️ ${e.message}` }); break;
  }
}, (up) => { if (up) delete body.dataset.offline; else body.dataset.offline = ""; });

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  if (send({ type: "prompt", text, mode: body.dataset.mode })) input.value = "";
  else note({ id: "error", text: "Core isn't running. Start it with: uv run sightgeist-core" });
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") clearNotes();
  if (e.key === "." && e.metaKey) modeBtn.click();
});

setMode("cv");
input.focus();
window.addEventListener("focus", () => input.focus());
