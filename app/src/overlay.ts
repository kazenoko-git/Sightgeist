import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen } from "@tauri-apps/api/event";
import mermaid from "mermaid";
import { esc, md } from "./md";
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

/** No position given: stack down the right side. */
function autoPlace(el: HTMLElement) {
  const bottom = [...canvas.querySelectorAll<HTMLElement>(".card:not(.out)")].filter((c) => c !== el)
    .reduce((y, c) => Math.max(y, c.offsetTop + c.offsetHeight), 120);
  placeOnScreen(el, innerWidth - el.offsetWidth - 40, bottom + 16);
}

/* ---------- hit areas: only cards/text catch the mouse (for the ✕) ---------- */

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
  b.setAttribute("aria-label", "Remove");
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
    el.innerHTML = md(m.text);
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
  el.append(closeButton(m.id));
  canvas.append(el);
  if ("x" in m && m.x != null && m.y != null) placeOnScreen(el, m.x, m.y);
  else autoPlace(el);
  syncHitAreas();
  redrawArrows();
}

/** Scale a too-big diagram down to fit 75% of the screen, never up. */
function fitDiagram(el: HTMLElement) {
  const svgEl = el.querySelector("svg");
  if (!svgEl) return;
  const vb = svgEl.viewBox.baseVal;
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

function draw(m: Mark) { marks.set(m.id, m); render(m); }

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
  setTimeout(() => el.remove(), 300);
}

// Marks never expire on their own: only the user (✕) or the assistant removes them.
listen<Mark>("draw", (e) => draw(e.payload));
listen<MarkPatch>("update", (e) => update(e.payload));
listen<string>("remove", (e) => remove(e.payload));
listen("clear", () => [...marks.keys()].forEach(remove));
