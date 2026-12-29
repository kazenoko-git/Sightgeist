/* 2. Silence. After the hard cut: true silence and black. The line fades in, holds, and fades out.
 * No sound at all. */
const DUR = 5.0;
const LINE = "what if it just helped?";
let el;

scene({
  dur: DUR,
  cues: [],
  build(root) {
    root.style.background = "#000";
    el = h("div", { text: LINE, style: { position: "absolute", left: 0, right: 0, top: H / 2 - 26 + "px", textAlign: "center",
      font: "italic 400 40px 'New York', 'Iowan Old Style', Georgia, serif", color: "#f2f2f5", letterSpacing: ".01em", opacity: 0 } });
    root.append(el);
  },
  at(t) {
    const a = SOFT(p(t, .8, 2.0)), b = SOFT(p(t, 3.6, 4.6));
    el.style.opacity = (a * (1 - b)).toFixed(3);
    el.style.filter = `blur(${(1 - a) * 4 + b * 4}px)`;
    el.style.transform = `translateY(${(1 - a) * 6 - b * 4}px) scale(${1 + p(t, .8, 4.6) * .025})`;
  },
});
