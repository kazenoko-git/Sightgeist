import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize, PhysicalPosition } from "@tauri-apps/api/window";

type Mode = "cv" | "persistent";

const win = getCurrentWindow();
const body = document.body;
const form = document.querySelector<HTMLFormElement>("#bar")!;
const input = document.querySelector<HTMLInputElement>("#prompt")!;
const modeBtn = document.querySelector<HTMLButtonElement>("#mode")!;
const micBtn = document.querySelector<HTMLButtonElement>("#mic")!;
const closeBtn = document.querySelector<HTMLButtonElement>("#close")!;
const reply = document.querySelector<HTMLElement>("#reply")!;
const replyText = document.querySelector<HTMLElement>("#reply-text")!;

const BAR_HEIGHT = 64;
const WIDTH = 440;

function setMode(mode: Mode) {
  body.dataset.mode = mode;
  input.placeholder = mode === "cv"
    ? "Control computer"
    : "Ask anything";
}

/** Grow the window to fit the reply bubble, shrink back when it closes. */
async function fit() {
  const h = reply.hidden ? BAR_HEIGHT : BAR_HEIGHT + reply.offsetHeight + 10;
  const pos = await win.outerPosition();
  const old = await win.outerSize();
  const scale = await win.scaleFactor();
  await win.setSize(new LogicalSize(WIDTH, h));
  // At the bottom edge the reply opens upward, so keep the bar still by moving
  // the window up by however much it grew. At the top edge it opens downward.
  if (body.dataset.edge !== "top") {
    const grow = Math.round(h * scale) - old.height;
    await win.setPosition(new PhysicalPosition(pos.x, pos.y - grow));
  }
}

function showReply(text: string) {
  replyText.textContent = text;
  reply.hidden = false;
  requestAnimationFrame(fit);
}

function hideReply() {
  reply.hidden = true;
  fit();
}

closeBtn.addEventListener("click", () => (reply.hidden ? win.hide() : hideReply()));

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
  // Placeholder until the Python core is wired in.
  showReply(`(${body.dataset.mode === "cv" ? "CV" : "Persistent"} mode) I heard: “${text}”`);
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") hideReply();
  if (e.key === "." && e.metaKey) modeBtn.click();
});

listen<"top" | "bottom">("edge", (e) => { body.dataset.edge = e.payload; });

setMode("cv");
input.focus();
