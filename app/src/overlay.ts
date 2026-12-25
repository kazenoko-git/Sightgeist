import { listen } from "@tauri-apps/api/event";
import type { Note } from "./notes";

const canvas = document.querySelector<HTMLElement>("#canvas")!;
const DEFAULT_TTL = 12000;
let seq = 0;

function remove(el: HTMLElement) {
  el.classList.add("out");
  setTimeout(() => el.remove(), 300);
}

/** No position given: stack notes down the right side, clear of the bar. */
function autoPlace(el: HTMLElement) {
  const taken = [...canvas.children].filter((c) => c !== el)
    .reduce((y, c) => Math.max(y, (c as HTMLElement).offsetTop + (c as HTMLElement).offsetHeight), 120);
  el.style.right = "40px";
  el.style.top = `${taken + 16}px`;
}

function draw(note: Note) {
  const el = document.createElement("div");
  el.className = "note";
  el.dataset.id = note.id ?? `n${++seq}`;
  el.textContent = note.text;
  canvas.querySelector(`[data-id="${el.dataset.id}"]`)?.remove();
  canvas.append(el);
  if (note.x != null && note.y != null) {
    // keep the whole note on screen
    el.style.left = `${Math.min(note.x, innerWidth - el.offsetWidth - 8)}px`;
    el.style.top = `${Math.min(note.y, innerHeight - el.offsetHeight - 8)}px`;
  } else {
    autoPlace(el);
  }
  const ttl = note.ttl ?? DEFAULT_TTL;
  if (ttl > 0) setTimeout(() => remove(el), ttl);
}

listen<Note>("note", (e) => draw(e.payload));
listen("clear", () => [...canvas.children].forEach((c) => remove(c as HTMLElement)));
