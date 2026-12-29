/* 6. The piano: a child's Mac. "Can you play the piano?" then "Für Elise, please!" Sightgeist's
 * notes, voice and cursor labels are out/piano2; the keys are its real play_midi plan
 * (out/piano2/timeline.json) pressed on the real piano page (site/public/piano.html). */
const P1 = SG.piano2.turns[0], P2 = SG.piano2.turns[1];
const K1 = SG.voices.piano1, K2 = SG.voices.piano2;
const PLAY = 5.2;  // seconds of the piece we show
const T = { mic: .7, ask: 1.0 };
T.note = T.ask + K1.dur + 1.2; T.talk = T.note + .15; T.talkEnd = T.talk + P1.clips[0].dur;
T.mic2 = T.talkEnd + .2; T.ask2 = T.mic2 + .3; T.think2 = T.ask2 + K2.dur + .2;
T.open = T.think2 + 1.0; T.play = T.open + .6; T.stop = T.play + PLAY;
T.note2 = T.stop + .35; T.talk2 = T.note2 + .1;
const DUR = T.talk2 + P2.clips[0].dur + .5;
let cam, sg, ov, mouse, sub, card, br, frame, timeline, idx = 0, micAt;
const KEY = (k) => k === "left" ? "ArrowLeft" : k === "right" ? "ArrowRight" : k;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR },
    { at: T.mic, file: "sfx/click.wav", gain: -9 }, { at: T.ask, file: K1.file },
    { at: T.talk, file: P1.clips[0].file },
    { at: T.mic2, file: "sfx/click.wav", gain: -9 }, { at: T.ask2, file: K2.file },
    { at: T.play, file: "sfx/furelise.wav", gain: -2, dur: PLAY + .3, fadeout: .5 },
    { at: T.talk2, file: P2.clips[0].file },
  ],
  async build(root) {
    timeline = await fetch("/video/out/piano2/timeline.json").then((r) => r.json());
    cam = h("div", { style: { position: "absolute", inset: 0, filter: "saturate(1.12) brightness(1.03)" } });
    root.append(cam);
    cam.append(wallpaper("kids"), macWidgets({ city: "Bengaluru", temp: "23°", sky: "Partly Cloudy", hi: "H:27° L:17°", hour: 5, minute: 20, light: true }),
      macMenuBar({ app: "Finder", clock: "Tue 29 Dec  5:20 PM", weather: "23°C", dark: false, tint: "rgba(255,255,255,.4)" }));
    br = chromeWindow({ x: 150, y: 52, w: W - 300, hh: H - 170, tabs: [{ title: "Sightgeist · piano", icon: `<img src="/site/public/icon.png" width="16" height="16">` }],
      url: "sightgeist.wingit.tech/piano", profile: "K", profileColor: "#ec407a" });
    const html = (await fetch("/site/public/piano.html").then((r) => r.text())).replaceAll('"/icon.png"', '"/site/public/icon.png"');
    frame = h("iframe", { style: { position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 } });
    frame.srcdoc = html;
    const loaded = new Promise((r) => frame.addEventListener("load", r, { once: true }));
    br.body.append(frame);
    cam.append(br);
    await loaded;
    sg = new Sightgeist(cam, { x: W / 2 - 220, y: H - 86 - 62 });
    ov = new Overlay(cam);
    mouse = new Mouse(cam);
    sub = subtitles(root);
    card = nameCard(root, "Kavya, 8", "Bengaluru", "English", { dark: false, x: 40, y: 400 });
    const m = sg.root.querySelector("#mic").getBoundingClientRect();
    micAt = [m.left + m.width / 2, m.top + m.height / 2];
  },
  at(t) {
    card(t, .3, 3.6);
    const mp = track(t, [[0, [700, 420]], [.2, [700, 420]], [T.mic - .05, micAt], [T.ask + 1.5, micAt], [T.note + 1, [840, 380]],
      [T.mic2 - .4, [800, 600]], [T.mic2 - .05, micAt], [T.open, micAt], [T.open + .8, [1180, 700]]]);
    mouse.at(mp[0], mp[1], on(t, T.mic - .05, T.mic + .12) || on(t, T.mic2 - .05, T.mic2 + .12));
    if (t < T.mic2) pillAsk(sg, t, { mic: T.mic, ask: T.ask, askDur: K1.dur, note: T.note, talk: T.talk, talkEnd: T.talkEnd, request: P1.request });
    else {
      pillAsk(sg, t, { mic: T.mic2, ask: T.ask2, askDur: K2.dur, note: T.talk2, talk: T.talk2, talkEnd: T.talk2 + P2.clips[0].dur, request: P2.request, task: "Play Für Elise" });
    }
    sg.look(...(on(t, T.open, T.stop) ? [W / 2, 500] : [mouse.x, mouse.y]));
    // its first answer, then its last
    if (t >= T.note) ov.note(P1.notes[0].id, P1.notes[0].text);
    ov.show(P1.notes[0].id, on(t, T.note, T.think2));
    if (t >= T.note2) ov.note(P2.notes[0].id, P2.notes[0].text);
    ov.show(P2.notes[0].id, t >= T.note2);
    // the browser opens the piano page; the keys go down exactly as play_midi planned
    br.style.opacity = p(t, T.open, T.open + .3);
    br.style.transform = `scale(${.97 + .03 * eo(p(t, T.open, T.open + .3))})`;
    const w = frame.contentWindow;
    const pt = t - T.play + timeline[0][0] - .3;  // start just before the first note
    while (t >= T.play && t < T.stop && idx < timeline.length && timeline[idx][0] <= pt) {
      const [, , k, press] = timeline[idx++];
      w.dispatchEvent(new w.KeyboardEvent(press ? "keydown" : "keyup", { key: KEY(k), bubbles: true }));
    }
    if (t >= T.stop && idx < 1e9) { for (const k of "1234567890qwertyuiopasdfghjklzxcvbnm") w.dispatchEvent(new w.KeyboardEvent("keyup", { key: k })); idx = 1e9; }
    ov.cursor({ x: 700, y: 560, label: t < T.play ? "Getting the music" : "Playing 950 notes", visible: on(t, T.think2 + .3, T.stop) });
    camera(cam, t, [[0, [1, W / 2, H / 2]], [T.open, [1, W / 2, H / 2]], [T.play + .5, [1.18, W / 2, 470]], [T.stop, [1.22, W / 2, 480]], [T.stop + .01, [1, W / 2, H / 2]]]);
    sub(t, []);
  },
});
