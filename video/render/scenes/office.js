/* 9. The office worker, a Mac in light mode, mail open (pages/inbox.html's rows).
 * "Keep an eye on my inbox…" (out/office) and "Remind me at 4 to call the client." (out/ring);
 * later the reminder rings as a call, they answer, and it says it (out/ring, answered). */
const O = SG.office.turns[0], R = SG.ring.turns[0];
const OV = SG.voices.office, RV = SG.voices.remind;
const answered = (R.extra || []).find((e) => e.type === "answered").line;
const T = { mic: .6, ask: .9 };
T.talk = T.ask + OV.dur + 1.1; T.talkEnd = T.talk + O.clips[0].dur;
T.mic2 = T.talkEnd + .3; T.ask2 = T.mic2 + .3; T.note = T.ask2 + RV.dur + 1.0; T.talk2 = T.note + .1; T.talk2End = T.talk2 + R.clips[0].dur;
T.jump = T.talk2End + .4; T.jumpEnd = T.jump + 1.8;
T.ring = T.jumpEnd + .2; T.answer = T.ring + 3.0; T.say = T.answer + .7;
const DUR = T.say + R.clips[1].dur + 1.2;
let cam, sg, chat, ov, mouse, sub, card, clockEl, big, answerAt, micAt;
const CX = W - 500, CY = 110, CW = 420, CH = 600;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR },
    { at: T.mic, file: "sfx/click.wav", gain: -9 }, { at: T.ask, file: OV.file }, { at: T.talk, file: O.clips[0].file },
    { at: T.mic2, file: "sfx/click.wav", gain: -9 }, { at: T.ask2, file: RV.file }, { at: T.talk2, file: R.clips[0].file },
    { at: T.jump, file: "sfx/whoosh.wav", gain: -16 },
    { at: T.ring, file: "sfx/ring.wav", gain: -2, dur: T.answer - T.ring + .05, fadeout: .05 },
    { at: T.answer, file: "sfx/click.wav", gain: -8 },
    { at: T.say, file: R.clips[1].file },
  ],
  build(root) {
    cam = h("div", { style: { position: "absolute", inset: 0, filter: "saturate(.95) contrast(1.02)" } });
    root.append(cam);
    const bar = macMenuBar({ app: "Chrome", menus: ["File", "Edit", "View", "History", "Bookmarks", "Profiles", "Tab", "Window", "Help"], clock: "Tue 29 Dec  1:12 PM",
      weather: "31°C", dark: false, tint: "rgba(255,255,255,.5)" });
    clockEl = bar.clock;
    cam.append(wallpaper("office"), bar);
    const br = chromeWindow({ x: 40, y: 40, w: W - 80, hh: H - 64, tabs: [{ title: "Inbox (3) - Mail", color: "#0b57d0", letter: "M" }, { title: "Q4 targets", color: "#1e8e3e", letter: "S" },
      { title: "Calendar – Today", color: "#4285f4", letter: "31" }], url: "mail.example.com/inbox", profile: "P", profileColor: "#5e35b1" });
    br.body.append(mailApp([["Swiggy", "Your order is on the way", "Track your delivery", "11:42", true], ["HR Team", "Holiday calendar for 2027", "Please find attached", "10:15", true],
      ["Kavya (Design)", "Updated deck for Friday", "Changes on slides 4 and 9", "09:58", true], ["LinkedIn", "You appeared in 14 searches", "See who's looking", "08:30", false]],
      { user: "P", userColor: "#5e35b1", count: 3 }));
    cam.append(br);
    sg = new Sightgeist(cam, { x: W / 2 - 220, y: H - 86 - 62 });
    chat = new Sightgeist(cam, { x: CX, y: CY, w: CW, h: CH });
    chat.set({ expanded: true, page: "chat" });
    chat.ring("⏰ Reminder");
    chat.bubbles([{ nudge: true, kind: "reminder", title: "⏰ Reminder", text: "Call the client" }]);
    chat.text("", "Message Sightgeist");
    ov = new Overlay(cam);
    big = h("div", { style: { position: "absolute", left: W / 2 - 150 + "px", top: H / 2 - 170 + "px", width: "300px", height: "300px", zIndex: 70, opacity: 0 } });
    big.innerHTML = `<svg viewBox="0 0 100 100" width="300" height="300"><circle cx="50" cy="50" r="47" fill="rgba(255,255,255,.88)" stroke="rgba(0,0,0,.08)"/>
      ${Array.from({ length: 12 }, (_, i) => `<line x1="${50 + 40 * Math.sin(i * Math.PI / 6)}" y1="${50 - 40 * Math.cos(i * Math.PI / 6)}" x2="${50 + 44 * Math.sin(i * Math.PI / 6)}" y2="${50 - 44 * Math.cos(i * Math.PI / 6)}" stroke="#333" stroke-width="1.6"/>`).join("")}
      <line class="hr" x1="50" y1="50" x2="50" y2="28" stroke="#222" stroke-width="3.4" stroke-linecap="round"/><line class="mn" x1="50" y1="50" x2="50" y2="15" stroke="#ff8a3d" stroke-width="2.2" stroke-linecap="round"/><circle cx="50" cy="50" r="2.6" fill="#222"/></svg>
      <div class="lbl" style="text-align:center;font:600 30px -apple-system, sans-serif;color:#1d1d1f;margin-top:10px;text-shadow:0 1px 8px rgba(255,255,255,.8)"></div>`;
    cam.append(big);
    mouse = new Mouse(cam);
    sub = subtitles(root);
    card = nameCard(root, "Priya", "Mumbai", "English", { x: 300, y: 560, dark: false });
    const m = sg.root.querySelector("#mic").getBoundingClientRect();
    micAt = [m.left + m.width / 2, m.top + m.height / 2];
    chat.set({ ringing: true });
    const a = chat.root.querySelector(".c-answer").getBoundingClientRect();
    answerAt = [a.left + a.width / 2, a.top + a.height / 2];
    chat.set({ ringing: false });
  },
  at(t) {
    card(t, .3, 3.6);
    const mp = track(t, [[0, [760, 460]], [.2, [760, 460]], [T.mic - .05, micAt], [T.ask + 1.2, micAt], [T.talk + 1, [700, 420]], [T.mic2 - .4, [740, 640]], [T.mic2 - .05, micAt],
      [T.note, micAt], [T.jump, [640, 420]], [T.ring + .6, [640, 420]], [T.answer - .05, answerAt], [DUR, [answerAt[0] - 90, answerAt[1] + 60]]]);
    mouse.at(mp[0], mp[1], [T.mic, T.mic2, T.answer].some((c) => on(t, c - .05, c + .12)));
    if (t < T.mic2) pillAsk(sg, t, { mic: T.mic, ask: T.ask, askDur: OV.dur, note: T.talk, talk: T.talk, talkEnd: T.talkEnd, request: O.request, task: "Monitor inbox for Arjun emails" });
    else pillAsk(sg, t, { mic: T.mic2, ask: T.ask2, askDur: RV.dur, note: T.note, talk: T.talk2, talkEnd: T.talk2End, request: R.request });
    sg.look(mouse.x, mouse.y);
    if (t >= T.note) ov.note(R.notes[0].id, R.notes[0].text);
    ov.show(R.notes[0].id, on(t, T.note, T.jump + .2));
    // later: the clock runs from 1:12 to 4:00
    const k = ease(p(t, T.jump, T.jumpEnd - .3));
    const mins = Math.round(lerp(13 * 60 + 12, 16 * 60, k));
    const hh = Math.floor(mins / 60), mm = mins % 60;
    clockEl.textContent = `Tue 29 Dec  ${hh > 12 ? hh - 12 : hh}:${String(mm).padStart(2, "0")} PM`;
    big.style.opacity = fade(t, T.jump, T.jumpEnd, .25, .3);
    big.style.transform = `scale(${.9 + .1 * eo(p(t, T.jump, T.jump + .3))})`;
    big.querySelector(".hr").setAttribute("transform", `rotate(${(hh % 12 + mm / 60) * 30} 50 50)`);
    big.querySelector(".mn").setAttribute("transform", `rotate(${mm * 6} 50 50)`);
    big.querySelector(".lbl").textContent = `${hh > 12 ? hh - 12 : hh}:${String(mm).padStart(2, "0")} PM`;
    // it calls: the incoming screen, Answer, then it says the reminder
    const showChat = t >= T.ring;
    chat.host.style.display = showChat ? "" : "none";
    sg.host.style.display = showChat ? "none" : "";  // the pill opens into the chat to ring
    chat.host.style.opacity = p(t, T.ring, T.ring + .25);
    chat.host.style.transform = `translateY(${(1 - eo(p(t, T.ring, T.ring + .3))) * 16}px)`;
    const calling = t >= T.answer;
    chat.only({ expanded: true, ringing: on(t, T.ring, T.answer), calling, talking: on(t, T.say, T.say + R.clips[1].dur), speak: true });
    const secs = Math.max(0, Math.floor(t - T.answer));
    chat.call({ time: `0:${String(secs).padStart(2, "0")}`, state: on(t, T.say, T.say + R.clips[1].dur) ? "Speaking" : t < T.say ? "Connecting…" : "Your turn", caption: calling ? answered : "", who: "Sightgeist" });
    chat.look(mouse.x, mouse.y);
    camera(cam, t, [[0, [1, W / 2, H / 2]], [T.ring, [1, W / 2, H / 2]], [T.ring + .8, [1.18, CX + CW / 2 - 160, CY + CH / 2]], [DUR, [1.22, CX + CW / 2 - 160, CY + CH / 2]]]);
    sub(t, [[T.talk, T.talkEnd, O.replies[0].split(" Nothing from him")[0]], [T.talk2, T.talk2End, R.replies[0]], [T.say, T.say + R.clips[1].dur + .4, answered]]);
  },
});
