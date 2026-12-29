/* 6. The piano, on a child's Windows PC. "Can you play the piano?" then "Vivaldi's Winter, please!"
 * Sightgeist's note, voice, task and cursor labels are out/piano3; the keys are its real
 * play_midi plan (out/piano3/timeline.json), pressed on the real piano page
 * (site/public/piano.html, with its piano roll). No "done" screen: the piece keeps going, and
 * the soundtrack's string quartet takes it over (cut.py crossfades them). */
const P1 = SG.piano3.turns[0], P2 = SG.piano3.turns[1];
const K1 = SG.voices.piano1, K2 = SG.voices.pw;
const CUR = P2.cursor, C0 = CUR[0].t;     // "Getting the music" ×2, "Playing 5046 notes"
const T = { mic: .45, ask: .7 };
T.note = T.ask + K1.dur + .55; T.talk = T.note + .1; T.talkEnd = T.talk + P1.clips[0].dur;
T.mic2 = T.talkEnd + .15; T.ask2 = T.mic2 + .25; T.think2 = T.ask2 + K2.dur + .2;
T.cur = T.think2 + .5;                                  // the run's cursor labels, at their own spacing
const at = (i) => T.cur + (CUR[i].t - C0) * .6;
T.open = at(2) - .35; T.play = at(2) + .25;
const DUR = T.play + 8.0;
let cam, sg, ov, mouse, cap, tagK, br, frame, w, timeline, idx = 0, micAt;
const KEY = (k) => k === "left" ? "ArrowLeft" : k === "right" ? "ArrowRight" : k;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR },
    { at: T.mic, file: "sfx/click.wav", gain: -9 }, { at: T.ask, file: K1.file, voice: true },
    { at: T.talk, file: P1.clips[0].file, voice: true, sg: true },
    { at: T.mic2, file: "sfx/click.wav", gain: -9 }, { at: T.ask2, file: K2.file, voice: true },
    { at: T.play, file: "sfx/winter_piano.wav", gain: -1, dur: 6.0, fadeout: 2.6, piano: true },
  ],
  async build(root) {
    timeline = await fetch("/video/out/piano3/timeline.json").then((r) => r.json());
    cam = h("div", { style: { position: "absolute", inset: 0 } });
    root.append(cam);
    cam.append(wallpaper("kids"));
    br = chrome11({ x: 70, y: 16, w: W - 140, hh: H - 48 - 30, maximized: false, dark: false,
      tabs: [{ title: "New Tab", color: "#5f6368" }], url: "" });
    // the real page, its clock tied to the video's (performance.now and its frames)
    const html = (await fetch("/site/public/piano.html").then((r) => r.text())).replaceAll('"/icon.png"', '"/site/public/icon.png"')
      .replace("<head>", `<head><script>window.__t=0;performance.now=()=>window.__t;window.requestAnimationFrame=(f)=>{window.__raf=f;return 1};<\/script>`);
    frame = h("iframe", { style: { position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, display: "none" } });
    frame.srcdoc = html;
    const loaded = new Promise((r) => frame.addEventListener("load", r, { once: true }));
    const blank = h("div", { class: "blank", style: { position: "absolute", inset: 0, background: "#fff" } });
    br.body.append(blank, frame);
    cam.append(br, taskbar11({ dark: false, apps: ["taskview", "files", "browser", "sightgeist"], running: ["browser", "sightgeist"], active: "browser", time: "5:20 PM" }));
    await loaded;
    w = frame.contentWindow;
    sg = new Sightgeist(cam, { x: W / 2 - 220, y: H - 48 - 82 });
    ov = new Overlay(cam);
    ov.place("p1", P1.notes[0].text);
    mouse = new Mouse(cam, true);
    cap = captions(root, { bottom: 60 });
    tagK = tag(root, "Anika, 8", "Bengaluru", "English", { y: 110 });
    micAt = micOf(sg);
  },
  at(t) {
    tagK(t, .2, 3.6);
    const mp = hand(t, [[0, [W / 2 + 160, 420]], [.1, [W / 2 + 160, 420]], [T.mic, micAt], [T.ask + 1.3, micAt], [T.note + .8, [W / 2 + 230, 380]],
      [T.mic2 - .5, [W / 2 + 120, 560]], [T.mic2, micAt], [T.open, micAt], [T.open + 1.2, [W - 260, 700]]], 31);
    mouse.at(mp[0], mp[1], clicking(t, [T.mic, T.mic2]));
    if (t < T.mic2) pillAsk(sg, t, { mic: T.mic, ask: T.ask, askDur: K1.dur, note: T.note, talk: T.talk, talkEnd: T.talkEnd, request: P1.request, task: "पियानो बजाना" });
    else pillAsk(sg, t, { mic: T.mic2, ask: T.ask2, askDur: K2.dur, note: 99, talk: 99, talkEnd: 99, request: P2.request, task: "Play Vivaldi's Winter" });
    ov.vis("p1", t, T.note, T.mic2 + .2);
    // Sightgeist's cursor, with the labels its run sent
    ghostCursor(ov, t, CUR.map((c, i) => [at(i), { label: c.label, ...(i === 0 ? { x: W / 2 + 40, y: 360 } : {}) }]), { hideAt: T.play + 2.6, start: [W / 2, H - 160] });
    // the tab turns into the piano page; then the keys go down exactly as play_midi planned
    const pg = t >= T.open;
    frame.style.display = pg ? "" : "none";
    br.tabEls[0].querySelector(".tt").textContent = pg ? "Sightgeist · piano" : "New Tab";
    br.typeUrl(pg ? "sightgeist.wingit.tech/piano" : "", false, false);
    w.__t = t * 1000;
    const pt = t - T.play + timeline[0][0] - .05;
    while (t >= T.play && idx < timeline.length && timeline[idx][0] <= pt) {
      const [, , k, press] = timeline[idx++];
      w.dispatchEvent(new w.KeyboardEvent(press ? "keydown" : "keyup", { key: KEY(k), bubbles: true }));
    }
    if (w.__raf) { const f = w.__raf; w.__raf = null; f(w.__t); }
    sg.look(...(t > T.open ? [W / 2, 520] : [mouse.x, mouse.y]));
    cam2(t, [[0, [1.06, W / 2, H - 260]], [T.note, [1.0, W / 2, H / 2]], [T.note + 1.2, [1.18, W - 420, 300]], [T.mic2, [1.18, W - 420, 300]], [T.mic2 + .8, [1.08, W / 2, H - 260]],
      [T.open + .2, [1, W / 2, H / 2]], [T.play + 1.5, [1.06, W / 2, H / 2 - 20]], [DUR, [1.3, W / 2, H / 2 + 60]]], [[cam, 1]]);
    cap(t, [said(K1, T.ask, .3), [T.talk, T.talkEnd + .3, "Yes — I can play pieces note by note on the Sightgeist piano page, with real timing.", ""], said(K2, T.ask2, .3)]);
  },
});
