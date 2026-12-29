// Use the original animation and its corner note, with a larger opening window.
const portrait = location.search.endsWith("_v");
window.scene = source => {
  SCENE = {
    ...source,
    // Preserve the six-window buildup in real time. Tighten only the grid finale.
    dur: 12.2,
    cues: [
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
      root.style.background = "#101114";
      this.aperture = h("div", {style:{position:"absolute",inset:0,overflow:"hidden"}});
      root.prepend(this.aperture);
      this.aperture.append(stage,grid,scan,...words);
      if (!portrait) return;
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
      this.note = disclaimer;
    },
    at(t) {
      source.at(t>9.6 ? 9.6+(t-9.6)*4.4/2.6 : t);
      const k = SOFT(p(t,11.70,12.18));
      const [top, side, bottom, radius] = portrait ? [807,54,622,60] : [399,161,295,95];
      this.aperture.style.clipPath = `inset(${top*k}px ${side*k}px ${bottom*k}px round ${radius*k}px)`;
      this.aperture.style.filter = k ? `blur(${10*k}px) brightness(${1-.87*k})` : "";
      if (!portrait) {
        stage.style.scale = 1.4-.45*SOFT(p(t,4.36,5.58));
        return;
      }
      // The desktop fan becomes three rows of two windows, with reactions
      // between rows. Keep the initial chat centred until the next window enters.
      stage.style.scale = "1.05";
      this.note.style.bottom = 128-106*SOFT(p(t,5,5.6))+"px";
      if (t >= 4.72 && t < 9.6) {
        const settle = SOFT(p(t,4.72,5.46));
        KINDS.forEach(([key,at],i) => {
          const win = wins[key], row = Math.floor(i/2);
          const u = i ? SOFT(p(t,at,at+.44)) : settle;
          const x = 768 + (i%2 ? 185 : -185);
          const y = [88,454,820][row];
          const scale = lerp(i ? .46 : 1.35,.62,u);
          const cx = lerp(i ? x+(i%2 ? 480 : -480) : 768,x,u);
          const cy = lerp(i ? y+80 : 422,y,u);
          const h = i ? AH : lerp(594,AH,u);
          if (!i) {
            win.style.height = h+"px";
            win.style.fontSize = lerp(25,16,u)+"px";
            win.querySelector(".ans").style.top = lerp(158,104,u)+"px";
          }
          win.style.translate = "none";
          win.style.transform = `translate(${cx-AW*scale/2}px,${cy-h*scale/2}px) scale(${scale})`;
        });
      }
      words.forEach((el,i) => {
        el.style.left = 432-el.offsetWidth/2+"px";
        el.style.top = (i<6 ? [68,525,592,930,996,1350][i] : 160+(i%6)*208)+"px";
        el.style.scale = Math.min(i<6 ? 1.15 : 1.4, 740/Math.max(1,el.offsetWidth));
      });
    }
  };
};
document.write('<script src="scenes/open.js"><\/script>');
