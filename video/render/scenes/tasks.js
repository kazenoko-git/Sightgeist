// Reframe the finished asks scene. The original controls, prompts and timings stay live.
const portrait = location.search.endsWith("_v");
const width = portrait ? 864 : W, height = portrait ? 1536 : H;
window.scene = source => {
  SCENE = {
    ...source,
    build(root) {
      source.build(root);
      for (const el of [document.documentElement, document.body, root])
        Object.assign(el.style, {width: width+"px", height: height+"px"});
      for (const {L, sg} of Object.values(S)) {
        Object.assign(L.style, {width: W+"px", height: H+"px", transformOrigin:"0 0"});
        // Place controls above the desktop so they stay sharp during the push.
        root.append(sg.host);
        Object.assign(sg.host.style, {left: width/2-220+"px", top: height*.56-31+"px", transformOrigin:"center"});
      }
      for (const el of root.children) if (el.style.zIndex === "96")
        Object.assign(el.style, {top: portrait ? "160px" : "68px", scale: portrait ? "1.45" : "1.25", transformOrigin:"left"});
    },
    at(t) {
      source.at(t);
      for (const x of P) {
        const {L, sg, mouse} = S[x.who];
        sg.host.style.display = L.style.display;
        if (L.style.display === "none") continue;
        mouse.at(-50, -50, false, false);
        const u = SOFT(p(t, x.ask-.15, x.ask+1.9));
        const z = (portrait ? 1.8 : 1.12) + .09*u;
        L.style.transform = `translate(${width/2-W*z/2}px,${height-H*z}px) scale(${z})`;
        L.style.filter = "brightness(.68) blur(2px)";
        sg.host.style.transform = `scale(${(portrait ? 1.72 : 2.76) * (1+.05*u)})`;
      }
    }
  };
};
document.write('<script src="scenes/asks.js"><\/script>');
