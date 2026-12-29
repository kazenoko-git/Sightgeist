/* The second cut's kit, on top of lib.js: human mouse paths, Sightgeist's ghost cursor as the
 * overlay really moves it, notes with the app's math and colours, captions in each line's own
 * script with English underneath, a tighter Windows 11, a camera with parallax, and
 * transitions between people. */

/* ---------- curves ---------- */
/** CSS cubic-bezier(x1, y1, x2, y2) as a function of x in [0, 1] */
function bezier(x1, y1, x2, y2) {
  const X = (t) => 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3;
  const Y = (t) => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
  return (x) => {
    if (x <= 0) return 0; if (x >= 1) return 1;
    let lo = 0, hi = 1, t = x;
    for (let i = 0; i < 30; i++) { t = (lo + hi) / 2; if (X(t) < x) lo = t; else hi = t; }
    return Y(t);
  };
}
const GLIDE = bezier(.3, .8, .3, 1);        // overlay.css #cursor transition
const POP = bezier(.2, .9, .3, 1.2);        // overlay.css .card pop
const SOFT = bezier(.45, 0, .2, 1);
const minJerk = (u) => u * u * u * (10 - 15 * u + 6 * u * u);

/* ---------- the person's mouse: curved, uneven, overshoots and settles ---------- */
/**
 * keys: [[t, [x, y]], ...]: where the mouse is at each time; between two different points it
 * travels the whole interval. Each move bows a little to one side, starts quick and ends slow,
 * overshoots by a few pixels and settles. While still, it drifts by a pixel.
 */
function hand(t, keys, seed = 1) {
  if (t <= keys[0][0]) return drift(keys[0][1], t, seed);
  for (let i = 1; i < keys.length; i++) {
    const [t1, p1] = keys[i], [t0, p0] = keys[i - 1];
    if (t > t1) continue;
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], d = Math.hypot(dx, dy);
    if (d < 1) return drift(p1, t, seed + i);
    const u = p(t, t0, t1);
    const side = rnd(seed * 31 + i) < .5 ? -1 : 1;
    const bow = d * (.06 + .1 * rnd(seed * 17 + i)) * side;
    const nx = -dy / d, ny = dx / d;
    const over = Math.min(9, d * .035) * (.6 + .4 * rnd(seed + i * 3));
    const po = [p1[0] + dx / d * over, p1[1] + dy / d * over];
    const c = [(p0[0] + po[0]) / 2 + nx * bow, (p0[1] + po[1]) / 2 + ny * bow];
    const SPLIT = .82;
    if (u < SPLIT) {
      const s = minJerk(Math.pow(u / SPLIT, .8));
      const q = (a, b, cc) => (1 - s) ** 2 * a + 2 * (1 - s) * s * cc + s * s * b;
      return [q(p0[0], po[0], c[0]), q(p0[1], po[1], c[1])];
    }
    const s = eo((u - SPLIT) / (1 - SPLIT));
    return [lerp(po[0], p1[0], s), lerp(po[1], p1[1], s)];
  }
  return drift(keys[keys.length - 1][1], t, seed);
}
function drift(pt, t, seed) {
  return [pt[0] + Math.sin(t * .9 + seed) * .8, pt[1] + Math.sin(t * .7 + seed * 2) * .6];
}
/** a click: the button is down for ~90 ms at each time */
const clicking = (t, times) => times.some((c) => on(t, c, c + .09));

/* ---------- Sightgeist's cursor, driven like overlay.ts moveCursor ---------- */
/**
 * events: [[t, {x, y, label, click}]] exactly as the core emits "cursor": with x/y it glides
 * there (.35 s, cubic-bezier(.3,.8,.3,1)) leaning -10° until it arrives; click ripples 350 ms
 * later; it hides 4 s after the last event (or at `hideAt`).
 */
function ghostCursor(ov, t, events, { hideAt = null, start = [W / 2, H - 140] } = {}) {
  let pos = start, from = start, moveAt = -99, label = "", clickAt = -99, last = -99, shown = false;
  for (const [et, e] of events) {
    if (et > t) break;
    last = et; shown = true;
    if (e.x != null) {
      const k0 = GLIDE(p(et, moveAt, moveAt + .35));
      from = [lerp(from[0], pos[0], k0), lerp(from[1], pos[1], k0)];
      pos = [e.x, e.y]; moveAt = et;
    }
    label = e.label ?? label;
    if (e.click) clickAt = et + .35;
  }
  const k = GLIDE(p(t, moveAt, moveAt + .35));
  const x = lerp(from[0], pos[0], k), y = lerp(from[1], pos[1], k);
  const end = hideAt != null ? hideAt : last + 4;
  const c = ov.cursorEl;
  c.hidden = false;
  c.style.opacity = shown && events.length ? Math.min(p(t, events[0][0], events[0][0] + .3), 1 - p(t, end, end + .3)) : 0;
  c.style.transform = `translate(${x}px, ${y}px)`;
  const sp = c.querySelector("span");
  if (sp.textContent !== label) sp.textContent = label;
  sp.style.display = label ? "" : "none";
  c.querySelector("svg").style.rotate = on(t, moveAt, moveAt + .35) ? `${-10 * Math.sin(Math.PI * p(t, moveAt, moveAt + .35))}deg` : "0deg";
  c.classList.toggle("press", on(t, clickAt, clickAt + .5));
  return [x, y];
}

/* ---------- notes: the app's markdown (app/src/md.ts) with KaTeX and colours ---------- */
function md(text) {
  const math = [];
  const stash = (html) => `\u0000${math.push(html) - 1}\u0000`;
  const tex = (src, display) => window.katex ? katex.renderToString(src, { displayMode: display, throwOnError: false, output: "html", strict: "ignore" }) : esc(src);
  let src = String(text)
    .replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (_, a, b) => `\n${stash(`<div class="math">${tex(a ?? b, true)}</div>`)}\n`)
    .replace(/\\\(([\s\S]+?)\\\)|(?<![\\$\w])\$([^\s$](?:[^$\n]*[^\s$])?)\$(?!\d)/g, (_, a, b) => stash(tex(a ?? b, false)));
  const inline = (l) => esc(l)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<i>$2</i>")
    .replace(/\[([^\]]+)\]\{(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20})\}/g, '<span style="color:$2">$1</span>')
    .replace(/==([^=]+)==/g, "<mark>$1</mark>");
  let html = "", list = false;
  for (const line of src.split("\n")) {
    const item = /^\s*[-•]\s+(.*)/.exec(line);
    if (item) { if (!list) { html += "<ul>"; list = true; } html += `<li>${inline(item[1])}</li>`; continue; }
    if (list) { html += "</ul>"; list = false; }
    if (!line.trim()) continue;
    html += /^\u0000\d+\u0000$/.test(line.trim()) ? line.trim() : `<p>${inline(line)}</p>`;
  }
  html += list ? "</ul>" : "";
  return html.replace(/\u0000(\d+)\u0000/g, (_, i) => math[+i]);
}
/** a note placed the way overlay.ts placeFree does (wanted spot, else the nearest free one) */
Overlay.prototype.place = function (id, text, { x, y, avoid = [] } = {}) {
  let el = this.notes.get(id);
  if (el) return el;
  if (!this.root.querySelector("link[data-katex]")) {
    this.root.prepend(h("link", { rel: "stylesheet", href: "/app/node_modules/katex/dist/katex.min.css", "data-katex": "" }));
    this.root.append(h("style", { text: ".card:has(.katex) { max-width: min(640px, 60vw); } .math { margin: 6px 0; } .math .katex-display { margin: 0; }" }));
  }
  el = h("div", { class: "card note hit" + (text.length > 180 ? " long" : "") });
  el.append(h("div", { class: "content", html: md(text) }));
  this.canvas.append(el);
  this.notes.set(id, el);
  const w = el.offsetWidth, hh = el.offsetHeight, GAP = 14;
  const others = [...this.notes.values()].filter((o) => o !== el)
    .map((o) => ({ x: o.offsetLeft, y: o.offsetTop, w: o.offsetWidth, h: o.offsetHeight })).concat(avoid);
  const hit = (a, b) => a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;
  const cx = (v) => Math.max(8, Math.min(v, W - w - 8)), cy = (v) => Math.max(8, Math.min(v, H - hh - 8));
  const wx = x ?? (W - w - 40), wy = y ?? 120;
  let at = [cx(wx), cy(wy)];
  const cols = [0]; for (let i = 1; i < 12; i++) cols.push(-i * Math.max(40, w / 2), i * Math.max(40, w / 2));
  outer: for (const dx of cols) {
    for (const sy of [cy(wy), 8]) for (let yy = sy; yy + hh <= H - 8; yy += 12) {
      const b = { x: cx(wx + dx), y: yy, w, h: hh };
      if (!others.some((o) => hit(b, o))) { at = [b.x, b.y]; break outer; }
    }
  }
  Object.assign(el.style, { left: at[0] + "px", top: at[1] + "px" });
  return el;
};
/** show/hide a note at t: pops in (the app's pop) and fades out (.out: .3 s) */
Overlay.prototype.vis = function (id, t, a, b = 1e9) {
  const el = this.notes.get(id);
  if (!el) return;
  const k = p(t, a, a + .22), out = p(t, b, b + .3);
  el.style.display = t >= a && t < b + .3 ? "" : "none";
  el.style.animation = "none";
  el.style.opacity = Math.min(k * 1.4, 1) * (1 - out);
  el.style.transform = `scale(${t < b ? .92 + .08 * POP(k) : 1 - .04 * out})`;
};

/* ---------- captions: the line in its own script, the English small underneath ---------- */
function captions(root, { bottom = 69, x = W / 2, maxW = 1300 } = {}) {
  // no box: each letter has a soft dark outline and shadow; Sightgeist's lines are orange, people's white
  const el = h("div", { class: "sg-cap", style: { position: "absolute", left: x + "px", bottom: bottom + "px", transform: "translateX(-50%)", zIndex: 95,
    width: "max-content", maxWidth: maxW + "px", textAlign: "center", pointerEvents: "none" } });
  const main = h("div", { style: { font: "700 31px/1.3 'Inter', -apple-system, 'Kohinoor Devanagari', 'Tamil Sangam MN', 'Kohinoor Bangla', sans-serif", color: "#fff",
    textShadow: "0 0 2px rgba(0,0,0,.95), 0 0 2px rgba(0,0,0,.95), 0 0 3px rgba(0,0,0,.8), 0 2px 8px rgba(0,0,0,.6)" } });
  const en = h("div", { style: { font: "600 16px/1.3 'Inter', -apple-system, sans-serif", color: "#d6d6dc", marginTop: "3px", letterSpacing: ".01em",
    textShadow: "0 0 2px rgba(0,0,0,.95), 0 0 2px rgba(0,0,0,.9), 0 2px 6px rgba(0,0,0,.6)" } });
  el.append(main, en); root.append(el);
  const log = (window.__caps = window.__caps || []);
  let logged = false;
  return (t, list) => {
    if (!logged) { logged = true; for (const c of list) log.push({ a: c[0], b: c[1], text: c[2], en: c[3] || "", sg: c[4] === "sg" }); }
    const s = list.find(([a, b]) => t >= a && t < b);
    el.style.opacity = s ? Math.min(1, p(t, s[0], s[0] + .12), 1 - p(t, s[1] - .15, s[1])) : 0;
    if (!s) return;
    if (main.textContent !== s[2]) main.textContent = s[2];
    main.style.color = s[4] === "sg" ? "#ffa463" : "#fff";
    const e = s[3] || "";
    if (en.textContent !== e) en.textContent = e;
    en.style.display = e ? "" : "none";
    el.style.transform = `translateX(-50%) translateY(${(1 - eo(p(t, s[0], s[0] + .2))) * 6}px)`;
  };
}
/** a person's voiced line as a caption entry */
const said = (v, at, extra = .35) => [at, at + v.dur + extra, v.text, v.english];

/* ---------- name cards that slide in ---------- */
function tag(root, name, place, lang, { x = 44, y = 70, dark = true } = {}) {
  const el = h("div", { style: { position: "absolute", left: x + "px", top: y + "px", zIndex: 96, display: "flex", alignItems: "center", gap: "12px",
    padding: "11px 20px 11px 16px", borderRadius: "16px", background: dark ? "rgba(12,12,16,.74)" : "rgba(255,255,255,.86)", color: dark ? "#fff" : "#111",
    backdropFilter: "blur(20px)", boxShadow: "0 10px 30px rgba(0,0,0,.25)", font: "600 24px 'Inter', -apple-system, sans-serif", overflow: "hidden" } });
  el.innerHTML = `<i style="width:4px;align-self:stretch;border-radius:2px;background:#ff8a3d"></i><span>${esc(name)}</span><span style="opacity:.4">·</span><span style="font-weight:500;opacity:.78">${esc(place)}</span><span style="opacity:.4">·</span><span style="font-weight:600;color:#ff8a3d">${esc(lang)}</span>`;
  root.append(el);
  return (t, a, b) => {
    const k = eo(p(t, a, a + .45)), o = p(t, b - .3, b);
    el.style.opacity = Math.min(k * 1.5, 1) * (1 - o);
    el.style.clipPath = `inset(0 ${(1 - k) * 100}% 0 0 round 16px)`;
    el.style.transform = `translateX(${(1 - k) * -24 + o * -12}px)`;
  };
}

/* ---------- camera with parallax ---------- */
/** keys [[t, [scale, cx, cy, rot?]]]; layers [[el, depth]]: depth 1 = with the camera, 0.3 = far behind */
function cam2(t, keys, layers, f = SOFT) {
  const [s, cx, cy, r = 0] = track(t, keys, f);
  for (const [el, d] of layers) {
    const sd = 1 + (s - 1) * d;
    const fx = W / 2 + (cx - W / 2) * d, fy = H / 2 + (cy - H / 2) * d;
    let tx = W / 2 - fx * sd, ty = H / 2 - fy * sd;
    // never show past the layer's edges when it's zoomed in
    if (sd >= 1) { tx = Math.min(0, Math.max(W - W * sd, tx)); ty = Math.min(0, Math.max(H - H * sd, ty)); }
    el.style.transformOrigin = "0 0";
    el.style.transform = `translate(${tx}px, ${ty}px) scale(${sd})` + (r ? ` rotate(${r * d}deg)` : "");
  }
  return [s, cx, cy];
}

/* ---------- Windows 11, closer to refs/win-* ---------- */
const WFONT = "'Inter', 'Segoe UI Variable', 'Segoe UI', -apple-system, sans-serif";
const WIN11 = `<svg width="22" height="22" viewBox="0 0 22 22"><defs><linearGradient id="wl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#52b9ff"/><stop offset="1" stop-color="#0a64d8"/></linearGradient></defs>
  <rect x="0" y="0" width="10.4" height="10.4" rx="1" fill="url(#wl)"/><rect x="11.6" y="0" width="10.4" height="10.4" rx="1" fill="url(#wl)"/><rect x="0" y="11.6" width="10.4" height="10.4" rx="1" fill="url(#wl)"/><rect x="11.6" y="11.6" width="10.4" height="10.4" rx="1" fill="url(#wl)"/></svg>`;
const TB_ICONS = {
  taskview: `<svg width="22" height="22" viewBox="0 0 22 22"><rect x="2" y="5" width="12" height="11" rx="2" fill="#cfd6e4"/><rect x="8" y="2" width="12" height="11" rx="2" fill="#7d8ba6" opacity=".9"/></svg>`,
  files: `<svg width="24" height="22" viewBox="0 0 24 22"><path d="M1 4a2 2 0 0 1 2-2h6l2 2.4h10a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2z" fill="#e8a923"/><path d="M1 8h22v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2z" fill="#ffcf4a"/></svg>`,
  browser: `<svg width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10.5" fill="#3b82f6"/><path d="M12 1.5a10.5 10.5 0 0 1 9.4 5.8H12a4.7 4.7 0 0 0-4.5 3.3L4.3 5A10.5 10.5 0 0 1 12 1.5z" fill="#60a5fa"/><circle cx="12" cy="12" r="4.4" fill="#fff"/><circle cx="12" cy="12" r="3.2" fill="#2563eb"/></svg>`,
  store: `<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 7h16l-1 12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" fill="#4f6bed"/><path d="M7 7V5a4 4 0 0 1 8 0v2" fill="none" stroke="#9fb0ff" stroke-width="1.8"/></svg>`,
  mail: `<svg width="24" height="18" viewBox="0 0 24 18"><rect x="1" y="1" width="22" height="16" rx="2.5" fill="#1a73e8"/><path d="M2.5 3l9.5 7 9.5-7" fill="none" stroke="#fff" stroke-width="1.7"/></svg>`,
  notes: `<svg width="20" height="22" viewBox="0 0 20 22"><rect x="2" y="1" width="16" height="20" rx="2" fill="#ffd54f"/><path d="M5 7h10M5 11h10M5 15h6" stroke="#8d6e00" stroke-width="1.5"/></svg>`,
  sightgeist: `<img src="/app/src-tauri/icons/64x64.png" width="24" height="24" style="display:block">`,
};
function taskbar11({ dark = true, time = "2:31 PM", date = "29-12-2026", apps = ["taskview", "files", "browser", "store"], running = [], active = null, weather = "24°C", sky = "Haze" } = {}) {
  const fg = dark ? "#fff" : "#1b1b1b";
  const bar = h("div", { class: "win-taskbar", style: { position: "absolute", left: 0, bottom: 0, width: W + "px", height: "48px", zIndex: 40,
    background: dark ? "#202024" : "#eceef2",   // solid: a backdrop-filter inside a filtered or transformed layer drops out on some frames
    borderTop: dark ? "1px solid rgba(255,255,255,.07)" : "1px solid rgba(0,0,0,.07)", font: `12px ${WFONT}`, color: fg } });
  const left = h("div", { style: { position: "absolute", left: "10px", top: 0, height: "48px", display: "flex", alignItems: "center", gap: "8px" } });
  left.innerHTML = `<svg width="26" height="20" viewBox="0 0 26 20"><circle cx="17" cy="7" r="5" fill="#ffc83d"/><path d="M6 18a5 5 0 0 1 .6-9.9A6.5 6.5 0 0 1 19 9.5a4.3 4.3 0 0 1 .4 8.5z" fill="${dark ? "#d7dde8" : "#9aa6b8"}"/></svg>
    <div style="line-height:1.25"><div style="font-weight:600">${weather}</div><div style="opacity:.72">${sky}</div></div>`;
  const mid = h("div", { class: "tb-mid", style: { position: "absolute", left: "50%", top: "4px", transform: "translateX(-50%)", display: "flex", gap: "2px", alignItems: "center", height: "40px" } });
  const slot = (inner, name) => {
    const s = h("div", { class: "tb-slot", "data-app": name, html: inner, style: { width: "40px", height: "40px", borderRadius: "5px", display: "grid", placeItems: "center", position: "relative" } });
    s.append(h("i", { class: "pip", style: { position: "absolute", bottom: "1px", left: "50%", height: "3px", borderRadius: "2px", transform: "translateX(-50%)" } }));
    return s;
  };
  mid.append(slot(WIN11, "start"));
  mid.append(h("div", { class: "tb-search", html: `${ICON.search}<span style="margin-left:9px;opacity:.75;font-size:13px">Search</span>`,
    style: { height: "34px", width: "214px", borderRadius: "17px", display: "flex", alignItems: "center", padding: "0 14px", margin: "0 6px",
      background: dark ? "rgba(255,255,255,.065)" : "rgba(255,255,255,.75)", border: dark ? "1px solid rgba(255,255,255,.07)" : "1px solid rgba(0,0,0,.06)" } }));
  for (const a of apps) mid.append(slot(TB_ICONS[a] || "", a));
  bar.append(left, mid);
  const tray = h("div", { style: { position: "absolute", right: "8px", top: 0, height: "48px", display: "flex", alignItems: "center", gap: "10px" } });
  tray.innerHTML = `<svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 8l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>
    <span style="display:flex;gap:11px;align-items:center;padding:0 6px">${ICON.wifi}<svg width="16" height="14" viewBox="0 0 16 14"><path d="M1 5h3l4-4v12L4 9H1z" fill="currentColor"/><path d="M11 4a4 4 0 0 1 0 6M13 2a7 7 0 0 1 0 10" stroke="currentColor" fill="none" stroke-width="1.2"/></svg>
    <svg width="24" height="12" viewBox="0 0 24 12"><rect x=".5" y=".5" width="20" height="11" rx="2.5" fill="none" stroke="currentColor"/><rect x="2" y="2" width="13" height="8" rx="1.3" fill="currentColor"/><rect x="21.5" y="4" width="1.8" height="4" rx=".8" fill="currentColor"/></svg></span>
    <span class="clock" style="text-align:right;line-height:1.36;font-variant-numeric:tabular-nums;padding-right:4px"><div class="tm">${time}</div><div>${date}</div></span>
    <svg width="16" height="16" viewBox="0 0 16 16"><path d="M8 1.5a4 4 0 0 0-4 4V9l-1.5 2.5h11L12 9V5.5a4 4 0 0 0-4-4zM6.3 13a1.8 1.8 0 0 0 3.4 0" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>`;
  bar.append(tray);
  bar.clock = tray.querySelector(".tm");
  bar.state = (run = [], act = null, hover = null) => {
    const key = JSON.stringify([run, act, hover]);
    if (bar._k === key) return; bar._k = key;
    for (const s of mid.querySelectorAll(".tb-slot")) {
      const n = s.dataset.app, r = run.includes(n), a = n === act;
      s.style.background = a ? (dark ? "rgba(255,255,255,.08)" : "rgba(255,255,255,.7)") : n === hover ? (dark ? "rgba(255,255,255,.05)" : "rgba(255,255,255,.5)") : "transparent";
      const pip = s.querySelector(".pip");
      pip.style.width = a ? "16px" : r ? "6px" : "0";
      pip.style.background = a ? (dark ? "#4cc2ff" : "#005fb8") : (dark ? "#9aa0a6" : "#6b6b6b");
    }
  };
  /** the centre of an app's slot, in the taskbar's own screen (needs to be in the DOM) */
  bar.slotAt = (name) => {
    const el = mid.querySelector(`[data-app="${name}"]`);
    return [W / 2 - mid.offsetWidth / 2 + el.offsetLeft + 20, H - 24];
  };
  bar.state(running, active);
  return bar;
}
/** Chrome on Windows 11: tabs in the title bar, caption buttons, a rounded omnibox */
function chrome11({ x = 0, y = 0, w = W, hh = H - 48, tabs = [{ title: "New Tab" }], active = 0, url = "", dark = true, maximized = true } = {}) {
  const c = dark ? { strip: "#1f1f1f", tab: "#3c3c3c", text: "#e3e3e3", bar: "#3c3c3c", omni: "#282828", dim: "#a8a8a8" }
                 : { strip: "#e8ebf0", tab: "#fff", text: "#1f1f1f", bar: "#fff", omni: "#eef1f6", dim: "#5f6368" };
  const win = h("div", { class: "chrome11", style: { position: "absolute", left: x + "px", top: y + "px", width: w + "px", height: hh + "px",
    borderRadius: maximized ? 0 : "8px", overflow: "hidden", background: c.bar, display: "flex", flexDirection: "column", zIndex: 10,
    boxShadow: maximized ? "none" : "0 0 0 1px rgba(255,255,255,.08), 0 24px 60px rgba(0,0,0,.5)", font: `13px ${WFONT}`, color: c.text } });
  const strip = h("div", { style: { height: "41px", background: c.strip, display: "flex", alignItems: "flex-end", padding: "0 150px 0 8px", position: "relative", flex: "none", gap: "1px" } });
  const tabEls = tabs.map((tb) => {
    const tab = h("div", { class: "tab11", style: { height: "33px", width: "236px", flex: "none", padding: "0 10px 0 12px", display: "flex", alignItems: "center", gap: "9px",
      borderRadius: "9px 9px 0 0", fontSize: "12px", whiteSpace: "nowrap", overflow: "hidden", position: "relative" } });
    tab.innerHTML = `${tb.icon || favicon(tb.color || "#8ab4f8", tb.letter || "")}<span class="tt" style="flex:1;overflow:hidden;text-overflow:ellipsis">${esc(tb.title)}</span>
      <svg width="9" height="9" viewBox="0 0 10 10" style="opacity:.75"><path d="M1 1l8 8M9 1 1 9" stroke="currentColor" stroke-width="1.3"/></svg>`;
    strip.append(tab);
    return tab;
  });
  strip.append(h("div", { html: `<svg width="12" height="12" viewBox="0 0 12 12"><path d="M6 1v10M1 6h10" stroke="${c.dim}" stroke-width="1.3"/></svg>`,
    style: { width: "30px", height: "30px", display: "grid", placeItems: "center", marginBottom: "2px" } }));
  strip.append(winControls(c.text, 41));
  const tool = h("div", { style: { height: "44px", display: "flex", alignItems: "center", gap: "16px", padding: "0 14px", background: c.bar, flex: "none", color: c.dim } });
  tool.innerHTML = `<svg width="16" height="16" viewBox="0 0 16 16"><path d="M13 8H3m4-4L3 8l4 4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
    <svg width="16" height="16" viewBox="0 0 16 16" style="opacity:.45"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
    <svg width="16" height="16" viewBox="0 0 16 16"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5V5h-2.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
  const omni = h("div", { class: "omni", style: { flex: 1, height: "34px", borderRadius: "17px", background: c.omni, display: "flex", alignItems: "center",
    gap: "10px", padding: "0 16px", color: c.text, fontSize: "14px" } });
  omni.innerHTML = `<svg width="14" height="14" viewBox="0 0 14 14" style="flex:none;color:${c.dim}"><path d="M2 4h10M2 7h10M2 10h10" stroke="currentColor" stroke-width="1.3"/></svg><span class="url"></span><span class="caret" style="width:1.5px;height:17px;background:${c.text};margin-left:-9px"></span><span class="hint" style="color:${c.dim}"></span>`;
  tool.append(omni);
  tool.append(h("div", { class: "dlbtn", html: `<svg width="16" height="16" viewBox="0 0 16 16"><path d="M8 2v8m-3.5-3.5L8 10l3.5-3.5M3 13h10" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`, style: { display: "grid", placeItems: "center", width: "30px", height: "30px", borderRadius: "50%" } }));
  tool.append(h("div", { html: `<svg width="4" height="16" viewBox="0 0 4 16"><circle cx="2" cy="2" r="1.5" fill="currentColor"/><circle cx="2" cy="8" r="1.5" fill="currentColor"/><circle cx="2" cy="14" r="1.5" fill="currentColor"/></svg>` }));
  const body = h("div", { class: "body", style: { flex: "none", height: hh - 85 + "px", position: "relative", overflow: "hidden", background: dark ? "#1f1f1f" : "#fff" } });
  win.append(strip, tool, body);
  Object.assign(win, { body, omni, url: omni.querySelector(".url"), caret: omni.querySelector(".caret"), hint: omni.querySelector(".hint"), tabEls, dl: tool.querySelector(".dlbtn") });
  win.select = (i) => { if (win._sel === i) return; win._sel = i; tabEls.forEach((tb, k) => { tb.style.background = k === i ? c.tab : "transparent"; tb.style.color = k === i ? c.text : c.dim; }); };
  win.select(active);
  win.typeUrl = (s, caret = false, focus = false) => {
    if (win.url.textContent !== s) win.url.textContent = s;
    win.caret.style.display = caret ? "" : "none";
    omni.style.boxShadow = focus ? `inset 0 0 0 2px ${dark ? "#a8c7fa" : "#0b57d0"}` : "none";
    omni.style.background = focus ? (dark ? "#1f1f1f" : "#fff") : c.omni;
  };
  win.typeUrl(url);
  win.tabAt = (i) => [x + 8 + i * 237 + 118, y + 25];
  win.omniAt = () => [x + 200, y + 41 + 22];
  win.top = y + 85;  // where the page starts
  return win;
}

/* ---------- transitions between people ---------- */
/** a soft wipe: `next` is revealed right→left across [a, b], a glowing bar on the edge */
function wipe(next, bar, t, a, b) {
  const k = SOFT(p(t, a, b));
  next.style.display = t >= a ? "" : "none";
  next.style.clipPath = t >= b ? "none" : `inset(0 0 0 ${(1 - k) * 100}%)`;
  bar.style.display = on(t, a, b) ? "" : "none";
  bar.style.left = (1 - k) * W - 3 + "px";
}
function wipeBar(root) {
  const b = h("div", { style: { position: "absolute", top: 0, bottom: 0, width: "6px", zIndex: 150, display: "none",
    background: "linear-gradient(90deg, transparent, #ffd2b0, #ff8a3d, transparent)", boxShadow: "0 0 40px 12px rgba(255,138,61,.55)" } });
  root.append(b);
  return b;
}
/** the ghost flies across; `next` opens behind it as a circle that grows from its path */
function ghostFly(next, ghostEl, t, a, b, from = [-140, H * .7], to = [W + 140, H * .3]) {
  const k = SOFT(p(t, a, b));
  const x = lerp(from[0], to[0], k), y = lerp(from[1], to[1], k) - Math.sin(Math.PI * k) * 70;
  ghostEl.style.display = on(t, a, b + .05) ? "" : "none";
  ghostEl.style.transform = `translate(${x - 60}px, ${y - 70}px) rotate(${-14 + 28 * k}deg) scale(${1 + .25 * Math.sin(Math.PI * k)})`;
  next.style.display = t >= a + .04 ? "" : "none";
  const r = Math.max(0, (k - .08) / .92) * 1900;
  next.style.clipPath = t >= b ? "none" : `circle(${r}px at ${x}px ${y}px)`;
}
function ghostSprite(root, size = 120) {
  const g = h("div", { html: KIT.mark, style: { position: "absolute", left: 0, top: 0, width: size + "px", height: size * 1.15 + "px", zIndex: 160, display: "none",
    filter: "drop-shadow(0 20px 40px rgba(0,0,0,.45)) drop-shadow(0 0 30px rgba(124,156,255,.4))" } });
  const s = g.querySelector("svg"); s.setAttribute("width", size); s.setAttribute("height", size * 1.15);
  root.append(g);
  return g;
}
/** a white flash that peaks at `at` (for match cuts) */
function flash(root) {
  const f = h("div", { style: { position: "absolute", inset: 0, zIndex: 150, background: "#fff", opacity: 0, pointerEvents: "none" } });
  root.append(f);
  return (t, at, d = .18) => { f.style.opacity = (Math.max(0, 1 - Math.abs(t - at) / d) * .55).toFixed(3); };
}
/** a vignette over the frame */
function vignette(root, v = .35) {
  root.append(h("div", { style: { position: "absolute", inset: 0, zIndex: 190, pointerEvents: "none",
    background: `radial-gradient(130% 95% at 50% 50%, transparent 62%, rgba(0,0,0,${v}) 100%)` } }));
}
