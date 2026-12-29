// Bridge the settled live wall to the full film's actual animated end card.
const portrait = location.search.endsWith("_v");
const cardAt = 3.5, length = cardAt + 4.2;
const width = portrait ? 864 : W, height = portrait ? 1536 : H;
let backdrop, lines, frame;

window.scene = source => {
  SCENE = {
    dur: length,
    cues: source.cues.filter(c => c.at === T.cta).map(c => ({...c, at:cardAt})),
    build(root) {
      for (const el of [document.documentElement, document.body, root])
        Object.assign(el.style, {width:width+"px", height:height+"px"});
      frame = h("div", {style:{position:"absolute", inset:0}});
      root.append(frame);
      source.build(frame);
      tiles.forEach(el => el.remove());
      if (portrait) {
        ghost.style.left = (width-W)/2+"px";
        ghost.style.top = "110px";
        const place = (el, top, size) => Object.assign(el.style, {top:top+"px", fontSize:size+"px"});
        place(title, 468, 89);
        place(tagline, 594, 35);
        tagline.style.textWrap = "balance";
        tagline.style.padding = "0 46px";
        plats.forEach((el,i) => {
          place(el, 762+i*98, 29);
          Object.assign(el.style, {width:"282px", left:"291px", height:"80px", borderRadius:"40px"});
        });
        place(url, 1098, 40);
        place(small, 1164, 30);
        place(credit, 1312, 25);
        place(note, 1360, 22);
      }
      backdrop = h("img", {src:`/video/build/trailer/wall-end${portrait ? "-v" : ""}.jpg`,
        style:{position:"absolute", inset:0, width:"100%", height:"100%"}});
      root.append(backdrop);
      lines = ["It can do all those,", "without a sweat,", "any language."].map((text,i) => {
        const el = h("div", {text, style:{position:"absolute", width:"100%", textAlign:"center",
          top: (portrait ? 546+i*152 : 221+i*139)+"px",
          font:`${i===2 ? "italic " : ""}400 ${portrait ? 86 : 108}px/1.1 Georgia, serif`,
          color:i===2 ? "#ffa463" : "#fff8f1", textShadow:"0 4px 25px #000"}});
        root.append(el);
        return el;
      });
    },
    at(t) {
      const elapsed = Math.max(0,t-cardAt);
      // Preserve the staggered reveal, then finish the ghost's glance within four seconds.
      source.at(T.cta + elapsed + 2.85*SOFT(p(elapsed, 2.35, 4.1)));
      if (portrait) ghost.style.transform += " scale(1.35)";
      frame.style.opacity = SOFT(p(t,cardAt-.12,cardAt+.12)) * (1-p(t,length-.28,length));
      const k = SOFT(p(t,0,.42));
      backdrop.style.filter = `blur(${14*k}px) brightness(${1-.78*k})`;
      backdrop.style.transform = `scale(${1+.07*p(t,0,cardAt)})`;
      backdrop.style.opacity = 1-SOFT(p(t,cardAt-.35,cardAt));
      lines.forEach((el,i) => {
        const a = SOFT(p(t,.44*i,.44*i+.4));
        el.style.opacity = a*(1-SOFT(p(t,cardAt-.36,cardAt)));
        el.style.transform = `translateY(${(1-a)*24}px)`;
      });
    }
  };
};
document.write('<script src="scenes/outro.js"><\/script>');
