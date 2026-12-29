/* 5c. Two title cards in kinetic type: "Sightgeist can do ANYTHING you ask." (the word lands
 * on a hit), then "Even things you couldn't have expected." softly, into the kids' scenes. */
const DUR = 5.5;
const A = ["Sightgeist", "can", "do", "ANYTHING", "you", "ask."];
const B = "Even things you couldn't have expected.";
const HIT = 1.35, SWAP = 2.85;
let wa, wb, glow, sweep, letters;

scene({
  dur: DUR,
  cues: [
    { at: .05, file: "sfx/whoosh.wav", gain: -24 },
    { at: HIT - .03, file: "sfx/hit.wav", gain: -13 },
    { at: SWAP - .25, file: "sfx/swoosh_low.wav", gain: -21 },
  ],
  build(root) {
    root.style.background = "#07070a";
    glow = h("div", { style: { position: "absolute", inset: 0, background: "radial-gradient(700px 380px at 50% 50%, rgba(255,138,61,.28), transparent 70%)", opacity: 0 } });
    root.append(glow);
    wa = h("div", { style: { position: "absolute", left: 0, right: 0, top: H / 2 - 50 + "px", textAlign: "center", whiteSpace: "nowrap", font: "700 76px 'Inter', sans-serif", color: "#f4f4f7", letterSpacing: "-2px" } });
    A.forEach((w, i) => wa.append(h("span", { text: w, style: { display: "inline-block", margin: "0 14px", color: w === "ANYTHING" ? "#ff8a3d" : "#f4f4f7", fontWeight: w === "ANYTHING" ? 900 : 700 } })));
    root.append(wa);
    wb = h("div", { style: { position: "absolute", left: 0, right: 0, top: H / 2 - 34 + "px", textAlign: "center", whiteSpace: "nowrap", font: "italic 400 52px 'New York', 'Iowan Old Style', Georgia, serif", color: "#e9e9ee" } });
    letters = [...B].map((c) => { const s = h("span", { text: c, style: { display: "inline-block", whiteSpace: "pre" } }); wb.append(s); return s; });
    root.append(wb);
    sweep = h("div", { style: { position: "absolute", top: 0, bottom: 0, width: "260px", background: "linear-gradient(90deg, transparent, rgba(255,255,255,.08), transparent)", zIndex: 3 } });
    root.append(sweep);
  },
  at(t) {
    const spans = [...wa.children];
    spans.forEach((s, i) => {
      const a = i === 3 ? HIT : .15 + i * .2 + (i > 3 ? .45 : 0);
      const k = p(t, a, a + .35);
      if (i === 3) {
        const pk = p(t, HIT, HIT + .45);
        s.style.opacity = t >= HIT ? 1 : 0;
        s.style.transform = `scale(${t >= HIT ? 1 + .55 * (1 - POP(pk)) : 2}) translateY(${(1 - eo(pk)) * -6}px)`;
        s.style.textShadow = `0 0 ${40 * (1 - pk) + 18}px rgba(255,138,61,${.65 - .35 * pk})`;
      } else {
        s.style.opacity = eo(k);
        s.style.transform = `translateY(${(1 - eo(k)) * 40}px)`;
        s.style.filter = `blur(${(1 - k) * 8}px)`;
      }
    });
    // the line shakes once on the hit, then drifts; then slides away
    const sh = on(t, HIT, HIT + .25) ? Math.sin((t - HIT) * 90) * 8 * (1 - p(t, HIT, HIT + .25)) : 0;
    const out = SOFT(p(t, SWAP - .3, SWAP + .2));
    wa.style.transform = `translateX(${sh - out * 120}px) scale(${1 + p(t, 0, SWAP) * .04})`;
    wa.style.opacity = 1 - out;
    wa.style.filter = `blur(${out * 10}px)`;
    glow.style.opacity = Math.max(0, 1 - Math.abs(t - HIT - .2) * 1.2) * (t < SWAP ? 1 : 0);
    // the second line: letters breathe in one by one
    letters.forEach((s, i) => {
      const a = SWAP + i * .028, k = p(t, a, a + .5);
      s.style.opacity = eo(k) * (1 - p(t, DUR - .45, DUR));
      s.style.transform = `translateY(${(1 - eo(k)) * 16}px)`;
      s.style.filter = `blur(${(1 - k) * 6}px)`;
    });
    wb.style.transform = `scale(${1 + p(t, SWAP, DUR) * .035})`;
    sweep.style.left = lerp(-300, W + 60, p(t, HIT - .1, HIT + .7)) + "px";
    sweep.style.opacity = on(t, HIT - .1, HIT + .7) ? 1 : 0;
  },
});
