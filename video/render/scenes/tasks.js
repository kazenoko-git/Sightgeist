// Reframe the finished asks scene. The original controls, prompts and timings stay live.
const portrait = location.search.endsWith("_v");
const width = portrait ? 864 : W, height = portrait ? 1536 : H;
window.scene = source => {
  SCENE = {
    ...source,
    cues: [
      ...source.cues.filter(c => c.file !== "sfx/swish.wav"),
      ...P.slice(1).map(x => ({at:x.at,file:"sfx/swish.wav",gain:-22})),
      {at:9.77,file:"sfx/whoosh.wav",gain:-21}
    ],
    build(root) {
      source.build(root);
      fl = () => {}; // replace the full cut's white flashes
      root.style.background = "#101114";
      this.reveal = h("img", {src:`/video/build/trailer/wall-start${portrait ? "-v" : ""}.jpg`,
        style:{position:"absolute",inset:0,width:"100%",zIndex:200}});
      root.append(this.reveal);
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
      for (const [i,x] of P.entries()) {
        const {L, sg, mouse} = S[x.who];
        sg.host.style.display = L.style.display;
        if (L.style.display === "none") continue;
        mouse.at(-50, -50, false, false);
        const u = SOFT(p(t, x.ask-.15, x.ask+1.9));
        const z = (portrait ? 1.8 : 1.12) + .09*u;
        L.style.transform = `translate(${width/2-W*z/2}px,${height-H*z}px) scale(${z})`;
        L.style.filter = "brightness(.68) blur(2px)";
        sg.host.style.transform = `scale(${(portrait ? 1.72 : 2.76) * (1+.05*u)})`;
        // Hand the same pill from one desktop to the next. Slide the two
        // backgrounds together so no seam or flash passes over the controls.
        if (!i) {
          const k = 1-SOFT(p(t,.8,1.27));
          L.style.clipPath = portrait
            ? `inset(${460*k}px ${558*k}px ${346*k}px round ${30*k}px)`
            : `inset(${390*k}px ${220*k}px ${250*k}px round ${90*k}px)`;
          sg.host.style.opacity = eo(p(t,.79,.94));
        } else {
          const slide = SOFT(p(t,x.at,x.at+.36));
          const last = S[P[i-1].who].L;
          if (slide < 1) {
            last.style.display = "";
            last.style.translate = -slide*width+"px 0";
          }
          // The phone sees only the middle strip of a much wider desktop.
          if (portrait) L.style.clipPath = `inset(0 0 0 ${W/2-width/(2*z)}px)`;
          L.style.translate = (1-slide)*width+"px 0";
        }
      }
      // Open the actual first frame of the answer out of the microphone.
      const k = SOFT(p(t,9.83,10.17));
      const mic = portrait ? "766px 860px" : "1304px 484px";
      this.reveal.style.clipPath = `circle(${k*1490}px at ${mic})`;
    }
  };
};
document.write('<script src="scenes/asks.js"><\/script>');
