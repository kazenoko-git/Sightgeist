/* 10. The ending, one screen. The ghost lifts out of the student's call (from the very spot it sat
 * in her last frame, where student.js hides it); the frame pulls back into a wall of every screen
 * in the video (build/tiles), the ghost sweeps across them, they fall away, and it lands on the end
 * card: the name, what it does, the downloads, the site, "Free and open source", the credits. */
const DUR = 15.0;
const ORB = { x: 131.7 + 109.2 / 2, y: 215.7 + 126 / 2, s: 109.2 / 150 };   // the call's ghost in student.js's last frame
const N = 12, COLS = 4, ROWS = 3, TW = 340, TH = TW * H / W, GAP = 22;
const T = { free: .3, pull: .85, grid: 2.3, sweep: 2.1, away: 4.1, cta: 4.5 };
const ICON_H = 32;   // the Windows logo's height
let tiles, ghost, mark, cta, title, tagline, plats, url, small, credit, note, bg, eyes, now = { x: -3, y: -2 };
const slot = (i) => { const c = i % COLS, r = Math.floor(i / COLS);
  return [W / 2 + (c - (COLS - 1) / 2) * (TW + GAP), H / 2 + (r - (ROWS - 1) / 2) * (TH + GAP)]; };
const FIRST = 5;  // the tile the student's frame becomes (row 1, column 1)

scene({
  dur: DUR,
  cues: [
    { at: T.free - .05, file: "sfx/tone.wav", gain: -26 },
    { at: T.pull - .1, file: "sfx/swoosh_low.wav", gain: -18 },
    { at: T.sweep, file: "sfx/whoosh.wav", gain: -22 },
    { at: T.away - .1, file: "sfx/riser.wav", gain: -22 },
    { at: T.cta, file: "sfx/hit.wav", gain: -17 },
  ],
  build(root) {
    bg = h("div", { style: { position: "absolute", inset: 0, background: "radial-gradient(1000px 640px at 50% 45%, #171821, #050507)" } });
    root.append(bg);
    tiles = Array.from({ length: N }, (_, i) => {
      const el = h("div", { style: { position: "absolute", left: 0, top: 0, width: W + "px", height: H + "px", transformOrigin: "0 0", borderRadius: "18px", overflow: "hidden",
        boxShadow: "0 20px 60px rgba(0,0,0,.55)", background: `#111 url(/video/build/tiles/${i}.jpg) center/cover`, zIndex: i === FIRST ? 5 : 2 } });
      el.append(h("div", { class: "lit", style: { position: "absolute", inset: 0, borderRadius: "18px", boxShadow: "inset 0 0 0 10px #ff8a3d", opacity: 0 } }));
      root.append(el); return el;
    });
    cta = h("div", { style: { position: "absolute", inset: 0, zIndex: 20 } });
    title = h("div", { text: "Sightgeist", style: { position: "absolute", left: 0, right: 0, top: "318px", textAlign: "center", font: "800 66px 'Inter', sans-serif", color: "#f4f4f7", letterSpacing: "-1.5px" } });
    tagline = h("div", { text: "Sees your screen. Does the work. Speaks your language.", style: { position: "absolute", left: 0, right: 0, top: "404px", textAlign: "center", font: "400 26px 'Inter', sans-serif", color: "#b8b8c4" } });
    const icon = { mac: `<svg width="30" height="36" viewBox="0 0 14 17"><path fill="currentColor" d="M11.6 9c0-2 1.7-3 1.8-3.1-1-1.4-2.5-1.6-3-1.6-1.3-.1-2.5.8-3.1.8-.7 0-1.7-.8-2.7-.8C3.1 4.4 1.8 5.2 1.1 6.4c-1.5 2.6-.4 6.4 1 8.5.7 1 1.5 2.1 2.6 2.1 1 0 1.4-.7 2.7-.7 1.2 0 1.6.7 2.7.7 1.1 0 1.8-1 2.5-2 .8-1.1 1.1-2.2 1.1-2.3 0 0-2.1-.8-2.1-3.7zM9.6 3c.6-.7 1-1.6.9-2.6-.8 0-1.8.6-2.4 1.3-.5.6-1 1.6-.9 2.5.9.1 1.8-.5 2.4-1.2z"/></svg>`,
      win: `<svg width="32" height="32" viewBox="0 0 22 22"><rect width="10.4" height="10.4" fill="currentColor"/><rect x="11.6" width="10.4" height="10.4" fill="currentColor"/><rect y="11.6" width="10.4" height="10.4" fill="currentColor"/><rect x="11.6" y="11.6" width="10.4" height="10.4" fill="currentColor"/></svg>`,
      android: `<svg width="36" height="34" viewBox="0 0 24 22"><path fill="currentColor" d="M3 11a9 9 0 0 1 18 0zM7.6 7.5a1 1 0 1 0 0 .1zm8.8 0a1 1 0 1 0 0 .1z"/><path d="M6 3 4.2.8M18 3l1.8-2.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>` };
    plats = [["mac", "macOS"], ["win", "Windows"], ["android", "Android"]].map(([k, n], i) => {
      const el = h("div", { style: { position: "absolute", top: "470px", left: W / 2 - 330 + i * 230 + "px", width: "200px", height: "74px", borderRadius: "37px",
        background: i === 1 ? "#ff8a3d" : "rgba(255,255,255,.08)", border: i === 1 ? "none" : "1px solid rgba(255,255,255,.16)", color: i === 1 ? "#1a0d03" : "#f0f0f4",
        display: "flex", alignItems: "center", justifyContent: "center", gap: "14px", font: "700 22px 'Inter', sans-serif" } });
      el.innerHTML = `${icon[k]}<span>${n}</span>`;
      cta.append(el); el.dataset.k = k; return el;
    });
    url = h("div", { text: "sightgeist.wingit.tech", style: { position: "absolute", left: 0, right: 0, top: "574px", textAlign: "center", font: "600 28px 'Inter', sans-serif", color: "#ff8a3d" } });
    small = h("div", { text: "Free and open source", style: { position: "absolute", left: 0, right: 0, top: "618px", textAlign: "center", font: "500 19px 'Inter', sans-serif", color: "#a4a4b0" } });
    credit = h("div", { text: "Built with Sarvam AI · Voices: Sarvam AI", style: { position: "absolute", left: 0, right: 0, top: "740px", textAlign: "center", font: "400 18px 'Inter', sans-serif", color: "#8a8a96" } });
    note = h("div", { text: "Screens recreated. Every reply and action is Sightgeist's own.", style: { position: "absolute", left: 0, right: 0, top: "772px", textAlign: "center", font: "400 16px 'Inter', sans-serif", color: "#6c6c78" } });
    [title, tagline, url, small, credit, note].forEach((el) => { el.style.opacity = 0; });
    cta.append(title, tagline, url, small, credit, note);
    root.append(cta);
    // every glyph cropped to its own drawn shape (strokes included) and drawn ICON_H tall, so the three
    // look the same size and flex centres the shape itself, not its empty viewBox, on the button
    for (const el of plats) {
      const svg = el.querySelector("svg"), bb = svg.getBBox(), pad = el.dataset.k === "android" ? .7 : 0;
      const vb = [bb.x - pad, bb.y - pad, bb.width + 2 * pad, bb.height + pad];   // (the antennas' round caps reach up and out)
      svg.setAttribute("viewBox", vb.join(" "));
      svg.setAttribute("height", ICON_H); svg.setAttribute("width", (ICON_H * vb[2] / vb[3]).toFixed(2));
    }
    ghost = h("div", { style: { position: "absolute", left: 0, top: 0, width: "150px", height: "172px", zIndex: 30, filter: "drop-shadow(0 22px 40px rgba(0,0,0,.5)) drop-shadow(0 0 34px rgba(124,156,255,.35))" } });
    ghost.innerHTML = KIT.mark;
    mark = ghost.querySelector("svg"); mark.setAttribute("width", "150"); mark.setAttribute("height", "172");
    eyes = [...mark.querySelectorAll("circle")];
    root.append(ghost);
  },
  at(t) {
    // the tiles: the student's frame shrinks into its slot; the others arrive around it
    const pull = SOFT(p(t, T.pull, T.grid));
    const away = SOFT(p(t, T.away - .3, T.cta + .2));
    tiles.forEach((el, i) => {
      const [sx, sy] = slot(i), s = TW / W;
      let k = i === FIRST ? pull : SOFT(p(t, T.pull + .25 + (Math.abs(i - FIRST) * .06), T.grid + .25 + Math.abs(i - FIRST) * .06));
      const sc = lerp(i === FIRST ? 1 : s * .6, s, k) * (1 - away * .35);
      const x0 = i === FIRST ? 0 : sx - W * s * .3 + (i % COLS - 1.5) * 260, y0 = i === FIRST ? 0 : sy - H * s * .3 + (Math.floor(i / COLS) - 1) * 220;
      const x = lerp(x0, sx - W * s / 2, k), y = lerp(y0, sy - H * s / 2, k) + away * (120 + (i % 3) * 40);
      el.style.opacity = (i === FIRST ? 1 : k) * (1 - away);
      el.style.borderRadius = `${lerp(0, 18 / s, k)}px`;
      el.style.transform = `translate(${x}px, ${y}px) scale(${sc}) rotate(${away * ((i % 2) - .5) * 6}deg)`;
      el.style.filter = `blur(${away * 4}px) brightness(${1 - .25 * pull * (i === FIRST ? 0 : 1)})`;
      // a tile lights as the ghost passes over it
      const pass = T.sweep + (i % COLS) * .32 + Math.floor(i / COLS) * .1;
      el.querySelector(".lit").style.opacity = Math.max(0, 1 - Math.abs(t - pass - .25) * 3.2) * (1 - away);
    });
    // the ghost: out of the call, a loop over the wall, then down over the call to action
    const gp = track(t, [[0, [ORB.x, ORB.y]], [T.free, [ORB.x, ORB.y]], [T.pull + .3, [W / 2 - 300, 230]], [T.sweep, [slot(0)[0] - 80, slot(0)[1] - 30]],
      [T.sweep + 1.2, [slot(3)[0] + 60, slot(3)[1] + 40]], [T.away, [W / 2 + 80, H / 2 + 40]], [T.cta, [W / 2, 205]], [DUR, [W / 2, 200]]], SOFT);
    const bob = Math.sin(t * 2.4) * 6 * p(t, T.free, T.free + .6);
    ghost.style.opacity = 1;
    const lean = on(t, T.sweep, T.away) ? Math.sin((t - T.sweep) * 3) * 12 : 0;
    ghost.style.transform = `translate(${gp[0] - 75}px, ${gp[1] - 86 + bob}px) rotate(${lean}deg) scale(${lerp(ORB.s, 1, SOFT(p(t, T.free, T.pull + .5))) * lerp(1, .8, SOFT(p(t, T.away, T.cta))) * (1 + .15 * Math.sin(Math.PI * p(t, T.away, T.cta)))})`;
    // eyes: on the tiles; then on the end card it looks left, right, and at you
    const look = t < T.cta ? [gp[0] + 200 * Math.cos(t * 2), gp[1] + 160] : track(t, [[T.cta, [W / 2, 560]], [T.cta + 2.2, [W / 2, 560]], [T.cta + 2.8, [W / 2 - 420, 260]],
      [T.cta + 3.9, [W / 2 - 420, 260]], [T.cta + 4.6, [W / 2 + 420, 280]], [T.cta + 5.7, [W / 2 + 420, 280]], [T.cta + 6.3, [W / 2, 520]], [DUR, [W / 2, 520]]], SOFT);
    const dx = look[0] - gp[0], dy = look[1] - gp[1], d = Math.hypot(dx, dy) || 1, m = Math.min(3, d / 30);
    const want = { x: -3 + dx / d * m, y: -2 + dy / d * m };
    now = { x: now.x + (want.x - now.x) * .35, y: now.y + (want.y - now.y) * .35 };
    eyes.forEach((c, i) => { if ([1, 2, 3, 5, 6, 7].includes(i)) c.setAttribute("transform", `translate(${now.x.toFixed(2)} ${now.y.toFixed(2)})`); });
    // the call to action
    const ck = p(t, T.cta, T.cta + .5);
    title.style.opacity = eo(ck); title.style.transform = `translateY(${(1 - eo(ck)) * 24}px) scale(${1 + .2 * (1 - POP(ck))})`;
    title.style.filter = `blur(${(1 - ck) * 8}px)`;
    tagline.style.opacity = eo(p(t, T.cta + .3, T.cta + .7));
    plats.forEach((el, i) => { const k = p(t, T.cta + .55 + i * .14, T.cta + .95 + i * .14); el.style.opacity = eo(k); el.style.transform = `translateY(${(1 - POP(k)) * 30}px) scale(${.85 + .15 * POP(k)})`; });
    url.style.opacity = eo(p(t, T.cta + 1.1, T.cta + 1.5));
    small.style.opacity = eo(p(t, T.cta + 1.3, T.cta + 1.7));
    credit.style.opacity = eo(p(t, T.cta + 1.9, T.cta + 2.4));
    note.style.opacity = eo(p(t, T.cta + 2.1, T.cta + 2.6));
    cta.style.opacity = 1 - p(t, DUR - .6, DUR);
    ghost.style.opacity = 1 - p(t, DUR - .6, DUR);
  },
});
