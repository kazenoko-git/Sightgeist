/* 5a. "What can you do?", asked fast by four people in four languages. Rohan first, his report
 * open in the tab behind; then match cuts on the pill (it sits in the same spot on every
 * screen) to Meena, Ananya and Aditya. Each asks; each pill starts thinking with the task
 * title its real run gave (out/<run>/events.json). The answers come in the next scene. */
const RV = SG.voices.rohan, MV = SG.voices.meena, BV = SG.voices["bn-q"], AV = SG.voices["mr-q"];
const P = [
  { who: "rohan", v: RV, at: 0, ask: 1.15, task: "अपनी क्षमताएं बताना", tag: ["Rohan", "Delhi", "हिन्दी"], req: SG.rohan3.turns[0].request },
  { who: "meena", v: MV, at: 3.9, ask: 4.05, task: "உதவிகளைப் பட்டியலிடு", tag: ["Meena", "Chennai", "தமிழ்"], req: SG.meena.turns[0].request },
  { who: "ananya", v: BV, at: 5.95, ask: 6.1, task: "আমার ক্ষমতাগুলো তালিকাভুক্ত করো", tag: ["Ananya", "Kolkata", "বাংলা"], req: SG.ananya.turns[0].request },
  { who: "aditya", v: AV, at: 8.0, ask: 8.15, task: "माझी क्षमता तपासणे", tag: ["Aditya", "Pune", "मराठी"], req: SG.aditya.turns[0].request },
];
const DUR = 10.6;
let S = {}, cap, fl, tags = [], micR;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR },
    { at: .82, file: "sfx/click.wav", gain: -15 },
    ...P.map((x) => ({ at: x.ask, file: x.v.file, voice: true })),
    ...P.slice(1).map((x) => ({ at: x.at - .227, file: "sfx/swish.wav", gain: -23 })),
  ],
  build(root) {
    S.rohan = rohanScreen("2:38 PM"); S.meena = meenaScreen(); S.ananya = ananyaScreen(); S.aditya = adityaScreen();
    for (const k of ["rohan", "meena", "ananya", "aditya"]) root.append(S[k].L);
    micR = micOf(S.rohan.sg);
    cap = captions(root, { bottom: 138 });
    fl = flash(root);
    tags = P.map((x) => tag(root, ...x.tag, { y: 110 }));
    vignette(root, .3);
  },
  at(t) {
    P.forEach((x, i) => {
      const end = i < 3 ? P[i + 1].at : DUR + 1;
      const s = S[x.who], live = on(t, x.at, end);
      s.L.style.display = live ? "" : "none";
      tags[i](t, x.at + .05, end - .05);
      if (!live) return;
      pillAsk(s.sg, t, { mic: i ? x.at : .82, ask: x.ask, askDur: x.v.dur, note: 99, talk: 99, talkEnd: 99, request: x.req, task: x.task, keepText: 3 });
      // every cut is a push toward the pill, from a slightly different angle each time
      const k = p(t, x.at, end);
      const s0 = [1.5, 1.32, 1.42, 1.36][i], s1 = [1.2, 1.5, 1.58, 1.55][i];   // Rohan's shot carries on from the discovery's push into the pill, then eases back
      const dx = [0, -120, 140, -60][i];
      cam2(t, [[x.at, [s0, W / 2 + dx, H - 200]], [end, [s1, W / 2 + dx * .3, i ? H - 160 : H - 200]]], [[s.L, 1]], i ? (u) => u : SOFT);
      s.L.style.filter = `brightness(${1 - .15 * (1 - eo(p(t, x.at, x.at + .25)))})`;
    });
    // Rohan's mouse: from his page to the mic
    const r = S.rohan;
    const mp = hand(t, [[0, [W / 2 + 200, 420]], [.15, [W / 2 + 200, 420]], [.82, micR], [3, micR], [3.9, [micR[0] + 120, micR[1] - 160]]], 11);
    r.mouse.at(mp[0], mp[1], clicking(t, [.82]));
    r.sg.look(mp[0], mp[1]);
    S.meena.sg.look(W / 2 + 300, 380); S.ananya.sg.look(W / 2 - 200, 300); S.aditya.sg.look(W / 2 - 340, 260);
    for (const k of ["meena", "ananya", "aditya"]) S[k].mouse.at(-50, -50, false, false);
    fl(t, P.slice(1).map((x) => x.at).reduce((a, b) => Math.abs(t - b) < Math.abs(t - a) ? b : a), .12);
    cap(t, P.map((x) => said(x.v, x.ask, .3)).map((c, i) => i < 3 ? [c[0], Math.min(c[1], P[i + 1].at - .02), c[2], c[3]] : c));
  },
});
