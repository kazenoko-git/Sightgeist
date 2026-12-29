/* Meena, Chennai, Tamil, a Mac in dark mode: VS Code with a failed deploy (pages/code.html's
 * content). "நீ என்னென்ன செய்ய முடியும்?" Sightgeist's note and voice: out/meena, word for word.
 * Played: its second sentence group (the offer to fix the deploy); the note shows all of it. */
const M = SG.meena.turns[0], MV = SG.voices.meena, CLIP = M.clips[1];
const T = { mic: .9, ask: 1.3 };
T.note = T.ask + MV.dur + 1.5; T.talk = T.note + .2;
const OFF = 1.3, SAY = CLIP.dur - OFF;  // from its second sentence on; the note shows all of it
const DUR = T.talk + SAY + .7;
let cam, sg, ov, mouse, sub, card, micAt;

function vscode() {
  const win = h("div", { style: { position: "absolute", left: 0, top: 28, width: W + "px", height: H - 28 + "px", background: "#181818", color: "#cccccc",
    display: "grid", gridTemplateColumns: "48px 230px 1fr", gridTemplateRows: "36px 1fr 22px", font: "13px -apple-system, sans-serif", zIndex: 10 } });
  const act = ["M3 4h7l2 2h9v13H3z", "M10 10a6 6 0 1 0 0 .1M15 15l6 6", "M6 3v12M18 9v12M6 15a3 3 0 1 0 0 .1M18 9a3 3 0 1 0 0-.1M6 9c0 4 12 0 12 6",
               "M5 3l14 9-14 9z", "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"];
  win.innerHTML = `
    <div style="grid-column:1/4;display:flex;align-items:center;justify-content:center;position:relative;background:#1f1f1f;border-bottom:1px solid #2b2b2b">
      <div style="width:520px;height:24px;border-radius:6px;background:#2a2a2a;border:1px solid #3c3c3c;display:flex;align-items:center;gap:8px;padding:0 10px;color:#9d9d9d">${ICON.search}<span>portfolio</span></div></div>
    <div style="background:#181818;border-right:1px solid #2b2b2b;display:flex;flex-direction:column;align-items:center;gap:22px;padding-top:12px">
      ${act.map((d, i) => `<svg width="24" height="24" viewBox="0 0 24 24" style="opacity:${i ? .5 : .95}"><path d="${d}" fill="none" stroke="#ccc" stroke-width="1.5" stroke-linejoin="round"/></svg>`).join("")}</div>
    <div style="background:#181818;border-right:1px solid #2b2b2b;padding:10px 0">
      <div style="padding:0 18px 10px;font-size:11px;letter-spacing:.06em;color:#bbb">EXPLORER</div>
      <div style="padding:2px 12px;font-weight:700;font-size:11.5px">⌄ PORTFOLIO</div>
      ${["build", "node_modules", "index.html", "style.css", "script.js", "package.json", "vite.config.js"].map((f, i) =>
        `<div style="padding:3px 0 3px 30px;${f === "vite.config.js" ? "background:#37373d;color:#fff" : ""}">${i < 2 ? "› " : ""}${f}</div>`).join("")}</div>
    <div style="display:grid;grid-template-rows:35px 1fr 390px;min-width:0">
      <div style="display:flex;background:#181818;border-bottom:1px solid #2b2b2b">
        <div style="padding:0 16px;display:flex;align-items:center;gap:8px;color:#9d9d9d;border-right:1px solid #2b2b2b">package.json</div>
        <div style="padding:0 16px;display:flex;align-items:center;gap:8px;background:#1f1f1f;color:#fff;border-top:1px solid #0078d4;border-right:1px solid #2b2b2b"><span style="color:#cbcb41">JS</span> vite.config.js ×</div></div>
      <div style="background:#1f1f1f;padding:10px 0;font:14px/22px Menlo, monospace">
        ${[`<span style="color:#c586c0">import</span> { defineConfig } <span style="color:#c586c0">from</span> <span style="color:#ce9178">'vite'</span>`, "",
           `<span style="color:#c586c0">export default</span> <span style="color:#dcdcaa">defineConfig</span>({`, `&nbsp;&nbsp;build: { outDir: <span style="color:#ce9178">'build'</span> },`, `})`]
          .map((l, i) => `<div><span style="display:inline-block;width:54px;text-align:right;padding-right:22px;color:#6e7681">${i + 1}</span>${l}</div>`).join("")}</div>
      <div style="background:#181818;border-top:1px solid #2b2b2b;display:flex;flex-direction:column">
        <div style="display:flex;gap:22px;padding:8px 16px;font-size:11px;letter-spacing:.04em;color:#9d9d9d"><span>PROBLEMS</span><span>OUTPUT</span><span>DEBUG CONSOLE</span><span style="color:#fff;border-bottom:1px solid #fff;padding-bottom:4px">TERMINAL</span><span>PORTS</span></div>
        <pre style="margin:0;padding:4px 16px;font:13px/1.5 Menlo, monospace;color:#cccccc;white-space:pre">meena@MacBook-Air portfolio % npm run deploy

> portfolio@1.0.0 deploy
> npm run build && npx wrangler pages deploy dist

vite v8.4.6 building for production...
✓ 14 modules transformed.
build/index.html   0.46 kB
<span style="color:#f48771">✘ [ERROR] The directory specified by the "dist" argument does not exist:
  /Users/meena/portfolio/dist</span>
meena@MacBook-Air portfolio % </pre></div></div>
    <div style="grid-column:1/4;background:#181818;border-top:1px solid #2b2b2b;display:flex;align-items:center;gap:16px;padding:0 10px;font-size:12px;color:#9d9d9d">
      <span>⎇ main</span><span>⊗ 0 ⚠ 0</span><span style="flex:1"></span><span>Ln 4, Col 32</span><span>Spaces: 2</span><span>UTF-8</span><span>JavaScript</span></div>`;
  return win;
}

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR },
    { at: T.mic, file: "sfx/click.wav", gain: -9 },
    { at: T.ask, file: MV.file },
    { at: T.talk, file: CLIP.file, offset: OFF },
  ],
  build(root) {
    cam = h("div", { style: { position: "absolute", inset: 0, filter: "hue-rotate(6deg) saturate(1.05) brightness(1.02)" } });
    root.append(cam);
    cam.append(wallpaper("dusk"), macMenuBar({ app: "Code", menus: ["File", "Edit", "Selection", "View", "Go", "Run", "Terminal", "Window", "Help"],
      clock: "Tue 29 Dec  9:41 PM", weather: "26°C", tint: "rgba(20,20,24,.9)" }), vscode());
    sg = new Sightgeist(cam, { x: W / 2 - 220, y: H - 92 - 62 });
    ov = new Overlay(cam);
    mouse = new Mouse(cam);
    sub = subtitles(root, { bottom: 104 });
    card = nameCard(root, "Meena", "Chennai", "தமிழ்", { x: 300, y: 120 });
    const m = sg.root.querySelector("#mic").getBoundingClientRect();
    micAt = [m.left + m.width / 2, m.top + m.height / 2];
  },
  at(t) {
    card(t, .3, 3.6);
    const mp = track(t, [[0, [880, 640]], [.3, [880, 640]], [T.mic - .05, micAt], [T.ask + 1.6, micAt], [T.note + 1, [760, 640]]]);
    mouse.at(mp[0], mp[1], on(t, T.mic - .05, T.mic + .12));
    pillAsk(sg, t, { mic: T.mic, ask: T.ask, askDur: MV.dur, note: T.note, talk: T.talk, talkEnd: T.talk + SAY, request: M.request, task: "உதவிகளைப் பட்டியலிடு" });
    sg.look(mouse.x, mouse.y);
    if (t >= T.note) ov.note(M.notes[0].id, M.notes[0].text);
    ov.show(M.notes[0].id, t >= T.note);
    camera(cam, t, [[0, [1.05, W / 2, H / 2 + 20]], [T.note, [1.05, W / 2, H / 2 + 20]], [T.note + 2.2, [1.24, W - 520, 440]], [DUR, [1.27, W - 520, 440]]]);
    sub(t, [
      [T.ask, T.ask + MV.dur + .3, MV.english],
      [T.talk, T.talk + 3.0, "Right now the deploy in your terminal has failed:"],
      [T.talk + 3.0, T.talk + 5.45, "the error says there's no \"dist\" folder."],
      [T.talk + 5.45, T.talk + SAY + .3, "Shall I fix it?"],
    ]);
  },
});
