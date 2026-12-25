import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Note } from "./notes";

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

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  // Placeholder until the Python core is wired in: echo the prompt as a note.
  note({ text });
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") clearNotes();
  if (e.key === "." && e.metaKey) modeBtn.click();
});

setMode("cv");
input.focus();
