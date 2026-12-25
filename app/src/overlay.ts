import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Note } from "./notes";

const canvas = document.querySelector<HTMLElement>("#canvas")!;
let seq = 0;

const notes = () => [...canvas.querySelectorAll<HTMLElement>(".note:not(.out)")];

/**
 * The overlay is click-through. Rust watches the cursor and only lets the
 * overlay catch the mouse while it is over one of these rectangles, so the
 * hover ✕ works without blocking the apps underneath.
 */
function syncHitAreas() {
  const rects = notes().map((n) => {
    const r = n.getBoundingClientRect();
    // a little slack so the ✕ badge on the corner counts too
    return { x: r.left - 12, y: r.top - 12, w: r.width + 24, h: r.height + 24 };
  });
  invoke("set_hit_areas", { rects });
}

function remove(el: HTMLElement) {
  el.classList.add("out");
  syncHitAreas();
  setTimeout(() => el.remove(), 300);
}

/** No position given: stack down the right side. */
function autoPlace(el: HTMLElement) {
  const bottom = notes().filter((c) => c !== el)
    .reduce((y, c) => Math.max(y, c.offsetTop + c.offsetHeight), 120);
  el.style.left = `${innerWidth - el.offsetWidth - 40}px`;
  el.style.top = `${bottom + 16}px`;
}

function draw(note: Note) {
  const id = note.id ?? `n${++seq}`;
  canvas.querySelector(`[data-id="${CSS.escape(id)}"]`)?.remove();

  const el = document.createElement("div");
  el.className = "note";
  el.dataset.id = id;
  const text = document.createElement("span");
  text.textContent = note.text;
  const close = document.createElement("button");
  close.className = "close";
  close.setAttribute("aria-label", "Remove note");
  close.innerHTML = '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg>';
  close.addEventListener("click", () => remove(el));
  el.append(text, close);
  canvas.append(el);

  if (note.x != null && note.y != null) {
    // keep the whole note on screen
    el.style.left = `${Math.max(8, Math.min(note.x, innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(note.y, innerHeight - el.offsetHeight - 8))}px`;
  } else {
    autoPlace(el);
  }
  syncHitAreas();
}

// Notes never expire on their own: only the user (✕) or the assistant removes them.
listen<Note>("note", (e) => draw(e.payload));
listen<string>("remove", (e) => {
  const el = canvas.querySelector<HTMLElement>(`[data-id="${CSS.escape(e.payload)}"]`);
  if (el) remove(el);
});
listen("clear", () => notes().forEach(remove));
