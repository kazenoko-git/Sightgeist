/* 10. Into the ending. The student's call ends and the ghost floats free of it; the frame pulls
 * back into a wall of every screen in the video (frames of the rendered scenes, build/tiles),
 * the ghost sweeps across them, they fall away, and it lands over the download call to action. */
const DUR = 10.0;
const N = 12, COLS = 4, ROWS = 3, TW = 340, TH = TW * H / W, GAP = 22;
const T = { free: .35, pull: 1.0, grid: 2.6, sweep: 2.4, away: 4.6, cta: 5.0 };
let tiles, ghost, mark, cta, title, plats, url, small, bg, eyes, now = { x: -3, y: -2 };
const slot = (i) => { const c = i % COLS, r = Math.floor(i / COLS);
  return [W / 2 + (c - (COLS - 1) / 2) * (TW + GAP), H / 2 + (r - (ROWS - 1) / 2) * (TH + GAP)]; };
const FIRST = 5;  // the tile the student's frame becomes (row 1, column 1)

scene({
  dur: DUR,
  cues: [
    { at: T.free - .05, file: "sfx/tone.wav", gain: -20 },
    { at: T.pull - .1, file: "sfx/swoosh_low.wav", gain: -12 },
    { at: T.sweep, file: "sfx/whoosh.wav", gain: -16 },
    { at: T.away - .1, file: "sfx/riser.wav", gain: -18 },
    { at: T.cta, file: "sfx/hit.wav", gain: -12 },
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
    title = h("div", { style: { position: "absolute", left: 0, right: 0, top: "395px", textAlign: "center", font: "800 64px 'Inter', sans-serif", color: "#f4f4f7", letterSpacing: "-1.5px" } });
    title.innerHTML = `Download <span style="color:#ff8a3d">Sightgeist</span>`;
    const icon = { mac: `<svg width="30" height="36" viewBox="0 0 14 17"><path fill="currentColor" d="M11.6 9c0-2 1.7-3 1.8-3.1-1-1.4-2.5-1.6-3-1.6-1.3-.1-2.5.8-3.1.8-.7 0-1.7-.8-2.7-.8C3.1 4.4 1.8 5.2 1.1 6.4c-1.5 2.6-.4 6.4 1 8.5.7 1 1.5 2.1 2.6 2.1 1 0 1.4-.7 2.7-.7 1.2 0 1.6.7 2.7.7 1.1 0 1.8-1 2.5-2 .8-1.1 1.1-2.2 1.1-2.3 0 0-2.1-.8-2.1-3.7zM9.6 3c.6-.7 1-1.6.9-2.6-.8 0-1.8.6-2.4 1.3-.5.6-1 1.6-.9 2.5.9.1 1.8-.5 2.4-1.2z"/></svg>`,
      win: `<svg width="32" height="32" viewBox="0 0 22 22"><rect width="10.4" height="10.4" fill="currentColor"/><rect x="11.6" width="10.4" height="10.4" fill="currentColor"/><rect y="11.6" width="10.4" height="10.4" fill="currentColor"/><rect x="11.6" y="11.6" width="10.4" height="10.4" fill="currentColor"/></svg>`,
      android: `<svg width="36" height="34" viewBox="0 0 24 22"><path fill="currentColor" d="M3 11a9 9 0 0 1 18 0zM7.6 7.5a1 1 0 1 0 0 .1zm8.8 0a1 1 0 1 0 0 .1z"/><path d="M6 3 4.2.8M18 3l1.8-2.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><rect x="3" y="12" width="18" height="2" rx="1" fill="currentColor" opacity=".0"/></svg>` };
    plats = [["mac", "macOS"], ["win", "Windows"], ["android", "Android"]].map(([k, n], i) => {
      const el = h("div", { style: { position: "absolute", top: "500px", left: W / 2 - 330 + i * 230 + "px", width: "200px", height: "74px", borderRadius: "37px",
        background: i === 1 ? "#ff8a3d" : "rgba(255,255,255,.08)", border: i === 1 ? "none" : "1px solid rgba(255,255,255,.16)", color: i === 1 ? "#1a0d03" : "#f0f0f4",
        display: "flex", alignItems: "center", justifyContent: "center", gap: "14px", font: "700 22px 'Inter', sans-serif" } });
      el.innerHTML = `${icon[k]}<span>${n}</span>`;
      cta.append(el); return el;
    });
    url = h("div", { text: "sightgeist.wingit.tech", style: { position: "absolute", left: 0, right: 0, top: "612px", textAlign: "center", font: "600 28px 'Inter', sans-serif", color: "#ff8a3d" } });
    small = h("div", { text: "Free during the beta", style: { position: "absolute", left: 0, right: 0, top: "656px", textAlign: "center", font: "500 18px 'Inter', sans-serif", color: "#8a8a96" } });
    cta.append(title, url, small);
    root.append(cta);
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
    const gp = track(t, [[0, [W / 2, 300]], [T.free, [W / 2, 300]], [T.pull + .3, [W / 2 - 40, 210]], [T.sweep, [slot(0)[0] - 80, slot(0)[1] - 30]],
      [T.sweep + 1.2, [slot(3)[0] + 60, slot(3)[1] + 40]], [T.away, [W / 2 + 80, H / 2 + 40]], [T.cta, [W / 2, 270]], [DUR, [W / 2, 262]]], SOFT);
    const bob = Math.sin(t * 2.4) * 6;
    ghost.style.opacity = p(t, T.free, T.free + .3);
    const lean = on(t, T.sweep, T.away) ? Math.sin((t - T.sweep) * 3) * 12 : 0;
    ghost.style.transform = `translate(${gp[0] - 75}px, ${gp[1] - 86 + bob}px) rotate(${lean}deg) scale(${lerp(.7, 1, p(t, T.free, T.pull + .5)) * (1 + .15 * Math.sin(Math.PI * p(t, T.away, T.cta)))})`;
    // eyes: on the tiles, then on you
    const look = t < T.cta ? [gp[0] + 200 * Math.cos(t * 2), gp[1] + 160] : [W / 2 + 260 * Math.sin((t - T.cta) * .9), 560];
    const dx = look[0] - gp[0], dy = look[1] - gp[1], d = Math.hypot(dx, dy) || 1, m = Math.min(3, d / 30);
    const want = { x: -3 + dx / d * m, y: -2 + dy / d * m };
    now = { x: now.x + (want.x - now.x) * .35, y: now.y + (want.y - now.y) * .35 };
    eyes.forEach((c, i) => { if ([1, 2, 3, 5, 6, 7].includes(i)) c.setAttribute("transform", `translate(${now.x.toFixed(2)} ${now.y.toFixed(2)})`); });
    // the call to action
    const ck = p(t, T.cta, T.cta + .5);
    title.style.opacity = eo(ck); title.style.transform = `translateY(${(1 - eo(ck)) * 24}px) scale(${1 + .2 * (1 - POP(ck))})`;
    title.style.filter = `blur(${(1 - ck) * 8}px)`;
    plats.forEach((el, i) => { const k = p(t, T.cta + .35 + i * .14, T.cta + .75 + i * .14); el.style.opacity = eo(k); el.style.transform = `translateY(${(1 - POP(k)) * 30}px) scale(${.85 + .15 * POP(k)})`; });
    url.style.opacity = eo(p(t, T.cta + .9, T.cta + 1.3));
    small.style.opacity = eo(p(t, T.cta + 1.1, T.cta + 1.5)) * .9;
    cta.style.opacity = 1 - p(t, DUR - .35, DUR);
    ghost.style.opacity = Math.min(+ghost.style.opacity, 1 - p(t, DUR - .35, DUR));
  },
});
