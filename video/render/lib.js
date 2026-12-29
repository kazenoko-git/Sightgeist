/* The demo video's scene kit: a frame clock, recreated desktops (macOS, Windows 11), and
 * Sightgeist's own UI built from the app's real markup and CSS (app/index.html,
 * app/src/styles.css, app/overlay.html, app/src/overlay.css, the call screens in main.ts).
 *
 * The page is a 1536x864 logical screen, captured at 1.25x = 1920x1080. A scene registers
 * {dur, build(root), at(t), cues}; seek(t) draws the frame at t seconds, deterministically:
 * every CSS animation is paused and set to the scene time since it started. */

const W = 1536, H = 864;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
function h(tag, a = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(a)) {
    if (v == null || v === false) continue;
    if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "html") el.innerHTML = v;
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null) el.append(k.nodeType ? k : document.createTextNode(k));
  return el;
}
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const p = (t, a, b) => clamp((t - a) / (b - a));           // progress of t through [a, b]
const ease = (x) => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const eo = (x) => 1 - Math.pow(1 - x, 3);
const lerp = (a, b, x) => a + (b - a) * x;
const typed = (s, t, start, cps = 18) => s.slice(0, Math.max(0, Math.floor((t - start) * cps)));
const on = (t, a, b = 1e9) => t >= a && t < b;
/** fade in over `fi` at a, out over `fo` ending at b */
const fade = (t, a, b, fi = .25, fo = .25) => Math.min(p(t, a, a + fi), 1 - p(t, b - fo, b));
/** a path of keyframes [[t, value], ...] eased between */
function track(t, keys, f = ease) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i], [t0, v0] = keys[i - 1];
    if (t <= t1) {
      const x = f(p(t, t0, t1));
      return Array.isArray(v0) ? v0.map((v, j) => lerp(v, v1[j], x)) : lerp(v0, v1, x);
    }
  }
  return keys[keys.length - 1][1];
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ---------- the clock ---------- */
const started = new WeakMap();
const animRoots = [];  // shadow roots and frames whose animations the clock also drives
function allAnims() {
  const out = [...document.getAnimations()];
  for (const r of animRoots) { try { out.push(...(r.getAnimations ? r.getAnimations() : r.contentDocument.getAnimations())); } catch {} }
  for (const f of document.querySelectorAll("iframe")) { try { out.push(...f.contentDocument.getAnimations()); } catch {} }
  return out;
}
function syncAnims(t) {
  for (const a of allAnims()) {
    if (!started.has(a)) started.set(a, t);
    a.pause();
    a.currentTime = Math.max(0, (t - started.get(a)) * 1000);
  }
}
let SCENE = null;
window.scene = (s) => { SCENE = s; };
window.init = async () => {
  await loadKit();
  const root = $("#screen");
  await SCENE.build(root);
  return { dur: SCENE.dur, cues: SCENE.cues || [] };
};
window.seek = async (t) => {
  SCENE.at(t);
  for (const f of ticks) f(t);
  syncAnims(t);
  await document.fonts.ready;
};
const ticks = [];

/* ---------- the app's real UI, in shadow roots ---------- */
let KIT = null;
async function loadKit() {
  if (KIT) return KIT;
  const [css, ocss, index, overlay] = await Promise.all([
    fetch("/app/src/styles.css").then((r) => r.text()),
    fetch("/app/src/overlay.css").then((r) => r.text()),
    fetch("/app/index.html").then((r) => r.text()),
    fetch("/app/overlay.html").then((r) => r.text()),
  ]);
  const doc = new DOMParser().parseFromString(index, "text/html");
  const odoc = new DOMParser().parseFromString(overlay, "text/html");
  KIT = { css: hostify(css), ocss: hostify(ocss), stage: doc.querySelector(".stage").outerHTML,
          cursor: odoc.querySelector("#cursor").outerHTML,
          mark: doc.querySelector("#mode .ghost-mark").outerHTML };
  return KIT;
}
/** The app's CSS targets <body data-…>; inside a shadow root that's the :host. */
function hostify(css) {
  return css
    .replace(/:root\b/g, ":host")
    .replace(/html,\s*body(,\s*#canvas)?/g, (m, c) => ":host" + (c ? ", #canvas" : ""))
    .replace(/\bbody((?:\[[^\]]*\]|:not\((?:[^()]|\([^)]*\))*\))*)/g, (m, q) => q ? `:host(${q})` : ":host");
}

const CALL_HTML = (mark) =>
  `<div class="callscreen"><div class="who"><span class="name">Sightgeist</span><span class="time">0:00</span></div>` +
  `<div class="orb"><span class="ring"></span><span class="ring two"></span>${mark}</div>` +
  `<div class="state">Connecting…</div><div class="caption"></div><div class="controls">` +
  `<label><button type="button" class="c-mute" aria-label="Mute"><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/><path class="slash" d="M4 4l16 16"/></svg></button><span>Mute</span></label>` +
  `<label><button type="button" class="c-end" aria-label="End call"><svg viewBox="0 0 24 24"><path transform="translate(0 -3)" d="M3 15.5c5-4.7 13-4.7 18 0l-2.3 2.3a1 1 0 0 1-1.3.1l-2.6-1.9a1 1 0 0 1-.4-.9l.2-1.9a11 11 0 0 0-5.2 0l.2 1.9a1 1 0 0 1-.4.9l-2.6 1.9a1 1 0 0 1-1.3-.1z"/></svg></button><span>End</span></label>` +
  `<label><button type="button" class="c-log" aria-label="Show transcript"><svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg></button><span>Transcript</span></label></div></div>`;
const RING_HTML = (mark) =>
  `<div class="incoming"><div class="who"><span class="name">Sightgeist</span><span class="time">is calling you</span></div>` +
  `<div class="orb"><span class="ring"></span><span class="ring two"></span>${mark}</div><div class="what"></div><div class="controls">` +
  `<label><button type="button" class="c-decline" aria-label="Decline"><svg viewBox="0 0 24 24"><path transform="translate(0 -3)" d="M3 15.5c5-4.7 13-4.7 18 0l-2.3 2.3a1 1 0 0 1-1.3.1l-2.6-1.9a1 1 0 0 1-.4-.9l.2-1.9a11 11 0 0 0-5.2 0l.2 1.9a1 1 0 0 1-.4.9l-2.6 1.9a1 1 0 0 1-1.3-.1z"/></svg></button><span>Decline</span></label>` +
  `<label><button type="button" class="c-answer" aria-label="Answer"><svg viewBox="0 0 24 24"><path transform="translate(0 -3)" d="M3 15.5c5-4.7 13-4.7 18 0l-2.3 2.3a1 1 0 0 1-1.3.1l-2.6-1.9a1 1 0 0 1-.4-.9l.2-1.9a11 11 0 0 0-5.2 0l.2 1.9a1 1 0 0 1-.4.9l-2.6 1.9a1 1 0 0 1-1.3-.1z"/></svg></button><span>Answer</span></label></div></div>`;
const GHOST_HTML = (mark) =>
  `<div class="voice-ghost"><div class="spirit">${mark}<span class="shadow"></span></div>` +
  `<div class="status"><span class="dot"></span><span class="what">Say something</span>` +
  `<button type="button" class="exit"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7 7 17"/></svg></button></div></div>`;

/** Sightgeist's window (the pill, or the chat when expanded), from the app's own markup. */
class Sightgeist {
  constructor(parent, { x, y, w = 440, h = 62, scale = 1 } = {}) {
    this.host = h_("div", { class: "sg-host" });
    Object.assign(this.host.style, { position: "absolute", left: x + "px", top: y + "px", width: w + "px", height: (this.h = h) + "px",
                                     transformOrigin: "50% 100%", zIndex: 50 });
    if (scale !== 1) this.host.style.transform = `scale(${scale})`;
    this.root = this.host.attachShadow({ mode: "open" });
    animRoots.push(this.root);
    this.root.innerHTML = `<style>${KIT.css}
      :host { display:block; overflow: visible !important; } .stage { overflow: visible; } .bar { box-shadow: 0 10px 30px rgba(0,0,0,.35); }
      .chat { box-shadow: 0 24px 60px rgba(0,0,0,.45); }
      /* the call buttons: every label the same width, so the buttons sit evenly spaced and the row centred
         in the window whatever their words ("Transcript" is wider than "Mute") */
      .callscreen .controls, .incoming .controls { justify-content: center; align-self: center; }
      .callscreen .controls label { width: 80px; } .callscreen .controls { gap: 30px; }
      :host([data-calllog]) .callscreen .controls { gap: 22px; }
      .incoming .controls label { width: 80px; } .incoming .controls { gap: 42px; }</style>${KIT.stage}`;
    const chat = this.root.querySelector("#chat");
    chat.insertAdjacentHTML("beforeend", CALL_HTML(KIT.mark) + RING_HTML(KIT.mark));
    this.root.querySelector(".stage").insertAdjacentHTML("beforeend", GHOST_HTML(KIT.mark));
    this.input = this.root.querySelector("#prompt");
    this.input.placeholder = "Control computer";
    this.log = this.root.querySelector("#log");
    parent.append(this.host);
    this.eyes = new Map();
    this.flags = {};
    sgs.push(this);
  }
  /** body dataset flags: thinking, listening, talking, expanded, calling, ringing, ghost, speak, nudge… */
  set(flags) {
    for (const [k, v] of Object.entries(flags)) {
      if (v === false || v == null) this.host.removeAttribute("data-" + k);
      else if (this.host.getAttribute("data-" + k) !== String(v === true ? "" : v)) this.host.setAttribute("data-" + k, v === true ? "" : v);
    }
  }
  only(flags) {  // set exactly these, clear the rest of the state flags
    const all = ["thinking", "listening", "talking", "calling", "ringing", "ghost", "speak", "nudge", "calllog", "callmuted", "openmic"];
    const f = {}; for (const k of all) f[k] = false;
    this.set({ ...f, ...flags });
  }
  text(v, placeholder) {
    if (this.input.value !== v) this.input.value = v;
    if (placeholder != null && this.input.placeholder !== placeholder) this.input.placeholder = placeholder;
  }
  place(x, y, w, hh) {
    Object.assign(this.host.style, { left: x + "px", top: y + "px" });
    if (w) this.host.style.width = w + "px";
    if (hh) this.host.style.height = hh + "px";
  }
  /** chat bubbles: [{role, text, via}] (rendered like the app's bubble()) */
  bubbles(list) {
    const key = JSON.stringify(list);
    if (this._b === key) return;
    this._b = key;
    this.log.innerHTML = list.map((m) => m.nudge
      ? `<div class="msg assistant nudge ${m.kind || ""}"><b>${esc(m.title)}</b>${m.text ? `<div class="nudge-text">${md(m.text)}</div>` : ""}</div>`
      : `<div class="msg ${m.role}"${m.via ? ` data-via="${m.via}"` : ""}>${m.typing ? '<div class="typing"><i></i><i></i><i></i></div>' : md(m.text)}</div>`).join("");
    if (m_has(list)) this.root.querySelector(".welcome")?.setAttribute("hidden", "");
    this.log.scrollTop = this.log.scrollHeight;
  }
  call({ time = "0:00", state = "", caption = "", who = "Sightgeist" } = {}) {
    const c = this.root.querySelector(".callscreen");
    c.querySelector(".time").textContent = time;
    c.querySelector(".state").textContent = state;
    const cap = c.querySelector(".caption");
    if (cap.textContent !== caption) cap.textContent = caption;
    cap.dataset.who = who;
  }
  ring(what) { this.root.querySelector(".incoming .what").textContent = what; }
  ghostStatus(what) { this.root.querySelector(".voice-ghost .what").textContent = what; }
  /** where its eyes look (screen point), like the app's eyes(): eased 0.35 a frame */
  look(tx, ty) {
    for (const svg of this.root.querySelectorAll(".ghost-mark")) {
      const r = svg.getBoundingClientRect();
      if (!r.width) continue;
      const s = screenScale();
      const cx = (r.left + r.width / 2) / s, cy = (r.top + r.height * .4) / s;
      const dx = tx - cx, dy = ty - cy;
      const d = Math.hypot(dx, dy) || 1, m = Math.min(3, d / 30);
      const want = { x: -3 + dx / d * m, y: -2 + dy / d * m };
      const now = this.eyes.get(svg) ?? want;
      const next = { x: now.x + (want.x - now.x) * .35, y: now.y + (want.y - now.y) * .35 };
      this.eyes.set(svg, next);
      const tr = `translate(${next.x.toFixed(2)} ${next.y.toFixed(2)})`;
      const c = svg.querySelectorAll("circle");
      [1, 2, 3, 5, 6, 7].forEach((i) => c[i]?.setAttribute("transform", tr));
    }
  }
}
const sgs = [];
const h_ = h;
const m_has = (l) => l.length > 0;
const screenScale = () => window.devicePixelRatio ? 1 : 1;  // getBoundingClientRect is in CSS px already

/** The app's markdown-lite (app/src/md.ts, without math). */
function md(text) {
  const inline = (l) => esc(l)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
    .replace(/==([^=]+)==/g, "<mark>$1</mark>");
  let html = "", list = false;
  for (const line of String(text).split("\n")) {
    const item = /^\s*[-•]\s+(.*)/.exec(line);
    if (item) { if (!list) { html += "<ul>"; list = true; } html += `<li>${inline(item[1])}</li>`; continue; }
    if (list) { html += "</ul>"; list = false; }
    if (!line.trim()) continue;
    html += `<p>${inline(line)}</p>`;
  }
  return html + (list ? "</ul>" : "");
}

/** The overlay: notes and the ghost cursor, from overlay.html + overlay.css. */
class Overlay {
  constructor(parent) {
    this.host = h("div", { style: { position: "absolute", inset: "0", zIndex: 60, pointerEvents: "none" } });
    this.root = this.host.attachShadow({ mode: "open" });
    animRoots.push(this.root);
    this.root.innerHTML = `<style>${KIT.ocss} #cursor { transition: none !important; } #cursor svg { transition: none !important; }
      :host { position:absolute; inset:0; } #canvas { position:absolute; }</style><main id="canvas"></main>${KIT.cursor}`;
    this.canvas = this.root.querySelector("#canvas");
    this.cursorEl = this.root.querySelector("#cursor");
    this.notes = new Map();
    parent.append(this.host);
  }
  /** a note as the overlay draws it; placed top-right (autoPlace) unless x/y given */
  note(id, text, { x, y, maxH, style } = {}) {
    let el = this.notes.get(id);
    if (!el) {
      el = h("div", { class: "card note hit" + (text.length > 180 ? " long" : "") });
      el.append(h("div", { class: "content", html: md(text) }));
      if (style) Object.assign(el.style, style);
      this.canvas.append(el);
      this.notes.set(id, el);
      if (maxH) el.querySelector(".content").style.maxHeight = maxH + "px";
      const left = x ?? (W - el.offsetWidth - 40), top = y ?? 120;
      Object.assign(el.style, { left: left + "px", top: top + "px" });
    }
    return el;
  }
  show(id, vis) {
    const el = this.notes.get(id);
    if (!el) return;
    el.style.display = vis ? "" : "none";
  }
  clear() { for (const el of this.notes.values()) el.remove(); this.notes.clear(); }
  /** the ghost cursor: at (x, y) with a label; press = the click ripple */
  cursor({ x, y, label = "", visible = true, moving = false, press = false }) {
    const c = this.cursorEl;
    c.hidden = !visible;
    c.style.transform = `translate(${x}px, ${y}px)`;
    c.querySelector("span").textContent = label;
    c.querySelector("span").style.display = label ? "" : "none";
    c.classList.toggle("moving", moving);
    c.classList.toggle("press", press);
  }
}

/* ---------- the person's own mouse ---------- */
const MAC_ARROW = `<svg width="22" height="30" viewBox="0 0 22 30"><path d="M2 2v22l5.5-5.2 3.6 8.4 3.6-1.6-3.6-8.2H19z" fill="#000" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
const WIN_ARROW = `<svg width="22" height="30" viewBox="0 0 22 30"><path d="M2 2v23l5.6-5.4 3.7 8.6 3.4-1.5-3.7-8.4H19z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
class Mouse {
  constructor(parent, win = false) {
    this.el = h("div", { html: win ? WIN_ARROW : MAC_ARROW, style: { position: "absolute", left: 0, top: 0, zIndex: 90,
      filter: "drop-shadow(0 1px 2px rgba(0,0,0,.35))", transformOrigin: "2px 2px" } });
    parent.append(this.el);
    this.x = 0; this.y = 0;
  }
  at(x, y, down = false, visible = true) {
    this.x = x; this.y = y;
    this.el.style.transform = `translate(${x - 2}px, ${y - 2}px) scale(${down ? .88 : 1})`;
    this.el.style.display = visible ? "" : "none";
  }
}

/* ---------- macOS ---------- */
const APPLE = `<svg width="14" height="17" viewBox="0 0 14 17"><path fill="currentColor" d="M11.6 9c0-2 1.7-3 1.8-3.1-1-1.4-2.5-1.6-3-1.6-1.3-.1-2.5.8-3.1.8-.7 0-1.7-.8-2.7-.8C3.1 4.4 1.8 5.2 1.1 6.5-.4 9.1.7 13 2.1 15c.7 1 1.5 2.1 2.6 2 1-.1 1.4-.7 2.7-.7 1.2 0 1.6.7 2.7.6 1.1 0 1.8-1 2.5-2 .8-1.1 1.1-2.2 1.1-2.3 0 0-2.1-.8-2.1-3.6zM9.6 3c.6-.7 1-1.6.8-2.6-.8 0-1.8.5-2.4 1.2-.5.6-1 1.6-.9 2.5.9.1 1.9-.4 2.5-1.1z"/></svg>`;
const ICON = {
  wifi: `<svg width="17" height="13" viewBox="0 0 17 13"><path fill="currentColor" d="M8.5 2.3c2.4 0 4.6.9 6.3 2.5l1.2-1.3A10.6 10.6 0 0 0 8.5.5 10.6 10.6 0 0 0 1 3.5l1.2 1.3a9 9 0 0 1 6.3-2.5zm0 3.6c1.4 0 2.7.5 3.7 1.4l1.2-1.3a7.2 7.2 0 0 0-9.8 0l1.2 1.3c1-.9 2.3-1.4 3.7-1.4zm0 3.6c-.6 0-1.1.2-1.5.6L8.5 12 10 10.1c-.4-.4-.9-.6-1.5-.6z"/></svg>`,
  battery: `<svg width="27" height="13" viewBox="0 0 27 13"><rect x=".5" y=".5" width="22" height="12" rx="3.5" fill="none" stroke="currentColor" opacity=".45"/><rect x="2" y="2" width="15" height="9" rx="2" fill="currentColor"/><path d="M24.5 4.5v4c.8-.3 1.3-1.1 1.3-2s-.5-1.7-1.3-2z" fill="currentColor" opacity=".45"/></svg>`,
  cc: `<svg width="16" height="14" viewBox="0 0 16 14"><rect x=".8" y=".8" width="14.4" height="5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="12.6" cy="3.3" r="1.6" fill="currentColor"/><rect x=".8" y="8.2" width="14.4" height="5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="3.4" cy="10.7" r="1.6" fill="currentColor"/></svg>`,
  search: `<svg width="14" height="14" viewBox="0 0 14 14"><circle cx="5.8" cy="5.8" r="4.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9.3 9.3 13 13" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  cloud: `<svg width="18" height="12" viewBox="0 0 18 12"><path fill="currentColor" d="M14.5 5.1A5 5 0 0 0 5 3.6 4 4 0 0 0 4.3 11.5h10a3.2 3.2 0 0 0 .2-6.4z"/></svg>`,
};
function macMenuBar({ app = "Finder", menus = ["File", "Edit", "View", "Go", "Window", "Help"], clock = "Tue 29 Dec  1:12 PM",
                      weather = "24°C", dark = true, tint = "rgba(0,0,0,.22)" } = {}) {
  const fg = dark ? "#fff" : "#1d1d1f";
  const el = h("div", { class: "mac-menubar", style: { position: "absolute", left: 0, top: 0, width: W + "px", height: "28px",
    display: "flex", alignItems: "center", gap: "18px", padding: "0 14px 0 16px", color: fg, zIndex: 40,
    font: "500 13.5px -apple-system, BlinkMacSystemFont, sans-serif", background: tint,
    backdropFilter: "blur(30px) saturate(1.6)", textShadow: dark ? "0 0 6px rgba(0,0,0,.25)" : "none" } });
  el.append(h("span", { html: APPLE, style: { display: "flex", marginRight: "2px" } }), h("b", { text: app, style: { fontWeight: 700 } }));
  for (const m of menus) el.append(h("span", { text: m }));
  el.append(h("span", { style: { flex: 1 } }));
  const right = h("div", { style: { display: "flex", alignItems: "center", gap: "16px" } });
  right.innerHTML = `<span style="display:flex;align-items:center;gap:5px">${ICON.cloud}<span>${weather}</span></span>${ICON.battery}${ICON.wifi}${ICON.search}${ICON.cc}`;
  const c = h("span", { class: "clock", text: clock, style: { fontVariantNumeric: "tabular-nums" } });
  right.append(c);
  el.append(right);
  el.clock = c;
  return el;
}
/** a macOS window: traffic lights + title; dark or light. Content goes in .body */
function macWindow({ x, y, w, hh, title = "", dark = false, toolbar = null, radius = 12, bg } = {}) {
  const win = h("div", { class: "mac-win", style: { position: "absolute", left: x + "px", top: y + "px", width: w + "px", height: hh + "px",
    borderRadius: radius + "px", overflow: "hidden", background: bg || (dark ? "#1e1e1e" : "#fff"),
    boxShadow: "0 0 0 .5px rgba(0,0,0,.5), 0 0 0 1px rgba(255,255,255," + (dark ? ".1" : "0") + ") inset, 0 22px 70px rgba(0,0,0,.45)",
    display: "flex", flexDirection: "column", zIndex: 10 } });
  if (toolbar !== false) {
    const bar = toolbar || h("div", { style: { height: "38px", flex: "none", display: "flex", alignItems: "center", justifyContent: "center",
      position: "relative", background: dark ? "#2a2a2c" : "#ececec", borderBottom: dark ? "1px solid #111" : "1px solid #d6d6d6",
      font: "600 13px -apple-system", color: dark ? "#ddd" : "#333" } }, title);
    if (!toolbar) bar.append(lights(14, 13));
    win.append(bar);
  }
  const body = h("div", { class: "body", style: { flex: 1, position: "relative", overflow: "hidden" } });
  win.append(body);
  win.body = body;
  return win;
}
function lights(left = 14, top = 13) {
  return h("div", { html: ["#ff5f57", "#febc2e", "#28c840"].map((c) =>
    `<i style="display:inline-block;width:12px;height:12px;border-radius:50%;background:${c};box-shadow:inset 0 0 0 .5px rgba(0,0,0,.25);margin-right:8px"></i>`).join(""),
    style: { position: "absolute", left: left + "px", top: top + "px", display: "flex", lineHeight: 0 } });
}
/** A browser window that looks like Chrome on macOS (tab strip + toolbar), no Google branding. */
function chromeWindow({ x, y, w, hh, tabs = [{ title: "New Tab" }], active = 0, url = "", dark = false, mac = true, profile = "R",
                        profileColor = "#5b8def" } = {}) {
  const c = dark ? { strip: "#202124", tab: "#35363a", text: "#e8eaed", bar: "#35363a", omni: "#202124", dim: "#9aa0a6" }
                 : { strip: "#dee1e6", tab: "#fff", text: "#202124", bar: "#fff", omni: "#f1f3f4", dim: "#5f6368" };
  const win = h("div", { class: "chrome-win", style: { position: "absolute", left: x + "px", top: y + "px", width: w + "px", height: hh + "px",
    borderRadius: mac ? "11px" : "8px", overflow: "hidden", background: c.bar, display: "flex", flexDirection: "column", zIndex: 10,
    boxShadow: "0 0 0 .5px rgba(0,0,0,.45), 0 22px 70px rgba(0,0,0,.42)", font: "13px -apple-system, 'Segoe UI', sans-serif" } });
  const strip = h("div", { style: { height: "40px", background: c.strip, display: "flex", alignItems: "flex-end", padding: mac ? "0 8px 0 84px" : "0 140px 0 10px",
    position: "relative", flex: "none" } });
  if (mac) strip.append(lights(16, 14));
  tabs.forEach((tb, i) => {
    const a = i === active;
    const tab = h("div", { style: { height: a ? "34px" : "30px", width: "220px", padding: "0 10px 0 12px", display: "flex", alignItems: "center", gap: "8px",
      background: a ? c.tab : "transparent", borderRadius: "10px 10px 0 0", color: a ? c.text : c.dim, marginBottom: a ? 0 : "2px",
      fontSize: "12.5px", whiteSpace: "nowrap", overflow: "hidden", position: "relative" } });
    tab.innerHTML = `${tb.icon || favicon(tb.color || "#8ab4f8", tb.letter || "")}<span style="flex:1;overflow:hidden;text-overflow:ellipsis">${esc(tb.title)}</span>
      <svg width="10" height="10" viewBox="0 0 10 10"><path d="M1 1l8 8M9 1 1 9" stroke="currentColor" stroke-width="1.3"/></svg>`;
    if (!a && i < tabs.length - 1 && i + 1 !== active) tab.append(h("i", { style: { position: "absolute", right: 0, top: "8px", bottom: "8px", width: "1px", background: c.dim, opacity: .4 } }));
    strip.append(tab);
  });
  strip.append(h("div", { html: `<svg width="12" height="12" viewBox="0 0 12 12"><path d="M6 1v10M1 6h10" stroke="${c.dim}" stroke-width="1.4"/></svg>`,
    style: { width: "28px", height: "30px", display: "grid", placeItems: "center" } }));
  if (!mac) strip.append(winControls(c.text, 40));
  const tool = h("div", { style: { height: "40px", display: "flex", alignItems: "center", gap: "14px", padding: "0 12px", background: c.bar, flex: "none",
    borderBottom: `1px solid ${dark ? "#2a2a2a" : "#e3e3e3"}`, color: c.dim } });
  tool.innerHTML = `<svg width="16" height="16" viewBox="0 0 16 16"><path d="M13 8H3m4-4L3 8l4 4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
    <svg width="16" height="16" viewBox="0 0 16 16" style="opacity:.5"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
    <svg width="16" height="16" viewBox="0 0 16 16"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5V5h-2.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;
  const omni = h("div", { class: "omni", style: { flex: 1, height: "30px", borderRadius: "15px", background: c.omni, display: "flex", alignItems: "center",
    gap: "10px", padding: "0 14px", color: c.text, fontSize: "14px" } });
  omni.innerHTML = `<svg width="14" height="14" viewBox="0 0 14 14" style="flex:none;color:${c.dim}"><path d="M4 6V4.5a3 3 0 0 1 6 0V6M3 6h8v6H3z" fill="none" stroke="currentColor" stroke-width="1.4"/></svg><span class="url">${esc(url)}</span>`;
  tool.append(omni);
  tool.append(h("div", { text: profile, style: { width: "26px", height: "26px", borderRadius: "50%", background: profileColor, color: "#fff",
    display: "grid", placeItems: "center", fontWeight: 600, fontSize: "13px", flex: "none" } }));
  tool.append(h("div", { html: `<svg width="4" height="16" viewBox="0 0 4 16"><circle cx="2" cy="2" r="1.6" fill="currentColor"/><circle cx="2" cy="8" r="1.6" fill="currentColor"/><circle cx="2" cy="14" r="1.6" fill="currentColor"/></svg>` }));
  const body = h("div", { class: "body", style: { flex: 1, position: "relative", overflow: "hidden", background: dark ? "#202124" : "#fff" } });
  win.append(strip, tool, body);
  win.body = body; win.url = omni.querySelector(".url"); win.omni = omni;
  return win;
}
function favicon(color, letter) {
  return `<span style="flex:none;width:16px;height:16px;border-radius:4px;background:${color};color:#fff;font:700 10px/16px -apple-system;text-align:center">${esc(letter)}</span>`;
}
/** macOS desktop widgets (battery, weather, clock), in the glassy dark style of the reference */
function macWidgets({ city = "New Delhi", temp = "24°", sky = "Sunny", hi = "H:27° L:14°", hour = 1, minute = 12, light = false } = {}) {
  const glass = light ? "rgba(255,255,255,.42)" : "rgba(20,24,30,.55)";
  const fg = light ? "#1d1d1f" : "#fff";
  const card = (x, y, w, hh, inner) => h("div", { html: inner, style: { position: "absolute", left: x + "px", top: y + "px", width: w + "px",
    height: hh + "px", borderRadius: "22px", background: glass, backdropFilter: "blur(28px) saturate(1.5)", color: fg,
    boxShadow: "inset 0 0 0 1px rgba(255,255,255,.12)", font: "500 13px -apple-system", padding: "14px 16px", zIndex: 2 } });
  const g = h("div", { style: { position: "absolute", inset: 0, zIndex: 2 } });
  g.append(card(16, 48, 344, 156, `<div style="display:flex;gap:22px;align-items:center;height:100%;padding-left:6px">
      <div style="text-align:center"><div style="width:72px;height:72px;border-radius:50%;border:6px solid #a78bfa;display:grid;place-items:center">
      <svg width="28" height="20" viewBox="0 0 28 20"><rect x="4" y="2" width="20" height="13" rx="2" fill="none" stroke="${fg}" stroke-width="2"/><path d="M1 17h26" stroke="${fg}" stroke-width="2"/></svg></div>
      <div style="margin-top:8px;font-size:15px;opacity:.8">86%</div></div>
      ${[0, 1, 2].map(() => `<div style="width:72px;height:72px;border-radius:50%;border:6px solid rgba(255,255,255,.12);margin-bottom:26px"></div>`).join("")}</div>`));
  g.append(card(16, 220, 160, 160, `<div style="opacity:.85">${esc(city)}</div><div style="font-size:44px;font-weight:300;margin-top:2px">${temp}</div>
      <div style="margin-top:18px;line-height:1.35">${ICON.cloud}<br>${esc(sky)}<br>${hi}</div>`));
  const hd = (hour % 12 + minute / 60) * 30, md_ = minute * 6;
  g.append(card(192, 220, 168, 160, `<svg viewBox="0 0 100 100" width="132" height="132" style="margin:-1px 0 0 1px">
      ${Array.from({ length: 12 }, (_, i) => `<text x="${50 + 38 * Math.sin(i * Math.PI / 6)}" y="${54 + 38 * -Math.cos(i * Math.PI / 6)}" fill="${fg}" font-size="10" text-anchor="middle" font-family="-apple-system">${i || 12}</text>`).join("")}
      <line x1="50" y1="50" x2="${50 + 22 * Math.sin(hd * Math.PI / 180)}" y2="${50 - 22 * Math.cos(hd * Math.PI / 180)}" stroke="#a78bfa" stroke-width="3.2" stroke-linecap="round"/>
      <line x1="50" y1="50" x2="${50 + 32 * Math.sin(md_ * Math.PI / 180)}" y2="${50 - 32 * Math.cos(md_ * Math.PI / 180)}" stroke="#a78bfa" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="50" cy="50" r="2.4" fill="#a78bfa"/></svg>`));
  return g;
}

/* ---------- Windows 11 ---------- */
function winControls(color = "#222", hh = 32) {
  return h("div", { html: `<span style="width:46px;display:grid;place-items:center"><svg width="10" height="1"><rect width="10" height="1" fill="${color}"/></svg></span>
     <span style="width:46px;display:grid;place-items:center"><svg width="10" height="10"><rect x=".5" y=".5" width="9" height="9" rx="1" fill="none" stroke="${color}"/></svg></span>
     <span style="width:46px;display:grid;place-items:center"><svg width="10" height="10"><path d="M0 0l10 10M10 0 0 10" stroke="${color}"/></svg></span>`,
    style: { position: "absolute", right: 0, top: 0, height: hh + "px", display: "flex" } });
}
const WIN_LOGO = `<svg width="20" height="20" viewBox="0 0 20 20"><rect x="0" y="0" width="9.4" height="9.4" fill="#2b88d8"/><rect x="10.6" y="0" width="9.4" height="9.4" fill="#2b88d8"/><rect x="0" y="10.6" width="9.4" height="9.4" fill="#2b88d8"/><rect x="10.6" y="10.6" width="9.4" height="9.4" fill="#2b88d8"/></svg>`;
function winTaskbar({ dark = false, time = "1:12 PM", date = "29-12-2026", apps = ["browser", "files"], activeApp = "browser" } = {}) {
  const fg = dark ? "#fff" : "#1b1b1b";
  const bar = h("div", { class: "win-taskbar", style: { position: "absolute", left: 0, bottom: 0, width: W + "px", height: "48px", zIndex: 40,
    background: dark ? "#202020" : "#f1f1f1",   // solid, see taskbar11
    borderTop: dark ? "1px solid rgba(255,255,255,.08)" : "1px solid rgba(0,0,0,.08)", display: "flex", alignItems: "center", justifyContent: "center",
    font: "12px 'Segoe UI', -apple-system, sans-serif", color: fg } });
  const mid = h("div", { style: { display: "flex", gap: "4px", alignItems: "center" } });
  const slot = (inner, active) => h("div", { html: inner, style: { width: "40px", height: "40px", borderRadius: "6px", display: "grid", placeItems: "center", position: "relative",
    background: active ? (dark ? "rgba(255,255,255,.08)" : "rgba(255,255,255,.7)") : "transparent" } }, active ? h("i", { style: { position: "absolute", bottom: "2px",
      width: "16px", height: "3px", borderRadius: "2px", background: "#0067c0" } }) : null);
  mid.append(slot(WIN_LOGO));
  mid.append(h("div", { html: `${ICON.search}<span style="margin-left:8px;opacity:.7">Search</span>`, style: { height: "32px", width: "190px", borderRadius: "16px",
    background: dark ? "rgba(255,255,255,.08)" : "#fff", display: "flex", alignItems: "center", padding: "0 12px", margin: "0 4px",
    border: dark ? "1px solid rgba(255,255,255,.06)" : "1px solid rgba(0,0,0,.06)" } }));
  const icons = {
    files: `<svg width="24" height="20" viewBox="0 0 24 20"><path d="M1 3a2 2 0 0 1 2-2h6l2 2h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2z" fill="#f7c64b"/><path d="M1 7h22v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2z" fill="#ffd968"/></svg>`,
    browser: `<svg width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#4c8bf5"/><circle cx="12" cy="12" r="4.6" fill="#fff"/><circle cx="12" cy="12" r="3.4" fill="#4c8bf5"/><path d="M12 7.4h10.2A11 11 0 0 0 3 5.6l4 7A5 5 0 0 1 12 7.4z" fill="#7fb0ff"/></svg>`,
    sightgeist: `<img src="/app/src-tauri/icons/64x64.png" width="26" height="26">`,
    store: `<svg width="22" height="22" viewBox="0 0 22 22"><rect x="1" y="5" width="20" height="16" rx="3" fill="#6b6bf7"/><path d="M7 5V4a4 4 0 0 1 8 0v1" fill="none" stroke="#6b6bf7" stroke-width="2"/></svg>`,
    mail: `<svg width="24" height="18" viewBox="0 0 24 18"><rect x="1" y="1" width="22" height="16" rx="2" fill="#1a73e8"/><path d="M2 3l10 7 10-7" fill="none" stroke="#fff" stroke-width="1.8"/></svg>`,
  };
  for (const a of apps) mid.append(slot(icons[a] || "", a === activeApp));
  bar.append(mid);
  const tray = h("div", { style: { position: "absolute", right: "10px", top: 0, height: "48px", display: "flex", alignItems: "center", gap: "14px" } });
  tray.innerHTML = `<span style="display:flex;gap:12px;align-items:center">${ICON.wifi}<svg width="16" height="14" viewBox="0 0 16 14"><path d="M1 5h3l4-4v12L4 9H1z" fill="currentColor"/><path d="M11 4a4 4 0 0 1 0 6" stroke="currentColor" fill="none" stroke-width="1.3"/></svg>${ICON.battery}</span>
    <span class="clock" style="text-align:right;line-height:1.35;font-variant-numeric:tabular-nums"><div>${time}</div><div>${date}</div></span>`;
  bar.append(tray);
  bar.clock = tray.querySelector(".clock div");
  return bar;
}
/** a Windows 11 window: title bar with min/max/close */
function winWindow({ x, y, w, hh, title = "", dark = false, icon = "" } = {}) {
  const win = h("div", { class: "win-win", style: { position: "absolute", left: x + "px", top: y + "px", width: w + "px", height: hh + "px",
    borderRadius: "8px", overflow: "hidden", background: dark ? "#202020" : "#fff", display: "flex", flexDirection: "column", zIndex: 10,
    boxShadow: "0 0 0 1px rgba(0,0,0,.18), 0 18px 50px rgba(0,0,0,.35)", font: "12px 'Segoe UI', -apple-system, sans-serif" } });
  const bar = h("div", { style: { height: "32px", flex: "none", position: "relative", display: "flex", alignItems: "center", gap: "10px",
    padding: "0 12px", background: dark ? "#202020" : "#f3f3f3", color: dark ? "#fff" : "#1b1b1b" } }, h("span", { html: icon }), title);
  bar.append(winControls(dark ? "#fff" : "#222"));
  const body = h("div", { class: "body", style: { flex: 1, position: "relative", overflow: "hidden" } });
  win.append(bar, body);
  win.body = body;
  return win;
}

/* ---------- wallpapers (all drawn here, nothing copied) ---------- */
const WALL = {
  bloom: `radial-gradient(60% 80% at 55% 60%, #7fb2ff 0%, #2f6fe0 35%, transparent 70%), radial-gradient(50% 60% at 40% 45%, #b7d4ff 0%, transparent 60%), linear-gradient(160deg, #dfeaff, #9bb8e8)`,
  bloomDark: `radial-gradient(60% 80% at 55% 60%, #2a6ad8 0%, #11336f 40%, transparent 72%), radial-gradient(40% 50% at 40% 45%, #4a8cff 0%, transparent 60%), linear-gradient(160deg, #0b1630, #050a18)`,
  neon: `linear-gradient(90deg, transparent 0 18%, rgba(0,255,200,.18) 18.2%, transparent 19%), radial-gradient(70% 60% at 20% 90%, #0aa86e 0%, transparent 60%), radial-gradient(60% 70% at 80% 10%, #0e5fb8 0%, transparent 60%), linear-gradient(135deg, #031418, #020611)`,
  dusk: `radial-gradient(80% 60% at 70% 100%, #ff9a62 0%, transparent 60%), radial-gradient(70% 70% at 20% 20%, #7a5cff 0%, transparent 65%), linear-gradient(160deg, #2b1d52, #13122b)`,
  peach: `radial-gradient(70% 70% at 80% 80%, #ffc4a8 0%, transparent 60%), radial-gradient(60% 60% at 15% 20%, #ffe3b0 0%, transparent 60%), linear-gradient(160deg, #fff1e6, #f7d7d0)`,
  teal: `radial-gradient(70% 70% at 30% 70%, #1fb3a0 0%, transparent 60%), radial-gradient(60% 60% at 80% 20%, #2a7bd4 0%, transparent 60%), linear-gradient(160deg, #0b3b44, #062026)`,
  kids: `radial-gradient(circle at 12% 18%, #fff59d 0 6%, transparent 6.4%), radial-gradient(circle at 85% 75%, #ffab91 0 9%, transparent 9.4%), radial-gradient(circle at 70% 22%, #b39ddb 0 4%, transparent 4.4%), radial-gradient(circle at 30% 80%, #80deea 0 5%, transparent 5.4%), linear-gradient(160deg, #ffe0f0, #d6f0ff)`,
  grass: `radial-gradient(circle at 20% 25%, #ffe082 0 5%, transparent 5.4%), radial-gradient(circle at 78% 30%, #fff 0 4%, transparent 4.3%), radial-gradient(120% 60% at 50% 110%, #66bb6a 0%, #43a047 40%, transparent 41%), linear-gradient(180deg, #81d4fa, #e1f5fe)`,
  night: `radial-gradient(1px 1px at 20% 30%, #fff, transparent), radial-gradient(1px 1px at 70% 20%, #fff, transparent), radial-gradient(1.5px 1.5px at 45% 60%, #dde, transparent), radial-gradient(1px 1px at 85% 55%, #fff, transparent), radial-gradient(1px 1px at 10% 75%, #ccd, transparent), radial-gradient(60% 50% at 80% 100%, #23305e 0%, transparent 70%), linear-gradient(180deg, #05060d, #0b1024)`,
  office: `radial-gradient(70% 70% at 80% 30%, #c9d6e8 0%, transparent 60%), linear-gradient(160deg, #e8edf3, #b9c6d6)`,
};
function wallpaper(name) {
  return h("div", { style: { position: "absolute", inset: 0, background: WALL[name] || name, zIndex: 0 } });
}

/* ---------- captions ---------- */
/** subtitles: [[from, to, text, small?]] */
function subtitles(root, { x = W / 2, bottom = 26, max = 1400 } = {}) {
  const el = h("div", { style: { position: "absolute", left: x + "px", bottom: bottom + "px", transform: "translateX(-50%)", zIndex: 95, maxWidth: max + "px", width: "max-content",
    textAlign: "center", font: "600 24px/1.35 -apple-system, 'Noto Sans', sans-serif", color: "#fff" } });
  const inner = h("span", { style: { background: "rgba(0,0,0,.68)", padding: "6px 16px", borderRadius: "10px", boxDecorationBreak: "clone",
    WebkitBoxDecorationBreak: "clone", lineHeight: "1.6" } });
  el.append(inner);
  root.append(el);
  return (t, list) => {
    const s = list.find(([a, b]) => t >= a && t < b);
    el.style.opacity = s ? Math.min(1, p(t, s[0], s[0] + .12), 1 - p(t, s[1] - .12, s[1])) : 0;
    if (s && inner.textContent !== s[2]) inner.textContent = s[2];
  };
}
/** "Rohan · Delhi · हिन्दी" */
function nameCard(root, name, place, lang, { x = 40, y = 250, dark = true } = {}) {
  const el = h("div", { style: { position: "absolute", left: x + "px", top: y + "px", zIndex: 96, display: "flex", alignItems: "baseline", gap: "12px",
    padding: "12px 20px", borderRadius: "16px", background: dark ? "rgba(12,12,16,.72)" : "rgba(255,255,255,.82)", color: dark ? "#fff" : "#111",
    backdropFilter: "blur(20px)", boxShadow: "0 10px 30px rgba(0,0,0,.25)", font: "600 26px -apple-system, sans-serif" } });
  el.innerHTML = `<span>${esc(name)}</span><span style="opacity:.45">·</span><span style="font-weight:500;opacity:.8">${esc(place)}</span><span style="opacity:.45">·</span><span style="font-weight:500;color:#ff8a3d">${esc(lang)}</span>`;
  root.append(el);
  return (t, a, b) => {
    const v = fade(t, a, b, .35, .35);
    el.style.opacity = v;
    el.style.transform = `translateY(${(1 - eo(v)) * -10}px)`;
  };
}
/** the camera: the whole screen under a transform; [[t, [scale, cx, cy]], ...] focus points */
function camera(cam, t, keys, f = ease) {
  const [s, cx, cy] = track(t, keys, f);
  cam.style.transformOrigin = "0 0";
  const tx = s >= 1 ? clamp(W / 2 - cx * s, W - W * s, 0) : W / 2 - cx * s;
  const ty = s >= 1 ? clamp(H / 2 - cy * s, H - H * s, 0) : H / 2 - cy * s;
  cam.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
}

/* ---------- small things scenes share ---------- */
/** a fixed pseudo-random number in [0, 1) for an integer (so every render is the same) */
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
/** someone asks by voice in the pill, then Sightgeist answers: sets the pill for time t */
function pillAsk(sg, t, { mic, ask, askDur, think, note, talk, talkEnd, request, task = "", rest = "Control computer", keepText = .35 }) {
  const listening = on(t, mic, ask + askDur + .2), thinking = on(t, ask + askDur + .2, note);
  const talking = on(t, talk, talkEnd);
  sg.only({ listening, thinking, talking, speak: t >= talk });
  sg.host.style.setProperty("--level", listening && on(t, ask, ask + askDur) ? (0.3 + 0.4 * Math.abs(Math.sin(t * 11))) : 0);
  const shown = on(t, ask + .3, ask + askDur + .2 + keepText) ? typed(request, t, ask + .3, request.length / Math.max(.5, askDur - .2)) : "";
  sg.text(shown, thinking ? (task ? "● " + task : "Thinking…") : listening ? "Listening…" : rest);
}

/* ---------- web apps, unbranded ---------- */
/** a mail web app; rows: [[sender, subject, snippet, time, unread]] */
function mailApp(rows, { dark = false, title = "Inbox", count = 3, user = "S", userColor = "#e8710a", accent = "#0b57d0" } = {}) {
  const c = dark ? { bg: "#111", side: "#111", row: "#1c1c1e", line: "#2a2a2a", text: "#e8eaed", dim: "#9aa0a6" }
                 : { bg: "#f6f8fc", side: "#f6f8fc", row: "#fff", line: "#eceff1", text: "#202124", dim: "#5f6368" };
  const app = h("div", { style: { position: "absolute", inset: 0, background: c.bg, display: "grid", gridTemplateColumns: "230px 1fr", gridTemplateRows: "62px 1fr",
    font: "14px -apple-system, 'Segoe UI', sans-serif", color: c.text } });
  app.innerHTML = `<div style="grid-column:1/3;display:flex;align-items:center;gap:16px;padding:0 18px">
      <svg width="22" height="16" viewBox="0 0 22 16"><path d="M1 2h20M1 8h20M1 14h20" stroke="${c.dim}" stroke-width="2"/></svg>
      <span style="display:flex;align-items:center;gap:8px;font-size:21px;color:${c.dim}"><svg width="28" height="22" viewBox="0 0 28 22"><rect x="1" y="1" width="26" height="20" rx="3" fill="${accent}"/><path d="M2 3l12 9 12-9" fill="none" stroke="#fff" stroke-width="2"/></svg>Mail</span>
      <div style="margin-left:64px;flex:1;max-width:720px;height:46px;border-radius:23px;background:${dark ? "#2a2a2c" : "#e9eef6"};display:flex;align-items:center;gap:14px;padding:0 18px;color:${c.dim}">${ICON.search}<span>Search mail</span></div>
      <span style="flex:1"></span><span style="width:34px;height:34px;border-radius:50%;background:${userColor};color:#fff;display:grid;place-items:center;font-weight:600">${esc(user)}</span></div>
    <div style="padding:8px 12px">
      <div style="display:inline-flex;align-items:center;gap:12px;height:54px;padding:0 22px;border-radius:16px;background:${dark ? "#2b3a55" : "#c2e7ff"};font-weight:600;margin-bottom:14px">✎ Compose</div>
      ${[["Inbox", count], ["Starred", ""], ["Snoozed", ""], ["Sent", ""], ["Drafts", "2"], ["More", ""]].map(([n, k], i) =>
        `<div style="display:flex;justify-content:space-between;height:32px;align-items:center;padding:0 14px 0 22px;border-radius:16px;${i === 0 ? `background:${dark ? "#2b3a55" : "#d3e3fd"};font-weight:700` : ""}"><span>${n}</span><span>${k}</span></div>`).join("")}
    </div>
    <div style="background:${c.row};border-radius:16px 16px 0 0;margin-right:16px;overflow:hidden">
      <div style="height:48px;border-bottom:1px solid ${c.line};display:flex;align-items:center;gap:22px;padding:0 18px;color:${c.dim}">☐ <span>↻</span> <span>⋮</span><span style="flex:1"></span><span>1–${rows.length} of ${rows.length}</span></div>
      <div class="rows">${rows.map(([s, sub, snip, time, unread]) => `<div class="mrow" style="display:flex;gap:16px;align-items:center;height:46px;padding:0 18px;border-bottom:1px solid ${c.line};${unread ? "font-weight:700" : `background:${dark ? "#161618" : "#f2f6fc"}`}">
        <span style="color:${c.dim};font-weight:400">☐ ☆</span><span style="width:190px;flex:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s)}</span>
        <span style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(sub)}<span style="font-weight:400;color:${c.dim}"> – ${esc(snip)}</span></span>
        <span style="flex:none;font-size:12.5px">${esc(time)}</span></div>`).join("")}</div></div>`;
  app.rows = app.querySelector(".rows");
  return app;
}
/** a spreadsheet web app */
function sheetApp({ dark = false, title = "Budget", cols = [], rows = [], sel = [1, 2] } = {}) {
  const c = dark ? { bg: "#1f1f1f", grid: "#3a3a3a", head: "#2a2a2a", text: "#e8eaed", dim: "#9aa0a6" } : { bg: "#fff", grid: "#e1e1e1", head: "#f8f9fa", text: "#202124", dim: "#5f6368" };
  const app = h("div", { style: { position: "absolute", inset: 0, background: c.bg, color: c.text, font: "13px -apple-system, 'Segoe UI', sans-serif", display: "flex", flexDirection: "column" } });
  const L = "ABCDEFGHIJ";
  app.innerHTML = `<div style="display:flex;align-items:center;gap:12px;padding:8px 16px">
      <svg width="24" height="32" viewBox="0 0 24 32"><path d="M2 0h14l8 8v22a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2z" fill="#1e8e3e"/><path d="M5 14h14v12H5zM5 18h14M5 22h14M11 14v12" fill="none" stroke="#fff" stroke-width="1.6"/></svg>
      <div><div style="font-size:18px">${esc(title)}</div><div style="display:flex;gap:14px;color:${c.dim};margin-top:2px"><span>File</span><span>Edit</span><span>View</span><span>Insert</span><span>Format</span><span>Data</span></div></div></div>
    <div style="display:flex;align-items:center;gap:10px;height:30px;border-top:1px solid ${c.grid};border-bottom:1px solid ${c.grid};padding:0 10px;color:${c.dim}"><b style="color:${c.text}">fx</b><span>${esc(rows[sel[0]]?.[sel[1]] ?? "")}</span></div>
    <table style="border-collapse:collapse;table-layout:fixed;width:100%"><tr><th style="width:46px;background:${c.head};border:1px solid ${c.grid}"></th>${cols.map((_, i) => `<th style="background:${c.head};border:1px solid ${c.grid};height:24px;font-weight:500;color:${c.dim}">${L[i]}</th>`).join("")}</tr>
    ${[cols, ...rows, ...Array.from({ length: 18 }, () => cols.map(() => ""))].map((r, ri) => `<tr><td style="background:${c.head};border:1px solid ${c.grid};text-align:center;color:${c.dim};height:27px">${ri + 1}</td>${r.map((v, ci) =>
      `<td style="border:1px solid ${c.grid};padding:0 8px;white-space:nowrap;overflow:hidden;${ri === 0 ? "font-weight:700;" : ""}${typeof v === "number" ? "text-align:right;" : ""}${ri - 1 === sel[0] && ci === sel[1] ? "outline:2px solid #1a73e8;outline-offset:-2px;" : ""}">${typeof v === "number" ? v.toLocaleString("en-IN") : esc(v)}</td>`).join("")}</tr>`).join("")}</table>`;
  return app;
}
