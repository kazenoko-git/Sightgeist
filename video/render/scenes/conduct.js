/* 3. Sightgeist runs the trailer. After the silence, still black: the pill appears and its request
 * reads "Check lights, camera, then play Vivaldi's Winter on the piano." The scene's lights come up,
 * a camera beat (a focus pull and a shutter), then Sightgeist's cursor with its real labels
 * ("Getting the music", "Playing 3255 notes", out/piano4) and the real piano page playing its real
 * plan from the owner's own vivaldi-winter.mid, with the piano roll. cut.py crossfades the piano into
 * the quartet's Winter; then black, and the Windows boot.
 * (The lights and camera are the trailer's own effects: in its run Sightgeist said it couldn't
 * find lights or a camera on that screen, so nothing here is labelled as its doing.) */
const P1 = SG.piano4.turns[0], P2 = SG.piano4.turns[1];
// its cursor, turn 1: "Open Lights", "Open Camera", "Getting the music", "Playing 3255 notes"; turn 2: the music again
const C1 = P1.cursor, C2 = P2.cursor;
const T = { pill: .5, ask: .8, askDur: 2.3 };
T.lights = T.ask + T.askDur + .5; T.cam = T.lights + 1.3; T.get1 = T.cam + 1.2; T.play1 = T.get1 + .6;
T.ask2 = T.play1 + 1.9; T.ask2Dur = 1.7; T.get2 = T.ask2 + T.ask2Dur + .45; T.play2 = T.get2 + .55;
const DUR = T.play2 + 6.8;
const FAST = .6;   // the first play: the plan at its 1x tempo (the 0.6x run's times x 0.6)
let stage, glow, sg, ov, win, frame, w, timeline, idx = 0, idx1 = 0, held = new Set(), released = false, oct = 0, flashEl, blurEl;
const KEY = (k) => k === "left" ? "ArrowLeft" : k === "right" ? "ArrowRight" : k;

scene({
  dur: DUR,
  cues: [
    { at: T.pill, file: "sfx/swish.wav", gain: -28 },
    { at: T.ask + .3, file: "sfx/type.wav", gain: -28, dur: T.askDur - .4, fadeout: .1 },
    { at: T.lights + .3, file: "sfx/switch.wav", gain: -14 },
    { at: T.cam + .55, file: "sfx/shutter.wav", gain: -16 },
    { at: T.play1, file: "sfx/winter_piano4_fast.wav", gain: -3, dur: T.ask2 - T.play1 + .1, fadeout: .25 },
    { at: T.ask2 + .3, file: "sfx/type.wav", gain: -28, dur: T.ask2Dur - .4, fadeout: .1 },
    { at: T.play2, file: "sfx/winter_piano4.wav", gain: -1, dur: DUR - T.play2, fadeout: 2.4, piano: true },
  ],
  async build(root) {
    timeline = await fetch("/video/out/piano4/timeline.json").then((r) => r.json());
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
  },
  at(t) {
    const pv = p(t, T.pill, T.pill + .4);
    sg.host.style.transform = `translateY(${(1 - POP(pv)) * 30}px) scale(${.9 + .1 * POP(pv)})`;
    if (t < T.ask2) pillAsk(sg, t, { mic: T.pill + .1, ask: T.ask, askDur: T.askDur, note: T.play1 + 99, talk: 99, talkEnd: 99, request: P1.request, task: "Lights, camera, Winter", keepText: 2.4 });
    else pillAsk(sg, t, { mic: T.ask2 - .1, ask: T.ask2, askDur: T.ask2Dur, note: T.play2 + 99, talk: 99, talkEnd: 99, request: P2.request, task: "Play Winter at 0.6x", keepText: 1.2 });
    sg.look(t > T.get1 ? W / 2 : W / 2 + 60 * Math.sin(t), t > T.get1 ? 360 : 300);
    // lights, then camera: on its "Open Lights" and "Open Camera"
    glow.style.opacity = SOFT(p(t, T.lights + .3, T.lights + 1.3));
    const fp = p(t, T.cam + .1, T.cam + .7);
    const focusing = on(t, T.cam + .1, T.cam + .7);
    stage.style.filter = focusing ? `blur(${6 * Math.sin(Math.PI * fp)}px)` : "none";
    flashEl.style.opacity = on(t, T.cam + .55, T.cam + .8) ? .22 * (1 - p(t, T.cam + .55, T.cam + .8)) : 0;
    ghostCursor(ov, t, [[T.lights, { label: C1[0].label, x: W / 2 - 330, y: 240 }], [T.cam, { label: C1[1].label, x: W / 2 + 300, y: 260 }],
      [T.get1, { label: C1[2].label, x: W / 2 + 60, y: 380 }], [T.get1 + .3, { label: C1[3].label }],
      [T.get2, { label: C2[0].label, x: W / 2 - 60, y: 420 }], [T.get2 + .3, { label: C2[1].label }]], { hideAt: T.play2 + 2.2, start: [W / 2, H - 150] });
    // the piano page; the keys exactly as play_midi planned (first at 1x, cut short by the second ask)
    const wo = SOFT(p(t, T.get1 + .2, T.get1 + .7));
    win.style.opacity = wo;
    win.style.transform = `translateY(${(1 - wo) * 24}px) scale(${.96 + .04 * wo})`;
    w.__t = t * 1000;
    const send = (k, press) => { w.dispatchEvent(new w.KeyboardEvent(press ? "keydown" : "keyup", { key: KEY(k), bubbles: true })); if (press) held.add(k); else held.delete(k); if (press && k === "right") oct++; if (press && k === "left") oct--; };
    if (on(t, T.play1, T.ask2)) {
      const pt = (t - T.play1) / FAST + timeline[0][0] - .05;
      while (idx1 < timeline.length && timeline[idx1][0] <= pt) { const [, , k, press] = timeline[idx1++]; send(k, press); }
    } else if (t >= T.ask2 && !released) { released = true; for (const k of [...held]) if (k !== "left" && k !== "right") send(k, false);
      while (oct > 0) { send("left", true); send("left", false); } while (oct < 0) { send("right", true); send("right", false); } }   // back to the octave it started in
    if (t >= T.play2) {
      if (idx === 0) { held.clear(); }
      const pt = t - T.play2 + timeline[0][0] - .05;
      while (idx < timeline.length && timeline[idx][0] <= pt) { const [, , k, press] = timeline[idx++]; send(k, press); }
    }
    if (w.__raf) { const f = w.__raf; w.__raf = null; f(w.__t); }
    stage.style.transformOrigin = "50% 45%";
    stage.style.transform = focusing ? `scale(${1 + .03 * Math.sin(Math.PI * fp)})` : `scale(${1 + .05 * p(t, T.play2, DUR)})`;
    sg.host.style.opacity = Math.min(1, pv * 2) * (1 - .6 * p(t, T.play2 + 1, T.play2 + 2));
  },
});
