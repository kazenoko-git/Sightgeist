import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize, PhysicalPosition } from "@tauri-apps/api/window";
import { connectCore } from "./core";
import { md } from "./md";
import { record, toBase64, type Recording } from "./voice";

/**
 * One window, two shapes:
 * - pill  = CV mode: replies are drawn on the overlay
 * - chat  = persistent mode: replies are bubbles in an iMessage-style log
 * Both share one conversation in the core.
 */

const win = getCurrentWindow();
const body = document.body;
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const form = $<HTMLFormElement>("#bar");
const input = $<HTMLInputElement>("#prompt");
const log = $<HTMLElement>("#log");

const PILL = { w: 440, h: 64 };
let chatSize = { w: 400, h: 560 }; // remembered when the user resizes the chat

const expanded = () => "expanded" in body.dataset;
const mode = () => (expanded() ? "persistent" : "cv");

/* ---------- window shape ---------- */

/** Resize, keeping the edge we are snapped to fixed (grow up from the bottom, down from the top). */
async function resizeTo(w: number, h: number) {
  const pos = await win.outerPosition();
  const old = await win.outerSize();
  const k = await win.scaleFactor();
  await win.setSize(new LogicalSize(w, h));
  const dx = Math.round((w * k - old.width) / 2);
  const dy = body.dataset.edge === "top" ? 0 : Math.round(h * k) - old.height;
  await win.setPosition(new PhysicalPosition(pos.x - dx, pos.y - dy));
  reportBox();
}

async function expand() {
  body.dataset.expanded = "";
  input.placeholder = "Message Sightgeist";
  await win.setResizable(true);
  await win.setMinSize(new LogicalSize(320, 300));
  await resizeTo(chatSize.w, chatSize.h);
  log.scrollTop = log.scrollHeight;
  input.focus();
}

async function collapse() {
  const s = await win.innerSize(), k = await win.scaleFactor();
  chatSize = { w: Math.round(s.width / k), h: Math.round(s.height / k) };
  delete body.dataset.expanded;
  input.placeholder = "Control computer";
  await win.setMinSize(null);
  await win.setResizable(false);
  await resizeTo(PILL.w, PILL.h);
  input.focus();
}

const toggle = () => (expanded() ? collapse() : expand());

/* ---------- chat log ---------- */

function bubble(role: "user" | "assistant", text: string, via?: string) {
  const el = document.createElement("div");
  el.className = `msg ${role}`;
  if (role === "assistant") el.innerHTML = md(text); else el.textContent = text;
  if (via) { el.dataset.via = via; el.title = via === "cv" ? "From the pill" : ""; }
  log.querySelector(".typing")?.remove();
  log.append(el);
  log.scrollTop = log.scrollHeight;
}

function typing(on: boolean) {
  log.querySelector(".typing")?.remove();
  if (!on) return;
  const el = document.createElement("div");
  el.className = "msg assistant typing";
  el.innerHTML = "<i></i><i></i><i></i>";
  log.append(el);
  log.scrollTop = log.scrollHeight;
}

/* ---------- core ---------- */

let audio: HTMLAudioElement | null = null;
let needKey = false;

const send = connectCore((e) => {
  switch (e.type) {
    case "status":
      if (e.state === "thinking") body.dataset.thinking = ""; else { delete body.dataset.thinking; emitTo("overlay", "cursor-hide"); }
      typing(e.state === "thinking");
      break;
    case "reply":
      bubble("assistant", e.text);
      // (in the pill the core already drew it as a note: see "shown")
      break;
    case "draw": emitTo("overlay", "draw", e.mark); break;
    case "cursor": emitTo("overlay", "cursor", e); break;
    case "ink": emitTo("overlay", "ink", e.visible); break;
    case "update": emitTo("overlay", "update", e.patch); break;
    case "remove": emitTo("overlay", "remove", e.id); break;
    case "clear": emitTo("overlay", "clear"); break;
    case "transcript":
      input.placeholder = expanded() ? "Message Sightgeist" : "Control computer";
      if (e.text.trim()) bubble("user", e.text, mode());
      else say("I didn't catch that. Try again?");
      break;
    case "speak":
      audio?.pause();
      audio = new Audio(`data:audio/${e.format};base64,${e.audio}`);
      audio.play();
      break;
    case "need_key":
      // First launch of a downloaded app: no key yet. The next thing typed is the key,
      // sent straight to the core and never shown as a chat bubble.
      needKey = true;
      input.placeholder = "Paste your Sarvam API key";
      say("Welcome! Paste your Sarvam API key to start (get one free at dashboard.sarvam.ai). It stays on this computer.");
      break;
    case "key_saved":
      needKey = false;
      input.placeholder = expanded() ? "Message Sightgeist" : "Control computer";
      say("Key saved. Ask me anything!");
      break;
    case "error":
      if (expanded()) bubble("assistant", `⚠️ ${e.message}`);
      else emitTo("overlay", "draw", { kind: "note", id: "error", text: `⚠️ ${e.message}` });
      break;
  }
}, (up, sendNow) => {
  if (up) {
    delete body.dataset.offline;
    sendNow({ type: "hello", screen: [screen.width, screen.height] });
    reportBox();
  } else body.dataset.offline = "";
});

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  if (needKey) {  // the key goes to the core only: no bubble, no history
    if (send({ type: "set_key", key: text })) input.value = "";
    return;
  }
  if (send({ type: "prompt", text, mode: mode(), speak: speaking() })) {
    input.value = "";
    bubble("user", text, mode());
  } else if (expanded()) {
    bubble("assistant", "Core isn't running. Restart Sightgeist.");
  } else {
    emitTo("overlay", "draw", { kind: "note", id: "error", text: "Core isn't running. Restart Sightgeist." });
  }
});

/* ---------- controls ---------- */

$("#close").addEventListener("click", () => { emitTo("overlay", "clear"); win.hide(); });
$("#mode").addEventListener("click", toggle);
$("#collapse").addEventListener("click", collapse);
/* ---------- speaker: read every reply aloud, or only when asked ---------- */

const speakerBtn = $<HTMLButtonElement>("#speaker");
const speaking = () => "speak" in body.dataset;
function setSpeaking(on: boolean) {
  if (on) body.dataset.speak = ""; else { delete body.dataset.speak; audio?.pause(); }
  speakerBtn.setAttribute("aria-pressed", String(on));
  speakerBtn.title = on ? "Reading replies aloud (click to mute)" : "Muted: replies are read aloud only when you ask";
  localStorage.setItem("speak", on ? "1" : "");
}
setSpeaking(localStorage.getItem("speak") === "1");
speakerBtn.addEventListener("click", () => setSpeaking(!speaking()));

/* ---------- voice: tap the mic, speak, it stops on silence ---------- */

let rec: Recording | null = null;

function say(text: string) {
  if (expanded()) bubble("assistant", text);
  else emitTo("overlay", "draw", { kind: "note", id: "error", text });
}

async function startListening() {
  audio?.pause(); // talking over Sightgeist interrupts it
  try {
    rec = await record(async (wav) => {
      rec = null;
      delete body.dataset.listening;
      if (!wav.size) return; // tapped but said nothing
      input.placeholder = "Transcribing…";
      if (!send({ type: "audio", audio: await toBase64(wav), filename: "speech.wav", mode: mode(), speak: speaking() }))
        say("Core isn't running. Restart Sightgeist.");
    }, (rms) => body.style.setProperty("--level", String(Math.min(1, rms * 12))));
    body.dataset.listening = "";
  } catch (err) {
    rec = null;
    const e = err as Error;
    const detail = `(${e?.name || "error"}: ${e?.message || err})`;
    if (navigator.userAgent.includes("Mac"))
      // macOS only lists an app under Microphone after it has asked once, so point to the reset, not to Settings.
      say(`I can't use the microphone ${detail}. If you launch me from a terminal, run \`tccutil reset Microphone\` for that terminal, restart me and tap the mic again: macOS will ask you to allow it.`);
    else
      say(`I can't use the microphone ${detail}. Check Settings → Privacy & security → Microphone (\"Let desktop apps access your microphone\") and that a microphone is turned on in Sound settings.`);
    console.error(err);
  }
}

$("#mic").addEventListener("click", () => (rec ? rec.stop() : startListening()));

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && rec) { rec.cancel(); rec = null; delete body.dataset.listening; return; }
  if (e.key === "Escape" && audio && !audio.paused) { audio.pause(); return; }
  if (e.key === "Escape" && !expanded()) emitTo("overlay", "clear");
  if (e.key === "." && e.metaKey) toggle();
});
window.addEventListener("focus", () => input.focus());

/** Tell the overlay where we are, so notes are never placed under the pill or chat. */
async function reportBox() {
  const [p, sz, k] = await Promise.all([win.outerPosition(), win.outerSize(), win.scaleFactor()]);
  const visible = await win.isVisible();
  emitTo("overlay", "pill", visible
    ? { x: p.x / k, y: p.y / k, w: sz.width / k, h: sz.height / k }
    : { x: -1, y: -1, w: 0, h: 0 });
}

// Rust sends "edge" after every snap, so this keeps the box up to date.
listen<"top" | "bottom">("edge", (e) => { body.dataset.edge = e.payload; reportBox(); });
// The user closed a mark with its ✕: let the core forget it.
listen<string>("closed", (e) => send({ type: "closed", id: e.payload }));

input.focus();
