// Two additional answer windows from the recorded turns already in answers.js.
// Render them side by side, timed to the trailer voice cues.
scene({
  dur: 9.4, cues: [],
  build(root) {
    this.runs = [
      [ananyaScreen(), SG.ananya.turns[0], 4.55, 1.99],
      [adityaScreen(), SG.aditya.turns[0], 6.72, 1.98],
    ];
    this.runs.forEach(([s, turn], i) => {
      s.mouse.at(-50,-50,false,false);
      const slot = h("div", {style:{position:"absolute", left:i*W/2+"px", top:H/4+"px",
        width:W+"px", height:H+"px", transformOrigin:"0 0", overflow:"hidden"}});
      root.append(slot);
      slot.append(s.L);
      s.ov.place("reply", turn.notes[0].text);
      slot.style.transform = "scale(.5)";
    });
  },
  at(t) {
    for (const [s, turn, talk, duration] of this.runs) {
      const note = talk-.18;
      pillAsk(s.sg,t,{mic:-9,ask:-9,askDur:0,note,talk,talkEnd:talk+duration,request:"",task:""});
      s.ov.vis("reply",t,note,10);
      cam2(t, [[talk-1,[1,W/2,H/2]], [talk+1.6,[1.32,W-470,300]]], [[s.L,1]]);
    }
  }
});
