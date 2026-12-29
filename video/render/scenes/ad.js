/* The 30-second cut: one idea per beat, a big short line, one piece of Sightgeist's real UI at a time
 * on a dark, warm, empty stage. Every Sightgeist word, label and note is from the real runs:
 * the ask and the report click (out/rohan3), Meena's ask and its deploy note (out/meena), the
 * student's step card (out/student), the piano roll (out/piano4) and the chess queen (out/chess)
 * as rendered in the full cut, and the reminder call (out/rohan3, re-said in out/ring6). */
const R = SG.rohan3.turns, M = SG.meena.turns[0];
const Q2 = SG.voices["r-q2"], MV = SG.voices.meena;
const CUR = R[1].cursor[0];
const R3 = R[2], NUDGE = R3.extra.find((e) => e.type === "nudge"), LINE = R3.extra.find((e) => e.type === "answered").line;
const B = [0, 3.9, 9.3, 12.3, 15.2, 20.3, 25.2];   // beat starts; the last is the end
const DUR = B[6];
const LINES = [["Just", "ask."], ["It sees your screen.", "And does it."], ["Or just", "say it."], ["In your", "language."], ["Hand it", "the work."], ["It even", "calls you."]];
const ASKS = [SG.rohan3.turns[0].request, SG.meena.turns[0].request, SG.ananya.turns[0].request, SG.aditya.turns[0].request];
const T = { q2: .75, cur: 4.25, r2: 5.0, m: 9.75, ring: 20.8, answer: 22.1, say: 22.45 };
T.click = T.cur + .35; T.r2end = T.r2 + R[1].clips[0].dur;
const SAYC = { file: "out/ring6/hi-IN-1.wav", dur: 2.72 };
const FONT = "'Inter', -apple-system, 'Kohinoor Devanagari', 'Tamil Sangam MN', 'Kohinoor Bangla', sans-serif";
let bg, words = [], sg, ov, tabs, doc, chat, swap, items = [], sub, answerAt;

const stmt = (i) => {
  const [a, b] = LINES[i];
  return h("div", { html: `<span>${esc(a)}</span> <span style="color:#ff8a3d">${esc(b)}</span>`,
    style: { position: "absolute", left: 0, right: 0, top: "120px", textAlign: "center", font: `800 76px/1.1 ${FONT}`, color: "#f4efe9", letterSpacing: "-1.5px", opacity: 0 } });
};

scene({
  dur: DUR,
  cues: [
    { at: T.q2, file: Q2.file, voice: true },
    { at: T.click, file: "sfx/click.wav", gain: -16 },
    { at: T.r2, file: R[1].clips[0].file, voice: true, sg: true },
    { at: T.m, file: MV.file, voice: true },
    ...[0, 1, 2, 3].map((i) => ({ at: B[3] + .1 + i * .7, file: "sfx/swish.wav", gain: -28 })),
    ...[0, 1, 2, 3].map((i) => ({ at: B[4] + .5 + i * 1.15 - .1, file: "sfx/swish.wav", gain: -27 })),
    { at: T.ring, file: "sfx/ring.wav", gain: -6, dur: T.answer - T.ring + .05, fadeout: .05 },
    { at: T.answer - .02, file: "sfx/click.wav", gain: -16 },
    { at: T.say, file: SAYC.file, voice: true, sg: true },
  ],
  async build(root) {
    bg = h("div", { style: { position: "absolute", inset: 0, background: "radial-gradient(1000px 640px at 50% 58%, #2a1a10 0%, #140d08 45%, #060403 100%)" } });
    root.append(bg);
    words = LINES.map((_, i) => { const el = stmt(i); root.append(el); return el; });
    // 1-3: the pill, alone
    sg = new Sightgeist(root, { x: W / 2 - 220, y: 470 });
    ov = new Overlay(root);
    // 2: the report's tab, and the report it brings forward
    tabs = h("div", { style: { position: "absolute", left: W / 2 - 330 + "px", top: "300px", width: "660px", height: "44px", borderRadius: "12px 12px 0 0", background: "#202124",
      display: "flex", alignItems: "flex-end", gap: "6px", padding: "0 8px", opacity: 0, font: `12px ${WFONT}`, boxShadow: "0 20px 60px rgba(0,0,0,.5)" } });
    tabs.innerHTML = `<div class="t0" style="width:300px;height:34px;border-radius:9px 9px 0 0;display:flex;align-items:center;gap:8px;padding:0 12px;color:#bdc1c6">
        <span style="width:14px;height:14px;border-radius:3px;background:#4285f4"></span>Q3 Regional Sales Review - Doc</div>
      <div class="t1" style="width:300px;height:34px;border-radius:9px 9px 0 0;display:flex;align-items:center;gap:8px;padding:0 12px;background:#35363a;color:#e8eaed">
        <img src="/app/src-tauri/icons/32x32.png" width="14" height="14">Sightgeist — sees your screen…</div>`;
    root.append(tabs);
    doc = h("div", { style: { position: "absolute", left: W / 2 - 330 + "px", top: "344px", width: "660px", height: "250px", background: "#fff", borderRadius: "0 0 12px 12px", opacity: 0,
      padding: "26px 60px", boxSizing: "border-box", font: "15px/1.55 Georgia, serif", color: "#222", boxShadow: "0 30px 80px rgba(0,0,0,.55)" } });
    doc.innerHTML = `<div style="font-size:26px;margin-bottom:4px">Q3 Regional Sales Review</div><div style="font-style:italic;color:#666;font-size:13px;margin-bottom:14px">Prepared for the leadership offsite, 23 pages</div>
      <div style="font-weight:700">1. Summary</div><div style="color:#555">Revenue across the four regions grew 14% quarter on quarter, led by the South…</div>`;
    root.append(doc);
    // 4: "what can you do?" in four scripts
    swap = h("div", { style: { position: "absolute", left: 0, right: 0, top: "380px", textAlign: "center", font: `700 74px ${FONT}`, color: "#f4efe9", opacity: 0 } });
    root.append(swap);
    // 5: the work, one at a time
    const card = (el) => { el.style.position = "absolute"; el.style.opacity = 0; root.append(el); items.push(el); return el; };
    const step = ov.place("ad-step", SG.student.turns[0].notes[0].text, { x: W / 2 - 200, y: 320 });
    step.style.width = "400px"; step.style.maxWidth = "400px"; items.push(step);
    card(h("img", { src: "/video/build/ad/piano.jpg", style: { left: W / 2 - 400 + "px", top: "290px", width: "800px", borderRadius: "14px", boxShadow: "0 30px 80px rgba(0,0,0,.6)" } }));
    card(h("img", { src: "/video/build/ad/chess.jpg", style: { left: W / 2 - 380 + "px", top: "270px", width: "760px", borderRadius: "10px", boxShadow: "0 30px 80px rgba(0,0,0,.6)" } }));
    const deploy = ov.place("ad-deploy", M.notes[0].text.split("\n\n")[1], { x: W / 2 - 260, y: 330 });
    deploy.style.width = "520px"; deploy.style.maxWidth = "520px"; items.push(deploy);
    // 6: the call
    chat = new Sightgeist(root, { x: W / 2 - 200, y: 222, w: 400, h: 520 });
    chat.set({ expanded: true, page: "chat" });
    chat.ring(NUDGE.title);
    chat.bubbles([{ nudge: true, kind: "reminder", title: NUDGE.title, text: NUDGE.text }]);
    chat.text("", "Message Sightgeist");
    chat.set({ ringing: true });
    const a = chat.root.querySelector(".c-answer").getBoundingClientRect();
    answerAt = [a.left + a.width / 2, a.top + a.height / 2];
    chat.set({ ringing: false });
    // a small subtitle line, own script over English
    sub = h("div", { style: { position: "absolute", left: 0, right: 0, bottom: "64px", textAlign: "center", opacity: 0, textShadow: "0 0 3px #000, 0 2px 8px rgba(0,0,0,.6)" } });
    root.append(sub);
  },
  at(t) {
    const beat = B.findIndex((b, i) => t >= b && t < B[i + 1]);
    words.forEach((el, i) => {
      const k = SOFT(p(t, B[i] + .05, B[i] + .45)), out = p(t, B[i + 1] - .3, B[i + 1]);
      el.style.opacity = i === beat ? k * (1 - out) : 0;
      el.style.transform = `translateY(${(1 - k) * 18 - out * 8}px)`;
      el.style.top = (i === 3 || i === 4 || i === 5 ? 110 : 140) + "px";
    });
    bg.style.backgroundPosition = `${Math.sin(t * .3) * 30}px ${Math.cos(t * .25) * 20}px`;
    // 1: "Just ask." The pill, his Hindi ask going in
    const pillOn = t < B[4];
    sg.host.style.display = pillOn ? "" : "none";
    const pv = p(t, .15, .5);
    sg.host.style.opacity = Math.min(1, pv * 2) * (t < B[3] ? 1 : 1 - p(t, B[3], B[3] + .2));
    sg.host.style.top = (t < B[1] ? 450 : t < B[2] ? 640 : 450) + "px";
    sg.host.style.transformOrigin = "50% 50%"; sg.host.style.scale = t < B[1] || t >= B[2] ? "1.55" : "1.15";
    if (t < B[2]) pillAsk(sg, t, { mic: .45, ask: T.q2, askDur: Q2.dur, note: T.cur, talk: T.r2, talkEnd: T.r2end, request: R[1].request, task: "", keepText: .3 });
    else pillAsk(sg, t, { mic: B[2] + .3, ask: T.m, askDur: MV.dur, note: B[3], talk: 99, talkEnd: 99, request: M.request, task: "", keepText: 1.2 });
    sg.look(t < B[1] ? W / 2 : W / 2, 420);
    // 2: the cursor goes to the report's tab; the report comes forward
    const tv = fade(t, B[1] + .1, B[2], .25, .3);
    for (const el of [tabs, doc]) { el.style.transformOrigin = `${W / 2 - parseFloat(el.style.left)}px ${300 - parseFloat(el.style.top)}px`; el.style.scale = "1.3"; }
    tabs.style.opacity = tv; doc.style.opacity = tv * SOFT(p(t, T.click + .1, T.click + .45));
    doc.style.transform = `translateY(${(1 - SOFT(p(t, T.click + .1, T.click + .5))) * 16}px)`;
    const front = t >= T.click;
    tabs.querySelector(".t0").style.background = front ? "#35363a" : "transparent";
    tabs.querySelector(".t0").style.color = front ? "#e8eaed" : "#bdc1c6";
    tabs.querySelector(".t1").style.background = front ? "transparent" : "#35363a";
    ghostCursor(ov, t, [[T.cur, { x: W / 2 - 224, y: 329, label: CUR.label, click: true }]], { hideAt: B[2] - .2, start: [W / 2, 640] });
    // 4: what can you do, in four scripts
    const si = Math.min(3, Math.floor(Math.max(0, t - B[3] - .1) / .7));
    swap.style.opacity = on(t, B[3], B[4]) ? fade(t, B[3] + .05, B[4], .2, .25) : 0;
    swap.textContent = ASKS[si];
    swap.style.transform = `translateY(${(1 - SOFT(p(t, B[3] + .1 + si * .7, B[3] + .3 + si * .7))) * 22}px)`;
    // 5: the work, one piece at a time
    items.forEach((el, i) => {
      const a = B[4] + .5 + i * 1.15, b = a + 1.15;
      const v = fade(t, a, b, .2, .2);
      el.style.opacity = v;
      el.style.display = v > 0 ? "" : "none";
      el.style.transformOrigin = "50% 50%";
      el.style.transform = `translateY(${(1 - SOFT(p(t, a, a + .3))) * 26}px) scale(${(el.tagName === "IMG" ? 1 : 1.45) * (.97 + .03 * SOFT(p(t, a, a + .3)))})`;
    });
    // 6: it calls
    chat.host.style.display = t >= T.ring - .1 ? "" : "none";
    chat.host.style.opacity = p(t, T.ring - .1, T.ring + .2);
    chat.host.style.transform = `translateY(${(1 - POP(p(t, T.ring - .1, T.ring + .3))) * 24}px)`;
    const calling = t >= T.answer, speaking = on(t, T.say, T.say + SAYC.dur);
    chat.only({ expanded: true, ringing: on(t, T.ring, T.answer), calling, talking: speaking, speak: true });
    chat.call({ time: `0:${String(Math.max(0, Math.floor(t - T.answer))).padStart(2, "0")}`, state: speaking ? "Speaking" : t < T.say ? "Connecting…" : "Your turn", caption: t >= T.say ? LINE : "", who: "Sightgeist" });
    const shake = on(t, T.ring, T.answer) ? Math.sin(t * 60) * 2 * Math.max(0, 1 - ((t - T.ring) % 3) * 2.5) : 0;
    chat.host.style.translate = `${shake}px 0`;
    chat.look(W / 2, 700);
    // subtitles: his ask, its answer's first clause, Meena's ask, the call's line
    const S = [[T.q2, T.q2 + Q2.dur + .3, Q2.text, Q2.english, false], [T.r2, T.r2end, "हाँ बिल्कुल — आपकी \"Q3 Regional Sales Review\" (23 पेज) खुली है।", "Yes, of course: your \"Q3 Regional Sales Review\" (23 pages) is open.", true],
      [T.m, T.m + MV.dur + .5, MV.text, MV.english, false], [B[4] + .5 + 3 * 1.15, B[5] - .05, "", "Your deploy in the terminal has just failed: the error says there's no \"dist\" folder. Shall I fix it?", true], [T.say, T.say + SAYC.dur + .2, LINE, "Reminder. Call the client (at 4).", true]];
    const s = S.find(([a, b]) => t >= a && t < b);
    sub.style.opacity = s ? Math.min(p(t, s[0], s[0] + .15), 1 - p(t, s[1] - .15, s[1])) : 0;
    if (s) sub.innerHTML = (s[2] ? `<div style="font:700 28px ${FONT};color:${s[4] ? "#ffa463" : "#fff"}">${esc(s[2])}</div>` : "") + (s[3] ? `<div style="font:600 ${s[2] ? 15 : 20}px ${FONT};color:#d6d6dc;margin-top:3px">${esc(s[3])}</div>` : "");
  },
});
