/* 10. The end card: the ghost (the app's own mark) looks around, blinks, then the name and the honest small print. */
const DUR = 9.0;
let g, mark, eyes, title, tag, url, small, credit, gx, gy, now = { x: -3, y: -2 };

scene({
  dur: DUR,
  cues: [{ at: .2, file: "sfx/resolve.wav", gain: -6 }],
  build(root) {
    root.append(h("div", { style: { position: "absolute", inset: 0, background: "radial-gradient(900px 600px at 50% 42%, #1a1a22, #050507)" } }));
    g = h("div", { style: { position: "absolute", left: W / 2 - 80 + "px", top: "170px", width: "160px", height: "185px" } });
    g.innerHTML = KIT.mark;
    mark = g.querySelector("svg");
    mark.setAttribute("width", "160"); mark.setAttribute("height", "185");
    mark.style.filter = "drop-shadow(0 18px 40px rgba(124,156,255,.25))";
    eyes = [...mark.querySelectorAll("circle")];
    root.append(g);
    const txt = (text, css) => { const el = h("div", { text, style: { position: "absolute", left: 0, right: 0, textAlign: "center", opacity: 0, ...css } }); root.append(el); return el; };
    title = txt("Sightgeist", { top: "385px", font: "700 64px -apple-system, sans-serif", color: "#f2f2f5", letterSpacing: "-1px" });
    tag = txt("Sees your screen. Does the work. Speaks your language.", { top: "470px", font: "400 26px -apple-system, sans-serif", color: "#b8b8c4" });
    url = txt("sightgeist.wingit.tech", { top: "530px", font: "600 24px -apple-system, sans-serif", color: "#ff8a3d" });
    credit = txt("Built with Sarvam AI · Voices: Sarvam AI", { top: "730px", font: "400 19px -apple-system, sans-serif", color: "#8a8a96" });
    small = txt("Screens recreated. Every reply and action is Sightgeist's own.", { top: "764px", font: "400 17px -apple-system, sans-serif", color: "#6c6c78" });
    gx = W / 2; gy = 170 + 185 * .4;
  },
  at(t) {
    const a = eo(p(t, .2, 1.0));
    g.style.opacity = a; g.style.transform = `translateY(${(1 - a) * 18 + Math.sin(t * 2.2) * 3}px)`;
    // it looks left, right, then at you
    const [tx, ty] = track(t, [[0, [gx, gy + 200]], [1.3, [gx, gy + 200]], [1.9, [gx - 400, gy + 40]], [2.8, [gx - 400, gy + 40]], [3.4, [gx + 400, gy + 60]], [4.2, [gx + 400, gy + 60]], [4.7, [gx, gy + 300]]]);
    const dx = tx - gx, dy = ty - gy, d = Math.hypot(dx, dy) || 1, m = Math.min(3, d / 30);
    const want = { x: -3 + dx / d * m, y: -2 + dy / d * m };
    now = { x: now.x + (want.x - now.x) * .35, y: now.y + (want.y - now.y) * .35 };
    const blink = on(t, 5.1, 5.24) ? .1 : 1;
    const lid = `translate(0 54) scale(1 ${blink}) translate(0 -54)`;
    eyes.forEach((c, i) => c.setAttribute("transform", [1, 2, 3, 5, 6, 7].includes(i) ? `${lid} translate(${now.x.toFixed(2)} ${now.y.toFixed(2)})` : lid));
    title.style.opacity = eo(p(t, 1.8, 2.4)); title.style.transform = `translateY(${(1 - eo(p(t, 1.8, 2.4))) * 10}px)`;
    tag.style.opacity = eo(p(t, 2.5, 3.1));
    url.style.opacity = eo(p(t, 3.2, 3.8));
    credit.style.opacity = eo(p(t, 4.2, 4.8));
    small.style.opacity = eo(p(t, 4.4, 5.0));
    g.parentNode.style.opacity = 1 - p(t, DUR - .6, DUR);
  },
});
