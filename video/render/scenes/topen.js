// Use the original animation and its corner note, with a larger opening window.
const portrait = location.search.endsWith("_v");
window.scene = source => {
  SCENE = {
    ...source,
    build(root) {
      source.build(root);
      const disclaimer = root.lastElementChild;
      disclaimer.style.fontSize = portrait ? "22px" : "18px";
      const chat = wins.calm;
      chat.style.fontSize = portrait ? "25px" : "18px";
      chat.querySelector(".user").style.maxWidth = "490px";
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
      disclaimer.style.bottom = "128px";
    },
    at(t) {
      source.at(t);
      stage.style.scale = portrait ? "1.05" : "1.4";
      if (!portrait) return;
      words.forEach((el,i) => {
        el.style.left = 432-el.offsetWidth/2+"px";
        el.style.top = 160+(i%6)*208+"px";
        el.style.scale = Math.min(1.4, 740/Math.max(1,el.offsetWidth));
      });
    }
  };
};
document.write('<script src="scenes/open.js"><\/script>');
