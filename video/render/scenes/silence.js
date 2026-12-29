/* 2. Silence: black for a beat, then one quiet line and one soft tone. */
let line;
scene({
  dur: 3.6,
  cues: [{ at: 1.0, file: "sfx/tone.wav", gain: -10 }],
  build(root) {
    root.style.background = "#000";
    line = h("div", { text: "what if it just helped?", style: { position: "absolute", left: 0, right: 0, top: H / 2 - 20 + "px", textAlign: "center",
      font: "italic 400 34px -apple-system, 'New York', Georgia, serif", color: "#f2f2f5", letterSpacing: ".01em" } });
    root.append(line);
  },
  at(t) {
    const v = fade(t, 1.0, 3.6, .9, .5);
    line.style.opacity = v;
    line.style.transform = `translateY(${(1 - eo(p(t, 1, 2))) * 6}px)`;
  },
});
