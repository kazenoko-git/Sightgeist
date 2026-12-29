/* 3. Sightgeist runs the trailer. After the silence, still black: the pill appears and its request
 * reads "Check lights, camera, then play Vivaldi's Winter on the piano at 0.6x speed." The scene's lights come up,
 * a camera beat (a focus pull and a shutter), then Sightgeist's cursor with its real labels
 * ("Open Home", "Open Camera", "Getting the music", "Playing 3255 notes", out/piano5) and the real piano page playing its real
 * plan from the owner's own vivaldi-winter.mid, with the piano roll. cut.py crossfades the piano into
 * the quartet's Winter; then black, and the Windows boot.
 * (The lights and camera are the trailer's own effects: in its run Sightgeist said it couldn't
 * find lights or a camera on that screen, so nothing here is labelled as its doing.) */
const P = SG.piano5.turns[0];
// its cursor: "Open Home", "Open Camera", "Getting the music", "Playing 3255 notes" (out/piano5)
const C = P.cursor;
const T = { pill: .1, ask: .3, askDur: 2.6 };
T.lights = T.ask + T.askDur + .4; T.cam = T.lights + 1.2; T.get = T.cam + 1.1; T.play = T.get + .6;
// the hand-off: the plan's bar 3 downbeat (16 eighths of .357 s, where the third voice comes in);
// cut.py's one take of the quartet starts there, at the same bar of its recording (6.655 s), at the piano's tempo
const HAND = 5.714;
const DUR = T.play + HAND + 1.9;
let stage, glow, sg, ov, win, frame, w, timeline, idx = 0, flashEl, blurEl, black;
const KEY = (k) => k === "left" ? "ArrowLeft" : k === "right" ? "ArrowRight" : k;

scene({
  dur: DUR,
  cues: [
    { at: T.pill, file: "sfx/swish.wav", gain: -28 },
    { at: T.ask + .3, file: "sfx/type.wav", gain: -28, dur: T.askDur - .4, fadeout: .1 },
    { at: T.lights + .3, file: "sfx/rec_switch.wav", gain: -10 },
    { at: T.cam + .55, file: "sfx/rec_shutter.wav", gain: -12 },
    { at: T.play, file: "sfx/winter_piano5.wav", gain: -1, dur: HAND + .55, fadeout: .55, piano: true },
  ],
  async build(root) {
    timeline = await fetch("/video/out/piano5/timeline.json").then((r) => r.json());
    root.style.background = "#000";
    stage = h("div", { style: { position: "absolute", inset: 0 } });
    root.append(stage);
    glow = h("div", { style: { position: "absolute", inset: 0, opacity: 0,
      background: "radial-gradient(900px 600px at 50% 42%, #3a2414 0%, #1a100a 45%, #070504 100%)" } });
    stage.append(glow);
    // the real piano page in a plain floating window, its clock tied to the video's
    win = h("div", { style: { position: "absolute", left: W / 2 - 560 + "px", top: "60px", width: "1120px", height: "630px", borderRadius: "16px", overflow: "hidden",
      boxShadow: "0 40px 120px rgba(0,0,0,.7), 0 0 0 1px rgba(255,255,255,.07)", opacity: 0 } });
    const html = (await fetch("/site/public/piano.html").then((r) => r.text())).replaceAll('"/icon.png"', '"/site/public/icon.png"')
      .replace("<head>", `<head><script>window.__t=0;performance.now=()=>window.__t;window.requestAnimationFrame=(f)=>{window.__raf=f;return 1};<\/script>`);
    frame = h("iframe", { style: { position: "absolute", left: 0, top: 0, width: "1536px", height: "864px", border: 0, transformOrigin: "0 0", transform: `scale(${1120 / 1536})` } });
    frame.srcdoc = html;
    const loaded = new Promise((r) => frame.addEventListener("load", r, { once: true }));
    win.append(frame);
    stage.append(win);
    await loaded;
    w = frame.contentWindow;
    sg = new Sightgeist(stage, { x: W / 2 - 220, y: H - 120 });
    ov = new Overlay(stage);
    blurEl = stage;
    flashEl = h("div", { style: { position: "absolute", inset: 0, background: "#fff", opacity: 0, pointerEvents: "none", zIndex: 200 } });
    root.append(flashEl);
    black = h("div", { style: { position: "absolute", inset: 0, background: "#000", opacity: 0, pointerEvents: "none", zIndex: 210 } });
    root.append(black);
  },
  at(t) {
    const pv = p(t, T.pill, T.pill + .35);
    sg.host.style.transform = `translateY(${(1 - POP(pv)) * 30}px) scale(${.9 + .1 * POP(pv)})`;
    pillAsk(sg, t, { mic: T.pill + .05, ask: T.ask, askDur: T.askDur, note: T.play + 99, talk: 99, talkEnd: 99, request: P.request, task: "Lights, camera, Winter", keepText: 2.4 });
    sg.look(t > T.get ? W / 2 : W / 2 + 60 * Math.sin(t), t > T.get ? 360 : 300);
    // lights, then camera: on its "Open Home" and "Open Camera"
    glow.style.opacity = SOFT(p(t, T.lights + .3, T.lights + 1.3));
    const fp = p(t, T.cam + .1, T.cam + .7);
    const focusing = on(t, T.cam + .1, T.cam + .7);
    stage.style.filter = focusing ? `blur(${6 * Math.sin(Math.PI * fp)}px)` : "none";
    flashEl.style.opacity = on(t, T.cam + .55, T.cam + .8) ? .22 * (1 - p(t, T.cam + .55, T.cam + .8)) : 0;
    ghostCursor(ov, t, [[T.lights, { label: C[0].label, x: W / 2 - 330, y: 240 }], [T.cam, { label: C[1].label, x: W / 2 + 300, y: 260 }],
      [T.get, { label: C[2].label, x: W / 2 + 60, y: 380 }], [T.get + .3, { label: C[3].label }]], { hideAt: T.play + 2.4, start: [W / 2, H - 150] });
    // the piano page; the keys exactly as play_midi planned, at the 0.6x asked for
    const wo = SOFT(p(t, T.get + .2, T.get + .7));
    win.style.opacity = wo;
    win.style.transform = `translateY(${(1 - wo) * 24}px) scale(${.96 + .04 * wo})`;
    w.__t = t * 1000;
    const send = (k, press) => w.dispatchEvent(new w.KeyboardEvent(press ? "keydown" : "keyup", { key: KEY(k), bubbles: true }));
    if (t >= T.play) {
      const pt = t - T.play + timeline[0][0] - .05;
      while (idx < timeline.length && timeline[idx][0] <= pt) { const [, , k, press] = timeline[idx++]; send(k, press); }
    }
    if (w.__raf) { const f = w.__raf; w.__raf = null; f(w.__t); }
    stage.style.transformOrigin = "50% 45%";
    stage.style.transform = focusing ? `scale(${1 + .03 * Math.sin(Math.PI * fp)})` : `scale(${1 + .05 * p(t, T.play, DUR)})`;
    sg.host.style.opacity = Math.min(1, pv * 2) * (1 - .6 * p(t, T.play + 1, T.play + 2));
    black.style.opacity = SOFT(p(t, DUR - .75, DUR - .05));
  },
});
