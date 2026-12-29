/* 9. The night before the exam. A student's revision PDF (pages/notes.html, the page its run saw)
 * on a dark Windows desktop, 11:48 PM. She asks; Sightgeist draws its four steps over the page
 * (out/student turn 1, the notes where and as they were drawn) and says its first sentence.
 * She opens the chat and taps the call button; on the call she asks why sin θ becomes θ and
 * it answers by voice (turn 3, a call turn: on a call it speaks, it doesn't draw). Then relief. */
const S1 = SG.student.turns[0], S3 = SG.student.turns[2];
const Q1 = SG.voices["s-q1"], Q3 = SG.voices["s-q3"], OK = SG.voices["s-ok"];
// out/student/events.json, turn 1's four notes (their text as drawn). Sightgeist said "next to the
// page", but its run drew two of them over the text; here they stand in a column in the page's
// right margin, in order, and the PDF is at 80% so the margin is wide enough
const NOTES = [{ id: "n1", x: 1148, y: 36, w: 372 }, { id: "n2", x: 1148, y: 206, w: 372 }, { id: "n3", x: 1148, y: 340, w: 372 }, { id: "n4", x: 1148, y: 520, w: 372 }];
const T = { mic: .35, ask: .6 };
T.think = T.ask + Q1.dur + .1; T.draw = T.think + .55; T.r1 = T.draw + .15; T.r1end = T.r1 + S1.clips[0].dur;
T.open = T.r1end + .25; T.call = T.open + .65; T.conn = T.call + .4;
T.q3 = T.conn + .25; T.think3 = T.q3 + Q3.dur + .1; T.r7 = T.think3 + .35; T.r7end = T.r7 + S3.clips[0].dur;
T.ok = T.r7end + .25;
const DUR = T.ok + OK.dur + .5;
const CX = 14, CY = 40, CW = 400, CH = 600;  // the chat in the left margin, clear of the page and the notes
// her words appear on the call screen as she says them, never ahead of her voice
const QW = Q3.text.split(" ");
const heard = (t) => QW.slice(0, Math.max(1, Math.ceil(QW.length * p(t, T.q3 + .15, T.q3 + Q3.dur - .1)))).join(" ");
let L, sg, chat, ov, mouse, cap, tagS, tb, micAt, callAt, pillAt, room;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -26, dur: DUR, fadein: .4 },
    { at: T.mic, file: "sfx/click.wav", gain: -16 },
    { at: T.ask, file: Q1.file, voice: true },
    { at: T.draw, file: "sfx/tone.wav", gain: -28 },
    { at: T.r1, file: S1.clips[0].file, voice: true, sg: true },
    { at: T.open, file: "sfx/click.wav", gain: -16 },
    { at: T.call, file: "sfx/click.wav", gain: -15 },
    { at: T.q3, file: Q3.file, voice: true },
    { at: T.r7, file: S3.clips[0].file, voice: true, sg: true },
    { at: T.ok, file: OK.file, voice: true },
  ],
  async build(root) {
    room = h("div", { style: { position: "absolute", inset: 0 } });
    root.append(room);
    L = h("div", { style: { position: "absolute", inset: 0, overflow: "hidden", background: "#111" } });
    room.append(L);
    const frame = h("iframe", { src: "/video/pages/notes.html", style: { position: "absolute", left: 0, top: 0, width: W + "px", height: H - 48 + "px", border: 0 } });
    const loaded = new Promise((r) => frame.addEventListener("load", r, { once: true }));
    L.append(frame);
    tb = taskbar11({ apps: ["taskview", "files", "browser", "notes", "sightgeist"], running: ["browser", "sightgeist"], active: "browser", time: "11:48 PM", weather: "14°C", sky: "Clear" });
    L.append(tb);
    await loaded;
    frame.contentDocument.querySelector(".pg").style.zoom = .8;
    frame.contentDocument.querySelector(".tb span:nth-child(3)").textContent = "80%";
    sg = new Sightgeist(L, { x: W / 2 - 220, y: H - 48 - 82 });
    chat = new Sightgeist(L, { x: CX, y: CY, w: CW, h: CH });
    chat.set({ expanded: true, page: "chat" });
    chat.bubbles([{ role: "user", text: S1.request }, { role: "assistant", text: S1.replies[0].split("\n\n")[0] }]);
    chat.text("", "Message Sightgeist");
    const c = chat.root.querySelector("#call").getBoundingClientRect();
    callAt = [c.left + c.width / 2, c.top + c.height / 2];
    ov = new Overlay(L);
    // a column in the right margin, in order, each under the last
    let y0 = 24;
    for (const n of NOTES) {
      const el = ov.place(n.id, S1.notes.find((x) => x.id === n.id).text, { x: n.x, y: n.y });
      Object.assign(el.style, { width: n.w + "px", maxWidth: n.w + "px", left: n.x + "px", top: y0 + "px" });
      y0 += el.offsetHeight + 12;
    }
    window.__notesBottom = y0;
    mouse = new Mouse(L, true);
    micAt = micOf(sg);
    const pb = sg.root.querySelector("#prompt").getBoundingClientRect();
    pillAt = [pb.left + 120, pb.top + pb.height / 2];
    cap = captions(root, { bottom: 138 });
    tagS = tag(root, "Kavya, 17", "Jaipur", "English", { y: 110 });
    // the night: a cool screen glow, a vignette
    root.append(h("div", { style: { position: "absolute", inset: 0, zIndex: 180, pointerEvents: "none", background: "radial-gradient(120% 90% at 50% 45%, transparent 55%, rgba(4,8,20,.55) 100%)" } }));
  },
  at(t) {
    if (!window.__stacked) {   // restack once the maths has its real height
      window.__stacked = 1; let y0 = 24;
      for (const n of NOTES) { const el = ov.notes.get(n.id); el.style.top = y0 + "px"; y0 += Math.max(el.offsetHeight, el.scrollHeight) + 12; }
    }
    tagS(t, .2, 4.2);
    // she asks with the pill
    const pre = t < T.open;
    pillAsk(sg, t, { mic: T.mic, ask: T.ask, askDur: Q1.dur, note: T.draw, talk: T.r1, talkEnd: T.r1end, request: S1.request, task: "Explain physics derivation", keepText: .2 });
    sg.host.style.display = pre ? "" : "none";
    for (const n of NOTES) ov.vis(n.id, t, T.draw, DUR + 1);
    // then opens the chat and taps the call button; the chat becomes the call screen
    chat.host.style.display = pre ? "none" : "";
    chat.host.style.opacity = p(t, T.open, T.open + .2);
    chat.host.style.transform = `translateY(${(1 - POP(p(t, T.open, T.open + .3))) * 20}px)`;
    const calling = t >= T.call, speaking = on(t, T.r7, T.r7end);
    const listening = on(t, T.q3, T.think3), thinking = on(t, T.think3, T.r7);
    chat.only({ expanded: true, calling, talking: speaking, listening, thinking, speak: true });
    const secs = Math.max(0, Math.floor(t - T.call));
    chat.call({ time: `0:${String(secs).padStart(2, "0")}`, state: t < T.conn ? "Connecting…" : speaking ? "Speaking" : listening ? "Listening…" : thinking ? "Thinking…" : "Your turn",
      caption: t >= T.r7 ? S3.replies[0].split(". ")[0] + "." : t >= T.q3 + .15 ? heard(t) : "", who: t >= T.r7 ? "Sightgeist" : "You" });
    chat.host.style.setProperty("--level", listening ? .3 + .4 * Math.abs(Math.sin(t * 10)) : 0);
    const mp = hand(t, [[0, [W / 2 - 180, 420]], [.1, [W / 2 - 180, 420]], [T.mic, micAt], [T.ask + 1.4, micAt], [T.draw + .4, [W / 2 - 40, 380]],
      [T.open - .1, pillAt], [T.open + .2, pillAt], [T.call, callAt], [T.call + .6, callAt], [DUR, [callAt[0] + 180, callAt[1] - 260]]], 51);
    mouse.at(mp[0], mp[1], clicking(t, [T.mic, T.open, T.call]));
    sg.look(...(on(t, T.think, T.r1end) ? [1300, 400] : [mp[0], mp[1]]));
    chat.look(mp[0], mp[1]);
    // the camera reads the page and the notes, then settles on the call
    cam2(t, [[0, [1.25, W / 2 - 120, 330]], [T.think, [1.12, W / 2, 380]], [T.draw + .3, [1.0, W / 2, H / 2]], [T.r1 + 1.6, [1.0, W / 2, H / 2]], [T.r1end, [1.28, 1340, 420]],
      [T.open + .4, [1.02, W / 2, H / 2]], [T.q3 + 1, [1.0, W / 2, H / 2]], [T.ok, [1.0, W / 2, H / 2]], [DUR, [1.05, W / 2, H / 2]]], [[L, 1]]);
    // the last frame: its ghost leaves the call (the outro's ghost lifts off from this exact spot)
    const orb = chat.root.querySelector(".callscreen .orb svg");
    if (orb) { orb.style.visibility = t > DUR - .05 ? "hidden" : ""; }   // at that frame it sits at 131.7, 215.7, 109.2 x 126 (outro.js ORB)
    // the call's own lines appear on the call screen; the .srt files still need them
    if (!window.__callCaps) { window.__callCaps = 1; (window.__caps = window.__caps || []).push(
      { a: T.q3 + .3, b: T.r7, text: Q3.text, en: Q3.english || "", sg: false },
      { a: T.r7, b: T.r7end + .3, text: S3.replies[0].split(". ")[0] + ".", en: "", sg: true }); }
    cap(t, [said(Q1, T.ask, .3), [T.r1, T.r1end + .3, "Here's the idea in four steps — I've put them on your screen next to the page.", "", "sg"],
      said(OK, T.ok, .5)]);  // on the call, the call screen shows its own captions
  },
});
