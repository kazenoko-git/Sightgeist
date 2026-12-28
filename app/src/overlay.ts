import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import mermaid from "mermaid";
import { esc, md } from "./md";
import { sanitizeSvg } from "./svgsafe";
import type { ArrowMark, Mark, MarkPatch, Style } from "./marks";

// useMaxWidth:false = draw at natural size instead of shrinking to the card,
// which made wide diagrams unreadably small. We cap the size ourselves below.
const natural = { useMaxWidth: false };
mermaid.initialize({
  startOnLoad: false, theme: "neutral", securityLevel: "strict",
  fontFamily: "-apple-system, sans-serif",
  themeVariables: { fontSize: "18px" },
  flowchart: natural, sequence: natural, mindmap: natural, timeline: natural,
  class: natural, state: natural, er: natural, gantt: natural, pie: natural,
} as any);

const canvas = document.querySelector<HTMLElement>("#canvas")!;
const svg = document.querySelector<SVGSVGElement>("#ink")!;
const marks = new Map<string, Mark>();
/** Where the pill (or chat) is, in overlay coordinates: notes must not go under it. */
let pill: { x: number; y: number; w: number; h: number } | null = null;

/* ---------- helpers ---------- */

function applyStyle(el: HTMLElement, s: Style = {}) {
  el.style.color = s.color ?? "";
  el.style.background = s.background ?? "";
  el.style.fontSize = s.size ? `${s.size}px` : "";
  el.style.fontWeight = s.bold ? "700" : "";
  el.style.fontStyle = s.italic ? "italic" : "";
}

const placeOnScreen = (el: HTMLElement, x: number, y: number) => {
  el.style.left = `${Math.max(8, Math.min(x, innerWidth - el.offsetWidth - 8))}px`;
  el.style.top = `${Math.max(8, Math.min(y, innerHeight - el.offsetHeight - 8))}px`;
};

const GAP = 14;
type Box = { x: number; y: number; w: number; h: number };
const boxOf = (el: HTMLElement): Box => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight });
const hits = (a: Box, b: Box) =>
  a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;

/**
 * Put `el` at (x, y), or the nearest free spot to it: cards never cover each
 * other. Tries sliding down first, then neighbouring columns left and right.
 */
function placeFree(el: HTMLElement, x: number, y: number) {
  const others = [...canvas.querySelectorAll<HTMLElement>(".card:not(.out), .label:not(.out), .drawing:not(.out)")]
    .filter((c) => c !== el).map(boxOf);
  if (pill) others.push(pill);
  const w = el.offsetWidth, h = el.offsetHeight;
  const clampX = (v: number) => Math.max(8, Math.min(v, innerWidth - w - 8));
  const clampY = (v: number) => Math.max(8, Math.min(v, innerHeight - h - 8));
  const free = (b: Box) => !others.some((o) => hits(b, o));

  const step = Math.max(40, w * 0.5);
  const columns = [0];
  for (let i = 1; i < 12; i++) columns.push(-i * step, i * step);
  for (const dx of columns) {
    const cx = clampX(x + dx);
    // slide down from the wanted y, and if that runs off screen, from the top
    for (const startY of [clampY(y), 8]) {
      for (let cy = startY; cy + h <= innerHeight - 8; cy += 12) {
        const b = { x: cx, y: cy, w, h };
        if (free(b)) { el.style.left = `${cx}px`; el.style.top = `${cy}px`; return; }
      }
    }
  }
  placeOnScreen(el, x, y); // screen is full: overlap rather than vanish
}

/** No position given: start at the top right. */
const autoPlace = (el: HTMLElement) => placeFree(el, innerWidth - el.offsetWidth - 40, 120);

/* ---------- hit areas: only cards/text catch the mouse (for the ✕) ---------- */

/** The overlay window only exists on screen while it shows something (a note or the cursor):
 *  a full-screen window, even an empty one, is what ⌘⇧5's window picker lands on. */
let busyNow = false;
function checkBusy() {
  const on = marks.size > 0 || !cursor.hidden;
  if (on !== busyNow) { busyNow = on; invoke("set_overlay_busy", { on }); }
}
function hideCursor() { cursor.hidden = true; checkBusy(); }

function syncHitAreas() {
  const rects = [...canvas.querySelectorAll<HTMLElement>(".hit:not(.out)")].map((n) => {
    const r = n.getBoundingClientRect();
    return { x: r.left - 12, y: r.top - 12, w: r.width + 24, h: r.height + 24 };
  });
  invoke("set_hit_areas", { rects });
}

/* ---------- drawing ---------- */

function closeButton(id: string) {
  const b = document.createElement("button");
  b.className = "close";
  b.setAttribute("aria-label", "Close");
  b.title = "Close";
  b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg>';
  b.addEventListener("click", () => { remove(id); emitTo("bar", "closed", id); });
  return b;
}

function nodeFor(id: string) {
  return canvas.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)
    ?? svg.querySelector<SVGElement>(`[data-id="${CSS.escape(id)}"]`) as unknown as HTMLElement | null;
}

async function render(m: Mark) {
  nodeFor(m.id)?.remove();

  if (m.kind === "arrow") return drawArrow(m);

  const el = document.createElement("div");
  el.dataset.id = m.id;

  if (m.kind === "highlight") {
    el.className = `highlight ${m.shape ?? "circle"}`;
    Object.assign(el.style, { left: `${m.x}px`, top: `${m.y}px`, width: `${m.w}px`, height: `${m.h}px` });
    if (m.style?.color) el.style.borderColor = m.style.color;
    canvas.append(el);
    return;
  }

  if (m.kind === "text") {
    el.className = "label hit";
    el.innerHTML = md(m.text);
  } else if (m.kind === "note") {
    el.className = "card note hit";
    if (m.text.length > 180) el.classList.add("long"); // smaller type for long notes
    el.innerHTML = md(m.text);
    if (m.choices?.length) {
      const row = document.createElement("div");
      row.className = "choices";
      for (const c of m.choices.slice(0, 4)) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = c;
        b.addEventListener("click", () => { remove(m.id); emitTo("bar", "try", c); });
        row.append(b);
      }
      el.append(row);
    }
  } else if (m.kind === "drawing") {
    el.className = m.card === false ? "drawing bare hit" : "card drawing hit";
    const art = sanitizeSvg(m.svg);
    if (art) {
      // explicit size wins; otherwise natural size, capped to the screen like diagrams
      if (m.w) art.setAttribute("width", String(m.w));
      if (m.h) art.setAttribute("height", String(m.h));
      if (!art.getAttribute("width") && !art.viewBox?.baseVal?.width) art.setAttribute("width", "400");
      el.append(art);
    } else {
      el.innerHTML = `<pre>could not draw: invalid SVG</pre>`;
    }
  } else {
    el.className = "card diagram hit";
    try {
      const { svg: out } = await mermaid.render(`d-${m.id.replace(/\W/g, "")}-${Date.now()}`, m.code);
      el.innerHTML = out;
      fitDiagram(el);
    } catch {
      el.innerHTML = `<pre>${esc(m.code)}</pre>`;
    }
  }
  applyStyle(el, m.style);
  // Content scrolls inside its own box, so the card itself never clips:
  // the ✕ badge hangs off the corner and was being cut in half.
  const content = document.createElement("div");
  content.className = "content";
  content.append(...el.childNodes);
  el.append(content, closeButton(m.id));
  canvas.append(el);

  // Drawings: crop to what was actually drawn (needs the element on screen to
  // measure). If the model drew on a screen-sized canvas, its coordinates ARE
  // screen positions, so put the cropped drawing exactly there.
  let at: { x: number; y: number } | null = null;
  if (m.kind === "drawing") {
    at = cropDrawing(el);
    fitDiagram(el);
  }

  const anchor = m.kind === "note" && m.near ? nodeFor(m.near) : null;
  if (at) {
    // put the svg's top-left (not the card's) at the drawn position
    const svgBox = el.querySelector("svg")!.getBoundingClientRect(), elBox = el.getBoundingClientRect();
    placeOnScreen(el, at.x - (svgBox.left - elBox.left), at.y - (svgBox.top - elBox.top));
  } else if (anchor) {
    // follow-on card of a split note: right next to the previous one
    const a = boxOf(anchor);
    placeFree(el, a.x, a.y + a.h + GAP);
  } else if ("x" in m && m.x != null && m.y != null) placeFree(el, m.x, m.y);
  else autoPlace(el);
  syncHitAreas();
  redrawArrows();
}

/**
 * Pull apart shapes the model accidentally drew on top of each other.
 *
 * Shapes fully inside another (eyes in a face) are treated as one piece, so
 * deliberate compositions survive. Only pieces that PARTLY overlap are taken
 * as a mistake; then all pieces are re-laid side by side, left to right, with
 * a gap. Labels (<text>) travel with the nearest piece.
 */
function separateShapes(art: SVGSVGElement) {
  // Only plain closed shapes. Lines, paths and groups mean a real picture
  // (a pendulum's string touches its bob on purpose), so leave those alone.
  const SHAPES = new Set(["rect", "circle", "ellipse", "polygon"]);
  const kids = [...art.children].filter((c): c is SVGGraphicsElement => c instanceof SVGGraphicsElement);
  const texts = kids.filter((c) => c.tagName.toLowerCase() === "text");
  const shapes = kids.filter((c) => !texts.includes(c));
  if (shapes.some((c) => !SHAPES.has(c.tagName.toLowerCase()))) return;
  if (shapes.length < 2 || shapes.length > 8) return;

  type Piece = { els: SVGGraphicsElement[]; box: DOMRect };
  const inside = (a: DOMRect, b: DOMRect) =>
    a.x >= b.x - 1 && a.y >= b.y - 1 && a.right <= b.right + 1 && a.bottom <= b.bottom + 1;
  const overlap = (a: DOMRect, b: DOMRect) =>
    a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom;

  // biggest first, so small shapes can join the piece that contains them
  const sorted = shapes.map((el) => ({ el, box: el.getBBox() }))
    .sort((p, q) => q.box.width * q.box.height - p.box.width * p.box.height);
  const pieces: Piece[] = [];
  for (const { el, box } of sorted) {
    const host = pieces.find((p) => inside(box, p.box));
    if (host) host.els.push(el); else pieces.push({ els: [el], box });
  }
  const mistake = pieces.some((p, i) => pieces.some((q, j) => i < j && overlap(p.box, q.box)));
  if (!mistake) return;

  for (const t of texts) {
    const b = t.getBBox(), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const near = pieces.reduce((best, p) => {
      const d = Math.hypot(cx - (p.box.x + p.box.width / 2), cy - (p.box.y + p.box.height / 2));
      return d < best.d ? { p, d } : best;
    }, { p: pieces[0], d: Infinity });
    near.p.els.push(t);
  }

  const gap = Math.max(24, Math.max(...pieces.map((p) => p.box.width)) * 0.25);
  const midY = pieces.reduce((s, p) => s + p.box.y + p.box.height / 2, 0) / pieces.length;
  let x = Math.min(...pieces.map((p) => p.box.x));
  for (const p of pieces.sort((a, b) => a.box.x - b.box.x)) {
    const dx = x - p.box.x, dy = midY - (p.box.y + p.box.height / 2);
    for (const el of p.els) {
      el.setAttribute("transform", `translate(${dx} ${dy}) ${el.getAttribute("transform") ?? ""}`.trim());
    }
    x += p.box.width + gap;
  }
}

/**
 * Shrink a drawing's viewBox to the bounds of its shapes (+ padding), so a
 * small sketch on a big canvas doesn't become a huge empty card.
 * Returns the screen position of the shapes when the canvas was screen-sized.
 */
function cropDrawing(el: HTMLElement): { x: number; y: number } | null {
  const art = el.querySelector("svg");
  if (!(art instanceof SVGSVGElement)) return null;
  try { separateShapes(art); } catch { /* leave the drawing as drawn */ }
  let box: DOMRect;
  try { box = art.getBBox(); } catch { return null; }
  if (!box.width || !box.height) return null;
  // Copy the numbers: baseVal is live, and we overwrite the viewBox below.
  const live = art.viewBox?.baseVal;
  const vb = live && live.width ? { x: live.x, y: live.y, width: live.width, height: live.height } : null;
  const screenCanvas = !!vb && vb.width >= innerWidth * 0.8 && vb.height >= innerHeight * 0.8;
  const pad = 12;
  art.setAttribute("viewBox", `${box.x - pad} ${box.y - pad} ${box.width + pad * 2} ${box.height + pad * 2}`);
  art.removeAttribute("width");
  art.removeAttribute("height");
  art.style.width = `${box.width + pad * 2}px`;
  art.style.height = `${box.height + pad * 2}px`;
  if (!screenCanvas || !vb) return null;
  // map canvas units to screen pixels (viewBox may not be exactly the screen)
  const sx = innerWidth / vb.width, sy = innerHeight / vb.height;
  return { x: (box.x - pad - vb.x) * sx, y: (box.y - pad - vb.y) * sy };
}

/** Scale a too-big diagram down to fit 75% of the screen, never up. */
function fitDiagram(el: HTMLElement) {
  const svgEl = el.querySelector("svg");
  if (!(svgEl instanceof SVGSVGElement)) return;
  const vb = svgEl.viewBox?.baseVal;
  const w = vb?.width || svgEl.getBoundingClientRect().width;
  const h = vb?.height || svgEl.getBoundingClientRect().height;
  const k = Math.min(1, (innerWidth * 0.75) / w, (innerHeight * 0.75) / h);
  svgEl.style.width = `${w * k}px`;
  svgEl.style.height = `${h * k}px`;
  svgEl.style.maxWidth = "none";
}

/** Arrow start: explicit point, or the edge of mark `from` nearest the target. */
function arrowStart(a: ArrowMark): [number, number] {
  const src = a.from ? nodeFor(a.from) : null;
  if (src) {
    const r = src.getBoundingClientRect();
    const cx = Math.max(r.left, Math.min(a.x2, r.right));
    const cy = Math.max(r.top, Math.min(a.y2, r.bottom));
    return [cx, cy];
  }
  return [a.x1 ?? a.x2 - 80, a.y1 ?? a.y2 - 80];
}

function drawArrow(a: ArrowMark) {
  const [x1, y1] = arrowStart(a);
  const color = a.style?.color ?? "#ff8a3d";
  const ns = "http://www.w3.org/2000/svg";
  const g = document.createElementNS(ns, "g");
  g.dataset.id = a.id;
  // gentle curve so arrows don't look like ruler lines
  const mx = (x1 + a.x2) / 2 + (a.y2 - y1) * 0.15, my = (y1 + a.y2) / 2 - (a.x2 - x1) * 0.15;
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", `M${x1},${y1} Q${mx},${my} ${a.x2},${a.y2}`);
  path.setAttribute("stroke", color);
  path.setAttribute("class", "arrow");
  const ang = Math.atan2(a.y2 - my, a.x2 - mx), L = 14;
  const head = document.createElementNS(ns, "path");
  head.setAttribute("d", `M${a.x2 - L * Math.cos(ang - 0.45)},${a.y2 - L * Math.sin(ang - 0.45)} L${a.x2},${a.y2} L${a.x2 - L * Math.cos(ang + 0.45)},${a.y2 - L * Math.sin(ang + 0.45)}`);
  head.setAttribute("stroke", color);
  head.setAttribute("class", "arrow");
  g.append(path, head);
  svg.append(g);
}

function redrawArrows() {
  for (const m of marks.values()) if (m.kind === "arrow" && m.from) drawArrow(m);
}

/* ---------- operations ---------- */

function draw(m: Mark) {
  marks.set(m.id, m);
  // A mark that fails to render must not vanish silently: say so on screen.
  render(m).catch((err) => {
    console.error("render failed", m, err);
    render({ kind: "note", id: m.id, text: `⚠️ Couldn't draw this ${m.kind}: ${String(err).slice(0, 120)}` });
  });
}

function update(p: MarkPatch) {
  const old = marks.get(p.id);
  if (!old) return;
  const next = { ...old, ...p, style: { ...old.style, ...p.style } } as Mark;
  draw(next);
}

function remove(id: string) {
  marks.delete(id);
  // arrows that point from this mark go with it
  for (const m of [...marks.values()]) if (m.kind === "arrow" && m.from === id) remove(m.id);
  const el = nodeFor(id);
  if (!el) return;
  el.classList.add("out");
  syncHitAreas();
  setTimeout(() => { el.remove(); checkBusy(); }, 300);
}

/* ---------- Sightgeist's cursor ---------- */

const cursor = document.querySelector<HTMLElement>("#cursor")!;
let cursorTimer = 0;

/** Glide to where the assistant is about to act, label it, ripple on click. */
function moveCursor(c: { x?: number; y?: number; label: string; click?: boolean }) {
  clearTimeout(cursorTimer);
  if (c.x != null && c.y != null) {
    cursor.style.transform = `translate(${c.x}px, ${c.y}px)`;
    cursor.classList.add("moving");  // leans into the glide, straightens when it arrives
    setTimeout(() => cursor.classList.remove("moving"), 350);
  }
  cursor.querySelector("span")!.textContent = c.label;
  cursor.hidden = false;
  checkBusy();
  if (c.click) {
    cursor.classList.remove("press");
    void cursor.offsetWidth; // restart the animation
    setTimeout(() => cursor.classList.add("press"), 350);
  }
  cursorTimer = window.setTimeout(hideCursor, 4000);
}

listen<{ x?: number; y?: number; label: string; click?: boolean }>("cursor", (e) => moveCursor(e.payload));
// Hidden briefly while the core takes a screenshot, so vision sees only the user's screen.
listen<boolean>("ink", (e) => { document.body.style.visibility = e.payload ? "" : "hidden"; });
listen("cursor-hide", hideCursor);

// Cards change size after they are placed (KaTeX fonts, Mermaid, images): keep
// the hit areas in step, or the ✕ sits outside the area that catches the mouse.
const resized = new ResizeObserver(() => syncHitAreas());
new MutationObserver((records) => {
  for (const r of records) r.addedNodes.forEach((n) => n instanceof HTMLElement && resized.observe(n));
}).observe(canvas, { childList: true });
document.fonts?.ready.then(syncHitAreas);

// Marks never expire on their own: only the user (✕) or the assistant removes them.
listen<Mark>("draw", (e) => { draw(e.payload); checkBusy(); });
listen<{ x: number; y: number; w: number; h: number }>("pill", (e) => { pill = e.payload; });
listen<MarkPatch>("update", (e) => update(e.payload));
listen<string>("remove", (e) => remove(e.payload));
listen("clear", () => [...marks.keys()].forEach(remove));
