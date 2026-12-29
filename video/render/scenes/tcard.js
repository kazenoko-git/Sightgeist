/* The trailer's last two beats, one scene: over the calm wall of Sightgeist screens (its last frame,
 * build/trailer/wall-end*.jpg) the owner's line in a large editorial serif, then the end card: the
 * ghost, the name, what it does, the downloads, the site, "Free and open source", the credits.
 * The same file renders the vertical version as tcard_v (a link to this one), laid out for 1080x1920. */
const VERT = new URLSearchParams(location.search).get("scene").endsWith("_v");
const SW = VERT ? 864 : W, SH = VERT ? 1536 : H;
const SERIF = "'Didot', 'Bodoni 72', 'Playfair Display', 'New York', Georgia, serif";
const T = { line: .25, end: 3.5 };
const DUR = 8.6;
let R0, wall, dark, lines, g, mark, eyes, name, tagline, plats, url, free, credit, note, now = { x: -3, y: -2 };

scene({
  dur: DUR,
  cues: [{ at: T.end + .05, file: "sfx/resolve.wav", gain: -9 }],
  build(root) {
    if (VERT) for (const el of [document.documentElement, document.body]) { el.style.width = SW + "px"; el.style.height = SH + "px"; }
    R0 = root; root.style.width = SW + "px"; root.style.height = SH + "px"; root.style.background = "#000";
    wall = h("img", { src: `/video/build/trailer/wall-end${VERT ? "-v" : ""}.jpg`, style: { position: "absolute", left: 0, top: 0, width: SW + "px", height: SH + "px", objectFit: "cover" } });
    dark = h("div", { style: { position: "absolute", inset: 0, background: "radial-gradient(1000px 700px at 50% 45%, #1c1410, #070505)", opacity: 0 } });
    root.append(wall, dark);
    const L = VERT ? [["It can do", "all those,"], ["without", "a sweat,"], ["any", "language."]] : [["It can do all those,"], ["without a sweat,"], ["any language."]];
    const fs = VERT ? 92 : 84;
    lines = L.map((parts, i) => {
      const el = h("div", { html: parts.map(esc).join("<br>"), style: { position: "absolute", left: 0, right: 0, textAlign: "center", opacity: 0,
        top: (VERT ? 330 + i * 250 : 190 + i * 150) + "px", font: `${i === 2 ? "italic " : ""}400 ${fs}px/1.08 ${SERIF}`, color: i === 2 ? "#ffa463" : "#f6f1ea", letterSpacing: "-.5px",
        textShadow: "0 4px 30px rgba(0,0,0,.6)" } });
      root.append(el); return el;
    });
    // the end card
    const gy = VERT ? 360 : 120, gs = VERT ? 1.5 : 1;
    g = h("div", { style: { position: "absolute", left: SW / 2 - 70 * gs + "px", top: gy + "px", width: 140 * gs + "px", height: 162 * gs + "px", opacity: 0 } });
    g.innerHTML = KIT.mark;
    mark = g.querySelector("svg"); mark.setAttribute("width", 140 * gs); mark.setAttribute("height", 162 * gs);
    mark.style.filter = "drop-shadow(0 18px 40px rgba(255,138,61,.18))";
    eyes = [...mark.querySelectorAll("circle")];
    root.append(g);
    const txt = (text, top, css) => { const el = h("div", { text, style: { position: "absolute", left: "40px", right: "40px", top: top + "px", textAlign: "center", opacity: 0, ...css } }); root.append(el); return el; };
    const y0 = VERT ? 640 : 300;
    name = txt("Sightgeist", y0, { font: `400 ${VERT ? 108 : 92}px/1 ${SERIF}`, color: "#f6f1ea", letterSpacing: "-1px" });
    tagline = txt("Sees your screen. Does the work. Speaks your language.", y0 + (VERT ? 140 : 112), { font: `italic 400 ${VERT ? 34 : 28}px/1.3 ${SERIF}`, color: "#cfc6bc" });
    const icon = { mac: `<svg width="26" height="31" viewBox="0 0 14 17"><path fill="currentColor" d="M11.6 9c0-2 1.7-3 1.8-3.1-1-1.4-2.5-1.6-3-1.6-1.3-.1-2.5.8-3.1.8-.7 0-1.7-.8-2.7-.8C3.1 4.4 1.8 5.2 1.1 6.4c-1.5 2.6-.4 6.4 1 8.5.7 1 1.5 2.1 2.6 2.1 1 0 1.4-.7 2.7-.7 1.2 0 1.6.7 2.7.7 1.1 0 1.8-1 2.5-2 .8-1.1 1.1-2.2 1.1-2.3 0 0-2.1-.8-2.1-3.7zM9.6 3c.6-.7 1-1.6.9-2.6-.8 0-1.8.6-2.4 1.3-.5.6-1 1.6-.9 2.5.9.1 1.8-.5 2.4-1.2z"/></svg>`,
      win: `<svg width="26" height="26" viewBox="0 0 22 22"><rect width="10.4" height="10.4" fill="currentColor"/><rect x="11.6" width="10.4" height="10.4" fill="currentColor"/><rect y="11.6" width="10.4" height="10.4" fill="currentColor"/><rect x="11.6" y="11.6" width="10.4" height="10.4" fill="currentColor"/></svg>`,
      android: `<svg width="30" height="28" viewBox="0 0 24 22"><path fill="currentColor" d="M3 11a9 9 0 0 1 18 0zM7.6 7.5a1 1 0 1 0 0 .1zm8.8 0a1 1 0 1 0 0 .1z"/><path d="M6 3 4.2.8M18 3l1.8-2.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>` };
    const bw = VERT ? 250 : 190, bh = VERT ? 76 : 64, by = y0 + (VERT ? 240 : 182);
    plats = [["mac", "macOS"], ["win", "Windows"], ["android", "Android"]].map(([k, n], i) => {
      const el = h("div", { html: `${icon[k]}<span>${n}</span>`, style: { position: "absolute", opacity: 0,
        left: (VERT ? SW / 2 - bw / 2 : SW / 2 - 1.5 * bw - 20 + i * (bw + 20)) + "px", top: (VERT ? by + i * (bh + 18) : by) + "px", width: bw + "px", height: bh + "px", borderRadius: bh / 2 + "px",
        background: i === 1 ? "#ff8a3d" : "rgba(255,255,255,.07)", border: i === 1 ? "none" : "1px solid rgba(255,255,255,.16)", color: i === 1 ? "#1a0d03" : "#f0f0f4",
        display: "flex", alignItems: "center", justifyContent: "center", gap: "12px", font: `600 ${VERT ? 24 : 20}px 'Inter', sans-serif` } });
      root.append(el); return el;
    });
    const uy = VERT ? by + 3 * (bh + 18) + 30 : by + 100;
    url = txt("sightgeist.wingit.tech", uy, { font: `600 ${VERT ? 30 : 26}px 'Inter', sans-serif`, color: "#ff8a3d" });
    free = txt("Free and open source", uy + (VERT ? 48 : 42), { font: `italic 400 ${VERT ? 26 : 22}px ${SERIF}`, color: "#b4aca4" });
    credit = txt("Built with Sarvam AI · Voices: Sarvam AI", SH - (VERT ? 150 : 96), { font: `400 ${VERT ? 20 : 17}px 'Inter', sans-serif`, color: "#8a8a96" });
    note = txt("Screens recreated. Every reply and action is Sightgeist's own.", SH - (VERT ? 116 : 66), { font: `400 ${VERT ? 18 : 15}px 'Inter', sans-serif`, color: "#6c6c78" });
  },
  at(t) {
    // the wall dims and softens under the line, then gives way to the card
    const k = SOFT(p(t, 0, .6));
    wall.style.filter = `blur(${k * 14}px) brightness(${1 - .62 * k})`;
    wall.style.transform = `scale(${1 + .04 * p(t, 0, T.end)})`;
    dark.style.opacity = SOFT(p(t, T.end - .45, T.end + .1));
    lines.forEach((el, i) => {
      const a = SOFT(p(t, T.line + i * .55, T.line + i * .55 + .6)), b = SOFT(p(t, T.end - .45, T.end - .05));
      el.style.opacity = a * (1 - b);
      el.style.transform = `translateY(${(1 - a) * 16}px)`;
      el.style.filter = `blur(${(1 - a) * 6 + b * 4}px)`;
    });
    // the end card, piece by piece
    const e = (a, d = .5) => SOFT(p(t, T.end + a, T.end + a + d));
    g.style.opacity = e(0, .6); g.style.transform = `translateY(${(1 - e(0, .6)) * 16 + Math.sin(t * 2.2) * 3}px)`;
    name.style.opacity = e(.2); name.style.transform = `translateY(${(1 - e(.2)) * 14}px)`;
    tagline.style.opacity = e(.45);
    plats.forEach((el, i) => { el.style.opacity = e(.7 + i * .12, .4); el.style.transform = `translateY(${(1 - POP(p(t, T.end + .7 + i * .12, T.end + 1.1 + i * .12))) * 20}px)`; });
    url.style.opacity = e(1.2); free.style.opacity = e(1.35); credit.style.opacity = e(1.7); note.style.opacity = e(1.85);
    // its eyes: at the buttons, left, right, then at you
    const r = g.getBoundingClientRect(), gx = r.left + r.width / 2, gy = r.top + r.height * .4;
    const look = track(t, [[T.end, [SW / 2, SH * .7]], [T.end + 1.6, [SW / 2, SH * .7]], [T.end + 2.1, [SW / 2 - 400, gy]], [T.end + 2.9, [SW / 2 - 400, gy]],
      [T.end + 3.4, [SW / 2 + 400, gy]], [T.end + 4.1, [SW / 2 + 400, gy]], [T.end + 4.5, [SW / 2, SH * .7]], [DUR, [SW / 2, SH * .7]]], SOFT);
    const dx = look[0] - gx, dy = look[1] - gy, d = Math.hypot(dx, dy) || 1, m = Math.min(3, d / 30);
    const want = { x: -3 + dx / d * m, y: -2 + dy / d * m };
    now = { x: now.x + (want.x - now.x) * .35, y: now.y + (want.y - now.y) * .35 };
    eyes.forEach((c, i) => { if ([1, 2, 3, 5, 6, 7].includes(i)) c.setAttribute("transform", `translate(${now.x.toFixed(2)} ${now.y.toFixed(2)})`); });
    const fadeAll = 1 - p(t, DUR - .4, DUR);
    R0.style.opacity = fadeAll;
  },
});
