/* Rohan, Delhi, Hindi, Windows 11 light: a long sales report open; "तुम क्या-क्या कर सकते हो?"
 * Sightgeist's reply (note + voice) is out/rohan, word for word. */
const R = SG.rohan.turns[0], RV = SG.voices.rohan;
const T = { name: [0.3, 3.8], mic: 1.0, ask: 1.5, think: 1.5 + RV.dur + .25 };
T.note = T.think + 1.5; T.talk = T.note + .15;
const DUR = T.talk + R.clips[0].dur + 0.6;
let cam, sg, ov, mouse, sub, card, micAt;

function docPage() {
  const page = h("div", { style: { width: "816px", margin: "18px auto 0", background: "#fff", padding: "72px 96px", minHeight: "1200px",
    boxShadow: "0 1px 3px rgba(60,64,67,.3)", font: "15px/1.7 Georgia, 'Times New Roman', serif", color: "#222" } });
  // pages/doc.html's text, as Sightgeist saw it
  page.innerHTML = `<h1 style="font-size:28px;margin:0 0 4px;font-weight:400">Q3 Regional Sales Review</h1><p style="margin:0"><i>Prepared for the leadership offsite, 23 pages</i></p>
  <h2 style="font-size:19px;margin:30px 0 6px;font-weight:600">1. Summary</h2><p style="margin:0">Revenue across the four regions grew 14% quarter on quarter, led by the South, where the new distributor network added 212 retail points. The North missed its target by 6% after two delayed product launches. Margins held at 31% despite higher freight costs in August.</p>
  <h2 style="font-size:19px;margin:30px 0 6px;font-weight:600">2. North</h2><p style="margin:0">The North closed at ₹48.2 crore against a target of ₹51.3 crore. The shortfall traces to the delayed launch of the Aero line, which moved from July to late September, and to a three-week stock-out in Lucknow and Kanpur. Repeat orders from existing dealers rose 9%.</p>
  <h2 style="font-size:19px;margin:30px 0 6px;font-weight:600">3. South</h2><p style="margin:0">The South closed at ₹61.7 crore, 18% above target. Chennai and Bengaluru together contributed 58% of the region's revenue. The distributor pilot in Coimbatore and Madurai is being extended to Kochi and Vizag in Q4.</p>
  <h2 style="font-size:19px;margin:30px 0 6px;font-weight:600">4. East</h2><p style="margin:0">The East grew 11%. Kolkata's modern-trade channel doubled after the listing with two national chains, while rural sales were flat because of the extended monsoon.</p>`;
  return page;
}
function docsApp() {
  const app = h("div", { style: { position: "absolute", inset: 0, background: "#f9fbfd", display: "flex", flexDirection: "column", font: "14px 'Segoe UI', -apple-system, sans-serif" } });
  const head = h("div", { style: { display: "flex", alignItems: "center", gap: "12px", padding: "8px 16px 4px" } });
  head.innerHTML = `<svg width="26" height="34" viewBox="0 0 26 34"><path d="M2 0h15l9 9v23a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2z" fill="#3d7be0"/><path d="M17 0v9h9" fill="#a9c6f5"/><path d="M6 16h14M6 20h14M6 24h9" stroke="#fff" stroke-width="2"/></svg>
    <div><div style="font-size:18px;color:#1f1f1f">Q3 Regional Sales Review</div>
    <div style="display:flex;gap:14px;color:#444;font-size:14px;margin-top:2px"><span>File</span><span>Edit</span><span>View</span><span>Insert</span><span>Format</span><span>Tools</span><span>Help</span></div></div>
    <span style="flex:1"></span><span style="color:#666;font-size:13px">Page 1 of 23</span>
    <span style="background:#c2e7ff;color:#001d35;border-radius:18px;padding:9px 22px;font-weight:600;font-size:14px">Share</span>
    <span style="width:32px;height:32px;border-radius:50%;background:#f2994a;color:#fff;display:grid;place-items:center;font-weight:600">R</span>`;
  const tools = h("div", { style: { margin: "6px 16px 0", height: "40px", borderRadius: "20px", background: "#edf2fa", display: "flex", alignItems: "center",
    gap: "18px", padding: "0 18px", color: "#444", fontSize: "13.5px" } });
  tools.innerHTML = `<span>↶</span><span>↷</span><span>100%</span><span style="opacity:.3">|</span><span>Normal text</span><span style="opacity:.3">|</span><span>Georgia</span><span>– 11 +</span><span style="opacity:.3">|</span><b>B</b><i>I</i><u>U</u><span>A</span><span style="opacity:.3">|</span><span>≡</span><span>☰</span>`;
  const canvas = h("div", { style: { flex: 1, overflow: "hidden", position: "relative", marginTop: "8px" } });
  canvas.append(docPage());
  app.append(head, tools, canvas);
  return app;
}

scene({
  dur: DUR,
  cues: [
    { at: T.mic, file: "sfx/click.wav", gain: -8 },
    { at: T.ask, file: RV.file, gain: 0 },
    { at: T.talk, file: R.clips[0].file, gain: 0 },
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR },
  ],
  build(root) {
    cam = h("div", { style: { position: "absolute", inset: 0, filter: "sepia(.06) saturate(1.06)" } });
    root.append(cam);
    cam.append(wallpaper("bloom"));
    const br = chromeWindow({ x: 0, y: 0, w: W, hh: H - 48, mac: false, url: "docs.example.com/d/q3-regional-sales-review",
      tabs: [{ title: "Q3 Regional Sales Review", color: "#3d7be0", letter: "D" }, { title: "Inbox (12)", color: "#d93025", letter: "M" }], profile: "R", profileColor: "#f2994a" });
    br.body.append(docsApp());
    cam.append(br);
    cam.append(winTaskbar({ apps: ["files", "browser", "mail", "sightgeist"], activeApp: "browser", time: "11:40", date: "29-12-2026" }));
    sg = new Sightgeist(cam, { x: W / 2 - 220, y: H - 48 - 74 });
    ov = new Overlay(cam);
    mouse = new Mouse(cam, true);
    sub = subtitles(root);
    card = nameCard(root, "Rohan", "Delhi", "हिन्दी");
    const m = sg.root.querySelector("#mic").getBoundingClientRect();
    micAt = [m.left + m.width / 2, m.top + m.height / 2];
  },
  at(t) {
    card(t, ...T.name);
    // his mouse: reading, then to the mic, click, then back to the doc
    const mp = track(t, [[0, [700, 520]], [.2, [700, 520]], [T.mic - .05, micAt], [T.think + .4, micAt], [T.think + 1.6, [900, 430]]]);
    mouse.at(mp[0], mp[1], on(t, T.mic - .05, T.mic + .12));
    const listening = on(t, T.mic, T.think), thinking = on(t, T.think, T.note);
    const talking = on(t, T.talk, T.talk + R.clips[0].dur);
    sg.only({ listening, thinking, talking, speak: t > T.talk });
    sg.host.style.setProperty("--level", listening ? (0.35 + 0.35 * Math.abs(Math.sin(t * 9))) : 0);
    sg.text(on(t, T.ask + .5, T.think + .35) ? typed(R.request, t, T.ask + .5, 22) : "",
            thinking ? "● अपनी क्षमताएं बताएं" : listening ? "Listening…" : "Control computer");
    sg.look(mouse.x, mouse.y);
    if (t >= T.note) { const n = ov.note(R.notes[0].id, R.notes[0].text); n.style.opacity = 1; }
    else ov.show(R.notes[0].id, false);
    if (t >= T.note) ov.show(R.notes[0].id, true);
    // a slow push toward the note while it speaks
    camera(cam, t, [[0, [1, W / 2, H / 2]], [T.note, [1, W / 2, H / 2]], [T.note + 3, [1.32, W - 270, 360]], [DUR, [1.36, W - 270, 372]]]);
    sub(t, [
      [T.ask, T.ask + RV.dur + .3, RV.english],
      [T.talk, T.talk + 3.9, "I can work alongside you, seeing your screen. A few of the main things:"],
      [T.talk + 3.9, T.talk + 7.9, "explaining on screen: marking something, drawing arrows or highlights,"],
      [T.talk + 7.9, T.talk + R.clips[0].dur, "making charts or diagrams, and translating the text on your screen."],
    ]);
  },
});
