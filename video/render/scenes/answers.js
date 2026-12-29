/* 5b. The answers, slower. Back to Rohan: his first answer; then he asks about his report and
 * Sightgeist's cursor really clicks the report's tab behind (out/rohan3 turn 2, cursor event
 * x 137, y 24); the report comes to the front and the note says what it can do in it. Then
 * Meena's answer (it saw her failed deploy), Ananya's, Aditya's, and back to Rohan, who sets
 * the 4 o'clock reminder that pays off later. Every note and voice is the run's own. */
const R = SG.rohan3.turns, M = SG.meena.turns[0], A = SG.ananya.turns[0], D = SG.aditya.turns[0];
const Q2 = SG.voices["r-q2"], REM = SG.voices["r-rem"];
const CUR = R[1].cursor[0];
const T = {};
T.r1 = .15; T.r1end = T.r1 + 2.7;                                   // reply-1, its first sentence
T.mic2 = 3.0; T.q2 = 3.25; T.think2 = T.q2 + Q2.dur + .2;
T.cur = T.think2 + .6; T.front = T.cur + .4;                         // the click lands 350 ms after the glide
T.n2 = T.front + .5; T.r2 = T.n2 + .1; T.r3 = T.r2 + R[1].clips[0].dur + .05; T.r3end = T.r3 + .85;
T.meena = T.r3end + .5; T.mT = T.meena + .45; const MOFF = 1.3, MSAY = M.clips[1].dur - MOFF;
// Ananya's and Aditya's answers (a list of what it can do, like Rohan's first) are left out of
// this cut to keep it near two and a half minutes; their asks stay in the fast section.
const SKIP_AD = true;
T.ananya = SKIP_AD ? 999 : T.mT + MSAY + .4; T.aT = T.ananya + .35; const ASAY = 1.94;
T.aditya = SKIP_AD ? 999 : T.aT + ASAY + .3; T.dT = T.aditya + .35; const DSAY = 1.93;
T.back = SKIP_AD ? T.mT + MSAY + .4 : T.dT + DSAY + .35; T.mic3 = T.back + .5; T.rem = T.back + .8; T.think3 = T.rem + REM.dur + .2;
T.n3 = T.think3 + 1.0; T.r4 = T.n3 + .1; T.r4end = T.r4 + R[2].clips[0].dur;
const DUR = T.r4end + .75;
let S = {}, cap, fl, bar, ghost, tags = [], micR;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR },
    { at: T.r1, file: R[0].clips[0].file, dur: 2.7, fadeout: .12, voice: true, sg: true },
    { at: T.mic2, file: "sfx/click.wav", gain: -15 },
    { at: T.q2, file: Q2.file, voice: true },
    { at: T.front - .02, file: "sfx/click.wav", gain: -16 },
    { at: T.r2, file: R[1].clips[0].file, voice: true, sg: true },
    { at: T.r3, file: R[1].clips[1].file, dur: .85, fadeout: .08, voice: true, sg: true },
    { at: T.meena + .03, file: "sfx/swoosh_low.wav", gain: -19 },
    { at: T.mT, file: M.clips[1].file, offset: MOFF, voice: true, sg: true },
    { at: T.ananya - .1, file: "sfx/swish.wav", gain: -17 },
    { at: T.aT, file: A.clips[0].file, dur: ASAY + .05, fadeout: .2, voice: true, sg: true },
    { at: T.aditya - .1, file: "sfx/swish.wav", gain: -17 },
    { at: T.dT, file: D.clips[0].file, dur: DSAY + .05, fadeout: .2, voice: true, sg: true },
    { at: T.back - .227, file: "sfx/swish.wav", gain: -24 },
    { at: T.mic3, file: "sfx/click.wav", gain: -15 },
    { at: T.rem, file: REM.file, voice: true },
    { at: T.n3, file: "sfx/tone.wav", gain: -28 },
    { at: T.r4, file: R[2].clips[0].file, voice: true, sg: true },
  ],
  build(root) {
    S.rohan = rohanScreen("2:38 PM"); S.meena = meenaScreen(); S.ananya = ananyaScreen(); S.aditya = adityaScreen();
    for (const k of ["rohan", "meena", "ananya", "aditya"]) root.append(S[k].L);
    micR = micOf(S.rohan.sg);
    const ro = S.rohan.ov;
    // each turn's note was alone on screen (the run removed the one before), so each is placed alone
    const kept = [];
    for (const [id, n] of [["r1", R[0]], ["r2", R[1]], ["r3", R[2]]]) { kept.push([id, ro.place(id, n.notes[0].text)]); ro.notes.delete(id); }
    for (const [id, el] of kept) ro.notes.set(id, el);
    S.meena.ov.place("m", M.notes[0].text);
    S.ananya.ov.place("a", A.notes[0].text);
    S.aditya.ov.place("d", D.notes[0].text);
    cap = captions(root, { bottom: 138 });
    fl = flash(root);
    bar = wipeBar(root);
    ghost = ghostSprite(root, 110);
    tags = [["Meena", "Chennai", "தமிழ்"], ["Ananya", "Kolkata", "বাংলা"], ["Aditya", "Pune", "मराठी"]].map((x) => tag(root, ...x, { y: 110 }));
    vignette(root, .28);
  },
  at(t) {
    const r = S.rohan;
    // ---- Rohan ----
    const rohanLive = t < T.meena + .9 || t >= T.back;
    r.L.style.display = rohanLive ? "" : "none";
    r.tb.clock.textContent = t >= T.back ? "2:39 PM" : "2:38 PM";
    if (t < T.back) {
      const ask = t < T.mic2 ? { mic: -9, ask: -9, askDur: 0, note: T.r1 - .1, talk: T.r1, talkEnd: T.r1end, request: "", task: "" }
        : { mic: T.mic2, ask: T.q2, askDur: Q2.dur, note: T.n2, talk: T.r2, talkEnd: T.r3end, request: Q2.text, task: "Q3 रिपोर्ट में मदद" };
      pillAsk(r.sg, t, ask);
    } else {
      pillAsk(r.sg, t, { mic: T.mic3, ask: T.rem, askDur: REM.dur, note: T.n3, talk: T.r4, talkEnd: T.r4end, request: REM.text, task: "4 बजे client को call का reminder" });
    }
    r.ov.vis("r1", t, T.r1 - .1, T.mic2 + .2);
    r.ov.vis("r2", t, T.n2, T.meena);
    r.ov.vis("r3", t, T.n3, DUR + 1);
    r.docs(t >= T.front);
    // Sightgeist's real cursor: the click on the report's tab, label as the core sent it
    ghostCursor(r.ov, t, [[T.cur, { x: CUR.x, y: CUR.y, label: CUR.label, click: true }]], { start: [W / 2, H - 150] });
    // his mouse: to the mic, then away while Sightgeist works; again for the reminder
    const mp = hand(t, [[0, [W / 2 + 160, 380]], [2.6, [W / 2 + 190, 400]], [T.mic2, micR], [T.q2 + 1.6, micR], [T.cur, [W / 2 + 260, 520]], [T.meena, [W / 2 + 280, 540]],
                        [T.back, [W / 2 + 220, 470]], [T.mic3, micR], [T.rem + 1.5, micR], [T.n3, [W / 2 + 160, 520]]], 5);
    r.mouse.at(mp[0], mp[1], clicking(t, [T.mic2, T.mic3]), rohanLive);
    r.sg.look(on(t, T.cur - .2, T.front + .4) ? CUR.x : mp[0], on(t, T.cur - .2, T.front + .4) ? CUR.y : mp[1]);
    // camera: on the note, wide for the click on the tab, into the report and its note
    if (rohanLive) cam2(t, [[0, [1.12, W - 420, 330]], [T.mic2, [1.18, W - 420, 330]], [T.q2 + 1, [1, W / 2, H / 2]], [T.front + .3, [1, W / 2, H / 2]],
      [T.n2 + 1.6, [1.22, W / 2 + 200, 330]], [T.meena + .9, [1.3, W / 2 + 230, 330]], [T.back, [1.26, W / 2, H - 200]], [T.rem + 1.5, [1.14, W / 2, H - 230]],
      [T.n3 + 1.2, [1.22, W - 420, 300]], [DUR, [1.26, W - 420, 300]]], [[r.L, 1]]);
    // ---- Meena: the ghost flies in from Rohan's report ----
    const m = S.meena;
    ghostFly(m.L, ghost, t, T.meena, T.meena + .9);
    if (t < T.meena) m.L.style.display = "none";
    m.L.style.zIndex = 2;
    pillAsk(m.sg, t, { mic: -9, ask: -9, askDur: 0, note: T.meena + .3, talk: T.mT, talkEnd: T.mT + MSAY, request: "", task: "" });
    m.ov.vis("m", t, T.meena + .3, DUR + 1);
    m.sg.look(W - 400, 300);
    m.mouse.at(760, 640, false, true);
    if (on(t, T.meena, T.ananya + .7)) cam2(t, [[T.meena, [1.05, W / 2, H / 2]], [T.mT + 1.2, [1.05, W / 2, H / 2]], [T.mT + 3.5, [1.22, W - 480, 420]], [T.ananya + .7, [1.26, W - 480, 420]]], [[m.L, 1]]);
    // ---- Ananya and Aditya: wipes ----
    const a = S.ananya, d = S.aditya;
    a.L.style.zIndex = 3; d.L.style.zIndex = 4; r.L.style.zIndex = t >= T.back ? 5 : 1;
    if (t < T.back + .6) { wipe(a.L, bar, t, T.ananya, T.ananya + .55); wipe(d.L, bar, t, T.aditya, T.aditya + .55); }
    if (t < T.ananya) a.L.style.display = "none";
    if (t < T.aditya) d.L.style.display = "none";
    if (t >= T.back + .6) m.L.style.display = "none";
    if (t >= T.back + .6 || SKIP_AD) { a.L.style.display = "none"; d.L.style.display = "none"; }
    if (t >= T.back) wipe(r.L, bar, t, T.back, T.back + .55);
    pillAsk(a.sg, t, { mic: -9, ask: -9, askDur: 0, note: T.ananya + .2, talk: T.aT, talkEnd: T.aT + ASAY, request: "", task: "" });
    pillAsk(d.sg, t, { mic: -9, ask: -9, askDur: 0, note: T.aditya + .2, talk: T.dT, talkEnd: T.dT + DSAY, request: "", task: "" });
    a.ov.vis("a", t, T.ananya + .2, DUR + 1); d.ov.vis("d", t, T.aditya + .2, DUR + 1);
    a.sg.look(W - 300, 200); d.sg.look(W - 300, 240);
    a.mouse.at(-50, -50, false, false); d.mouse.at(-50, -50, false, false);
    if (on(t, T.ananya, T.aditya + .6)) cam2(t, [[T.ananya, [1.12, W - 470, 300]], [T.aditya + .6, [1.22, W - 470, 290]]], [[a.L, 1]], (u) => u);
    if (on(t, T.aditya, T.back + .6)) cam2(t, [[T.aditya, [1.1, W - 470, 330]], [T.back + .6, [1.2, W - 470, 330]]], [[d.L, 1]], (u) => u);
    tags[0](t, T.meena + .5, Math.min(T.ananya, T.back)); tags[1](t, T.ananya + .3, T.aditya); tags[2](t, T.aditya + .3, T.back);
    // ---- captions: each line in its own script, English small under it ----
    cap(t, [
      [T.r1, T.r1end + .2, "मैं आपकी स्क्रीन देख सकता हूँ और उस पर काम कर सकता हूँ:", "I can see your screen and work on it:", "sg"],
      said(Q2, T.q2, .3),
      [T.cur + .1, T.r2 - .1, "", ""],
      [T.r2, T.r3 + .1, "हाँ बिल्कुल — आपकी \"Q3 Regional Sales Review\" (23 पेज) खुली है।", "Yes, of course: your \"Q3 Regional Sales Review\" (23 pages) is open.", "sg"],
      [T.r3 + .1, T.r3end + .45, "इसमें क्या करूँ?", "What shall I do in it?", "sg"],
      [T.mT, T.mT + 5.3, "இப்போது உங்கள் டெர்மினலில் deploy தோல்வியடைந்திருக்கிறது — \"dist\" ஃபோல்டர் இல்லை என்று error வருகிறது.", "Your deploy in the terminal has just failed: the error says there's no \"dist\" folder.", "sg"],
      [T.mT + 5.3, T.mT + MSAY + .3, "அதைச் சரி செய்யட்டுமா?", "Shall I fix it?", "sg"],
      [T.aT, T.aT + ASAY + .25, "আমি আপনার স্ক্রিন দেখে কাজ করতে পারি —", "I can see your screen and do the work —", "sg"],
      [T.dT, T.dT + DSAY + .25, "मी तुझ्या स्क्रीनवर काम करून देऊ शकतो —", "I can do the work on your screen for you —", "sg"],
      said(REM, T.rem, .3),
      [T.r4, T.r4end + .4, "हो गया — आज 4:00 बजे \"Client को call करना\" का रिमाइंडर सेट है।", "Done: a reminder to \"call the client\" is set for 4:00 today.", "sg"],
    ].filter((c) => c[2]));
  },
});
