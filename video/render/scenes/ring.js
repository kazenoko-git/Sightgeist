/* 8. The payoff: the clock runs from 2:39 to 4:00 on Rohan's desk, and Sightgeist rings him for
 * the reminder he set (out/rohan3 turn 3: the nudge "⏰ Reminder", "Client को call करना (4 बजे)").
 * He answers, and it says the line main.ts builds from it, in its own voice (reply-6). This is
 * the way into the calls. */
const R3 = SG.rohan3.turns[2];
const NUDGE = R3.extra.find((e) => e.type === "nudge"), LINE = R3.extra.find((e) => e.type === "answered").line;
// its line, re-said through the core's own speak() in hi-IN: the app's en-IN reading of the fired
// reminder (R3.clips[2]) dropped "बजे" inside the brackets; out/ring6 says every word of LINE
const SAYC = { file: "out/ring6/hi-IN-1.wav", dur: 2.72 };
const CX = W - 500, CY = 96, CW = 420, CH = 600;
const IN = .5;   // a dissolve from chess's last frame (build/bridge/chess-end.jpg) into Rohan's desk
const T = { lapse: .2 + IN, lapseEnd: 2.2 + IN, ring: 2.5 + IN };
T.answer = T.ring + 2.6; T.say = T.answer + .6; T.sayEnd = T.say + SAYC.dur;
const DUR = T.sayEnd + 1.0;
let S, chat, answerAt, big, cap, hands, from;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR },
    { at: T.lapse - .1, file: "sfx/riser.wav", gain: -24 },
    { at: T.ring, file: "sfx/ring.wav", gain: -3, dur: T.answer - T.ring + .05, fadeout: .05 },
    { at: T.answer - .02, file: "sfx/click.wav", gain: -15 },
    { at: T.say, file: SAYC.file, voice: true, sg: true },
  ],
  build(root) {
    S = rohanScreen("2:39 PM");
    root.append(S.L);
    S.docs(true);
    chat = new Sightgeist(S.L, { x: CX, y: CY, w: CW, h: CH });
    chat.set({ expanded: true, page: "chat" });
    chat.ring(NUDGE.title);
    chat.bubbles([{ nudge: true, kind: "reminder", title: NUDGE.title, text: NUDGE.text }]);
    chat.text("", "Message Sightgeist");
    chat.set({ ringing: true });
    const a = chat.root.querySelector(".c-answer").getBoundingClientRect();
    answerAt = [a.left + a.width / 2, a.top + a.height / 2];
    chat.set({ ringing: false });
    // the time-lapse clock
    big = h("div", { style: { position: "absolute", left: W / 2 - 150 + "px", top: H / 2 - 190 + "px", width: "300px", zIndex: 90, opacity: 0, textAlign: "center" } });
    big.innerHTML = `<svg viewBox="0 0 100 100" width="300" height="300"><circle cx="50" cy="50" r="47" fill="rgba(20,20,26,.82)" stroke="rgba(255,255,255,.18)"/>
      ${Array.from({ length: 12 }, (_, i) => `<line x1="${50 + 40 * Math.sin(i * Math.PI / 6)}" y1="${50 - 40 * Math.cos(i * Math.PI / 6)}" x2="${50 + 44 * Math.sin(i * Math.PI / 6)}" y2="${50 - 44 * Math.cos(i * Math.PI / 6)}" stroke="#ddd" stroke-width="1.6"/>`).join("")}
      <line class="hr" x1="50" y1="50" x2="50" y2="28" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><line class="mn" x1="50" y1="50" x2="50" y2="15" stroke="#ff8a3d" stroke-width="2.2" stroke-linecap="round"/><circle cx="50" cy="50" r="2.6" fill="#fff"/></svg>
      <div class="lbl" style="font:600 34px ${WFONT};color:#fff;margin-top:10px;text-shadow:0 2px 12px rgba(0,0,0,.6)"></div>`;
    root.append(big);
    cap = captions(root, { x: 420, maxW: 760 });
    vignette(root, .3);
    from = h("img", { src: "/video/build/bridge/chess-end.jpg", style: { position: "absolute", left: 0, top: 0, width: W + "px", height: H + "px", zIndex: 300, transformOrigin: "50% 50%" } });
    root.append(from);
  },
  at(t) {
    const d = SOFT(p(t, .05, IN + .35));
    from.style.opacity = 1 - d; from.style.transform = `scale(${1 + .06 * d})`; from.style.filter = `blur(${d * 6}px)`;
    // 2:39 → 4:00, eased, the light in the room shifting
    const k = SOFT(p(t, T.lapse, T.lapseEnd));
    const mins = Math.round(lerp(14 * 60 + 39, 16 * 60, k)), hh = Math.floor(mins / 60), mm = mins % 60;
    const lbl = `${hh > 12 ? hh - 12 : hh}:${String(mm).padStart(2, "0")} PM`;
    S.tb.clock.textContent = lbl;
    big.querySelector(".lbl").textContent = lbl;
    big.querySelector(".hr").setAttribute("transform", `rotate(${(hh % 12) * 30 + mm / 2} 50 50)`);
    big.querySelector(".mn").setAttribute("transform", `rotate(${mm * 6} 50 50)`);
    big.style.opacity = fade(t, T.lapse, T.lapseEnd + .25, .25, .3);
    big.style.transform = `scale(${.9 + .1 * POP(p(t, T.lapse, T.lapse + .35))})`;
    S.L.style.filter = `brightness(${1 - .35 * Math.sin(Math.PI * p(t, T.lapse, T.lapseEnd + .2))}) saturate(${1 - .3 * Math.sin(Math.PI * p(t, T.lapse, T.lapseEnd))}) blur(${1.5 * Math.sin(Math.PI * p(t, T.lapse, T.lapseEnd))}px)`;
    // it rings: the pill opens into the chat with the incoming call
    const showChat = t >= T.ring;
    chat.host.style.display = showChat ? "" : "none";
    S.sg.host.style.display = showChat ? "none" : "";
    S.sg.only({}); S.sg.text("", "Control computer");
    chat.host.style.opacity = p(t, T.ring, T.ring + .25);
    chat.host.style.transform = `translateY(${(1 - POP(p(t, T.ring, T.ring + .35))) * 24}px)`;
    const calling = t >= T.answer, speaking = on(t, T.say, T.sayEnd);
    chat.only({ expanded: true, ringing: on(t, T.ring, T.answer), calling, talking: speaking, speak: true });
    const secs = Math.max(0, Math.floor(t - T.answer));
    chat.call({ time: `0:${String(secs).padStart(2, "0")}`, state: speaking ? "Speaking" : t < T.say ? "Connecting…" : "Your turn", caption: t >= T.say ? LINE : "", who: "Sightgeist" });
    const mp = hand(t, [[0, [W / 2 + 160, 520]], [T.ring + .9, [W / 2 + 120, 500]], [T.answer, answerAt], [DUR, [answerAt[0] - 110, answerAt[1] + 70]]], 41);
    S.mouse.at(mp[0], mp[1], clicking(t, [T.answer]));
    chat.look(mp[0], mp[1]);
    // a shake on each ring, and a push to the call
    const shake = on(t, T.ring, T.answer) ? Math.sin(t * 60) * 2 * Math.max(0, 1 - ((t - T.ring) % 3) * 2.5) : 0;
    chat.host.style.translate = `${shake}px 0`;
    cam2(t, [[0, [1.0, W / 2, H / 2]], [T.ring, [1.0, W / 2, H / 2]], [T.ring + 1.2, [1.32, CX + CW / 2 - 120, CY + CH / 2]], [DUR, [1.4, CX + CW / 2 - 120, CY + CH / 2]]], [[S.L, 1]]);
    cap(t, [[T.say, T.sayEnd + .4, LINE, "Reminder. Call the client (at 4).", "sg"]]);
  },
});
