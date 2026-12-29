/* 8. The call: a teenager at night, the chat window (Persistent mode), then a call.
 * Both of Sightgeist's answers are out/teen2, word for word; the voice is trimmed at sentence ends. */
const T1 = SG.teen2.turns[0], T2 = SG.teen2.turns[1];
const V1 = SG.voices.teen1, V2 = SG.voices.teen2;
const CUT4 = 3.2;  // reply-4 up to "I'm right here with you."
const T = { mic: .8, ask: 1.1 };
T.send = T.ask + V1.dur + .3; T.reply = T.send + 1.2; T.talk1 = T.reply + .1; T.talk1End = T.talk1 + T1.clips[0].dur;
T.call = T.talk1End + .5; T.listen = T.call + .5; T.ask2 = T.listen + .4; T.said2 = T.ask2 + V2.dur + .2;
T.speak = T.said2 + 1.1; T.c4 = T.speak + T2.clips[0].dur; T.end = T.c4 + CUT4;
T.fade = T.end + .5;
const DUR = T.fade + 3.6;
let cam, sg, mouse, sub, card, help, dim, callBtn, micBtn;
const X = W - 560, Y = 76, WW = 430, HH = 640;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -32, dur: DUR },
    { at: T.mic, file: "sfx/click.wav", gain: -10 }, { at: T.ask, file: V1.file },
    { at: T.talk1, file: T1.clips[0].file },
    { at: T.call, file: "sfx/click.wav", gain: -10 },
    { at: T.ask2, file: V2.file },
    { at: T.speak, file: T2.clips[0].file }, { at: T.c4, file: T2.clips[1].file, dur: CUT4 + .15 },
    { at: T.fade + .3, file: "sfx/tone.wav", gain: -18 },
  ],
  build(root) {
    cam = h("div", { style: { position: "absolute", inset: 0, filter: "brightness(.9) saturate(.9) hue-rotate(-6deg)" } });
    root.append(cam);
    cam.append(wallpaper("night"), macWidgets({ city: "Lucknow", temp: "11°", sky: "Clear", hi: "H:21° L:9°", hour: 11, minute: 48 }),
      macMenuBar({ app: "Sightgeist", menus: ["File", "Edit", "View", "Window", "Help"], clock: "Tue 29 Dec  11:48 PM", weather: "11°C", tint: "rgba(0,0,0,.35)" }));
    sg = new Sightgeist(cam, { x: X, y: Y, w: WW, h: HH });
    sg.set({ expanded: true, page: "chat" });
    sg.text("", "Message Sightgeist");
    mouse = new Mouse(cam);
    sub = subtitles(root, { x: 470, bottom: 330, max: 640 });
    card = nameCard(root, "Ishaan, 16", "Lucknow", "English", { x: 120, y: 470 });
    dim = h("div", { style: { position: "absolute", inset: 0, background: "#000", zIndex: 97, opacity: 0 } });
    help = h("div", { text: "Struggling? In India, call Tele-MANAS on 14416, free and 24/7.", style: { position: "absolute", left: 0, right: 0, bottom: "70px", zIndex: 98,
      textAlign: "center", font: "500 26px -apple-system, sans-serif", color: "#e8e8f0", opacity: 0 } });
    root.append(dim, help);
    const r = (sel) => { const b = sg.root.querySelector(sel).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
    callBtn = r("#call"); micBtn = r("#mic");
  },
  at(t) {
    card(t, .3, 3.8);
    const mp = track(t, [[0, [700, 520]], [.2, [700, 520]], [T.mic - .05, micBtn], [T.send + .3, micBtn], [T.send + 1.2, [X - 80, 600]],
      [T.call - .5, [X - 60, 640]], [T.call - .05, callBtn], [T.call + .5, callBtn], [T.call + 1.5, [X - 120, 700]]]);
    mouse.at(mp[0], mp[1], on(t, T.mic - .05, T.mic + .12) || on(t, T.call - .05, T.call + .12));
    // the chat
    const list = [];
    if (t >= T.send) list.push({ role: "user", text: T1.request });
    if (on(t, T.send + .25, T.reply)) list.push({ role: "assistant", typing: true });
    if (t >= T.reply) list.push({ role: "assistant", text: T1.replies[0] });
    if (t >= T.said2) list.push({ role: "user", text: T2.request });
    if (t >= T.speak) list.push({ role: "assistant", text: T2.replies[0] });
    sg.bubbles(list);
    const listening = on(t, T.mic, T.send) || on(t, T.listen, T.said2);
    const calling = t >= T.call;
    sg.only({ expanded: true, calling, listening, thinking: on(t, T.said2, T.speak), talking: on(t, T.talk1, T.talk1End) || on(t, T.speak, T.end), speak: true, openmic: calling });
    sg.host.style.setProperty("--level", listening && (on(t, T.ask, T.ask + V1.dur) || on(t, T.ask2, T.ask2 + V2.dur)) ? .3 + .4 * Math.abs(Math.sin(t * 10)) : 0);
    if (!calling) sg.text(on(t, T.ask + .3, T.send) ? typed(T1.request, t, T.ask + .3, T1.request.length / (V1.dur - .2)) : "", listening ? "Listening…" : "Message Sightgeist");
    const secs = Math.max(0, Math.floor(t - T.call));
    const plain = (s) => { const x = s.replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim(); return x.length > 160 ? x.slice(0, 159) + "…" : x; };
    sg.call({ time: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`,
      state: t < T.listen ? "Connecting…" : on(t, T.said2, T.speak) ? "Thinking…" : on(t, T.speak, T.end) ? "Speaking" : t >= T.end ? "Your turn" : "Listening",
      caption: t >= T.speak ? plain(T2.replies[0]) : t >= T.said2 ? plain(T2.request) : "", who: t >= T.speak ? "Sightgeist" : "You" });
    sg.look(mouse.x, mouse.y);
    camera(cam, t, [[0, [1, W / 2, H / 2]], [1.2, [1, W / 2, H / 2]], [T.send + .5, [1.12, X + WW / 2 - 200, Y + HH / 2]], [DUR, [1.16, X + WW / 2 - 200, Y + HH / 2]]]);
    dim.style.opacity = .78 * p(t, T.fade, T.fade + 1.2);
    help.style.opacity = fade(t, T.fade + .5, DUR, .8, .4);
    sub(t, [[T.talk1, T.talk1 + 1.7, "Hey, I'm really glad you reached out."], [T.talk1 + 1.7, T.talk1End, "I'm here to listen — you can talk to me about whatever's on your mind, no judgment."],
            [T.speak, T.speak + T2.clips[0].dur, "I hear you — school can feel like a lot, and feeling alone on top of that is really heavy."],
            [T.c4, T.c4 + 2.0, "You're not bothering me at all by sharing this."], [T.c4 + 2.0, T.end, "I'm right here with you."]]);
  },
});
