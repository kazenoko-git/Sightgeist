// Use the original animation and its corner note, with a larger opening window.
const portrait = location.search.endsWith("_v");
window.scene = source => {
  SCENE = {
    ...source,
    // Preserve the six-window buildup in real time. Tighten only the grid finale.
    dur: portrait ? source.dur : 12.2,
    cues: portrait ? source.cues : [
      ...source.cues.map(c => c.at < 9.6 ? c : {...c, at:9.6+(c.at-9.6)*2.6/4.4}),
      {at:11.76,file:"sfx/swoosh_low.wav",gain:-14},
    ],
    build(root) {
      source.build(root);
      const disclaimer = root.lastElementChild;
      disclaimer.style.fontSize = portrait ? "22px" : "18px";
      const chat = wins.calm;
      chat.style.fontSize = portrait ? "25px" : "18px";
      chat.querySelector(".user").style.maxWidth = "490px";
      if (!portrait) {
        root.style.background = "#101114";
        this.aperture = h("div", {style:{position:"absolute",inset:0,overflow:"hidden"}});
        root.prepend(this.aperture);
        this.aperture.append(stage,grid,scan,...words);
        return;
      }
      chat.style.height = "594px";
      chat.style.translate = "0 -150px";
      for (const el of chat.querySelectorAll(".ans,.wait")) el.style.top = "158px";
      chat.querySelector(".box").style.height = "62px";
      for (const el of [document.documentElement, document.body, root])
        Object.assign(el.style, {width:"864px", height:"1536px"});
      // Retain the full camera coordinates in the middle of the taller field.
      Object.assign(stage.style, {left:"-336px", top:"336px", width:W+"px", height:H+"px"});
      Object.assign(grid.style, {left:-336-OS+"px", top:336-OS+"px",
        width:W+2*OS+"px", height:H+2*OS+"px", scale:"1.88"});
      root.style.background = "#070709";
      disclaimer.style.background = "rgba(0,0,0,.78)";
      disclaimer.style.padding = "5px 9px";
      disclaimer.style.bottom = "128px";
    },
    at(t) {
      source.at(!portrait && t>9.6 ? 9.6+(t-9.6)*4.4/2.6 : t);
      stage.style.scale = portrait ? "1.05" : "1.4";
      if (!portrait) {
        stage.style.scale = 1.4-.45*SOFT(p(t,4.36,5.58));
        // The entire grid closes down to the next shot's live pill.
        const k = SOFT(p(t,11.70,12.18));
        this.aperture.style.clipPath = `inset(${399*k}px ${161*k}px ${295*k}px round ${95*k}px)`;
        this.aperture.style.filter = k ? `blur(${10*k}px) brightness(${1-.87*k})` : "";
        return;
      }
      words.forEach((el,i) => {
        el.style.left = 432-el.offsetWidth/2+"px";
        el.style.top = 160+(i%6)*208+"px";
        el.style.scale = Math.min(1.4, 740/Math.max(1,el.offsetWidth));
      });
    }
  };
};
document.write('<script src="scenes/open.js"><\/script>');
