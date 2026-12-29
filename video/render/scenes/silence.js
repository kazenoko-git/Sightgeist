/* 2. Silence. After the hard cut: true silence and black. The line types itself in slowly,
 * holds, and goes. No sound at all. */
const DUR = 5.4;
const LINE = "what if it just helped?";
let el, txt, caret;

scene({
  dur: DUR,
  cues: [],
  build(root) {
    root.style.background = "#000";
    el = h("div", { style: { position: "absolute", left: 0, right: 0, top: H / 2 - 26 + "px", textAlign: "center",
      font: "italic 400 40px 'New York', 'Iowan Old Style', Georgia, serif", color: "#f2f2f5", letterSpacing: ".01em" } });
    txt = h("span"); caret = h("span", { style: { display: "inline-block", width: "2px", height: "38px", background: "#f2f2f5", marginLeft: "4px", verticalAlign: "-6px" } });
    el.append(txt, caret);
    root.append(el);
  },
  at(t) {
    const n = Math.floor(p(t, .9, 2.9) * LINE.length);   // ~11 letters a second, after a beat of black
    txt.textContent = LINE.slice(0, n);
    caret.style.opacity = t > .5 && t < 4.0 && (n < LINE.length || Math.floor(t * 2) % 2 === 0) ? .85 : 0;
    const out = p(t, 4.2, 5.1);
    el.style.opacity = 1 - out;
    el.style.filter = `blur(${out * 6}px)`;
    el.style.transform = `translateY(${-out * 6}px) scale(${1 + p(t, .9, 5.1) * .03})`;
  },
});
