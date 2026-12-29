/* 5b. Real screen recordings, not recreated: the Hartree-Fock note (assets/hartree-fock-explanation.png)
 * and the Kannada fun fact (site/public/demo-tts.mp4, 7.5 s to 14.5 s, with its own voice). Cropped clear of
 * the menu bar and widgets. */
const A = 2.6, B = 7.0, DUR = A + B;
let bg, card, hf, cv, ctx, frames = [], chip, sub;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/whoosh.wav", gain: -18 },
    { at: A, file: "build/mt/tts.wav", gain: 0, dur: B, fadeout: .25 },
  ],
  async build(root) {
    bg = h("div", { style: { position: "absolute", inset: 0, background: "radial-gradient(1200px 700px at 50% 40%, #13262b, #05080a)" } });
    card = h("div", { style: { position: "absolute", left: "50%", top: "50%", borderRadius: "18px", overflow: "hidden", boxShadow: "0 30px 80px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.08)" } });
    hf = h("img", { src: "/video/build/mt/hf.jpg", style: { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" } });
    cv = h("canvas", { width: 1012, height: 840, style: { position: "absolute", inset: 0, width: "100%", height: "100%" } });
    ctx = cv.getContext("2d");
    card.append(hf, cv);
    chip = h("div", { text: "● Real screen recording", style: { position: "absolute", left: "36px", top: "30px", zIndex: 5, padding: "7px 13px", borderRadius: "999px",
      background: "rgba(255,255,255,.1)", color: "#e9eef0", font: "500 15px -apple-system, sans-serif", letterSpacing: ".2px", backdropFilter: "blur(10px)" } });
    sub = subtitles(root);
    root.append(bg, card, chip);
    await hf.decode();
    frames = await Promise.all(Array.from({ length: 210 }, async (_, i) => {
      const im = new Image(); im.src = `/video/build/mt/${String(i + 1).padStart(4, "0")}.jpg`; await im.decode(); return im;
    }));
  },
  at(t) {
    const first = t < A;
    // the card takes each recording's own shape
    const [w, hh] = first ? [740, 674] : [840, 698];
    card.style.width = w + "px"; card.style.height = hh + "px";
    const k = first ? p(t, 0, A) : p(t, A, DUR);
    const pop = eo(p(t, first ? 0 : A, (first ? 0 : A) + .35));
    card.style.transform = `translate(-50%, -50%) scale(${(.94 + .06 * pop) * (1 + .04 * k)})`;
    card.style.opacity = Math.min(pop * 1.4, 1) * (t > DUR - .25 ? p(DUR - t, 0, .25) : 1);
    hf.style.display = first ? "" : "none"; cv.style.display = first ? "none" : "";
    hf.style.transform = `translateY(${-30 * k}px) scale(1.04)`;
    if (!first) ctx.drawImage(frames[Math.min(209, Math.floor((t - A) * 30))], 0, 0);
    chip.style.opacity = fade(t, .2, DUR, .3, .2);
    sub(t, [[A + 4.1, DUR, "Bengaluru is famously known as India's Silicon Valley…"]]);
  },
});
