/* 4. Rohan. Black first, all sound, every effect a recording (render/sounds.py, recorded()): the door
 * shuts behind him, footsteps, the light switch, the PC's fan and its beep. Then
 * the Windows boot screen, his two lines about AI, the desktop. He opens Chrome and types, in
 * English, what he wants: an AI that can see his screen and help. */
const V1 = SG.voices["r-mut1"], V2 = SG.voices["r-mut2"];
const QUERY = "AI that can see my screen and help";
// the door's file is taken from 0.6 s (before that it is near silent, -52 LUFS), so its thud is 0.4 s in
const DOOR = .6;
const T = { door: 0, steps: .35, light: .7, fan: .85, beep: 1.1, boot: 1.15, mut1: 1.7 };
T.mut2 = T.mut1 + V1.dur + .25;
T.desk = Math.max(6.0 - DOOR, T.mut2 + .4);
T.clickBr = T.desk + .9; T.open = T.clickBr + .15; T.type = T.open + .6;
T.enter = T.type + QUERY.length / 15 + .3;
const DUR = T.enter + .35;
let boot, desk, br, tb, mouse, cap, tagR, newtab, glow;

scene({
  dur: DUR,
  cues: [
    { at: T.door, file: "sfx/rec_door.wav", offset: DOOR, gain: -6 },
    { at: T.steps, file: "sfx/rec_steps.wav", offset: 1.0, dur: .8, gain: -4, fadein: .15, fadeout: .3 },
    { at: T.light, file: "sfx/rec_switch.wav", gain: -10 },
    { at: T.fan, file: "sfx/rec_fan.wav", gain: -22, dur: DUR - T.fan, fadein: .9 },
    { at: T.beep, file: "sfx/rec_beep.wav", gain: -18 },
    { at: 0, file: "sfx/room.wav", gain: -32, dur: DUR, fadein: .8 },
    { at: T.mut1, file: V1.file, gain: -1, voice: true },
    { at: T.mut2, file: V2.file, gain: -1, voice: true },
    { at: T.clickBr, file: "sfx/click.wav", gain: -16 },
    { at: T.type, file: "sfx/type.wav", gain: -22, dur: T.enter - T.type - .3, fadeout: .1 },
    { at: T.enter, file: "sfx/key.wav", gain: -14 },
  ],
  build(root) {
    root.style.background = "#000";
    // the light switch: the black lifts a touch, the room is there but unseen
    glow = h("div", { style: { position: "absolute", inset: 0, opacity: 0, background: "radial-gradient(900px 500px at 40% 30%, #1a1712, #000 70%)" } });
    root.append(glow);
    boot = h("div", { style: { position: "absolute", inset: 0, background: "#000", opacity: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "120px" } });
    boot.innerHTML = `<svg width="110" height="110" viewBox="0 0 110 110"><g fill="#3aa0ff"><rect x="0" y="0" width="52" height="52"/><rect x="58" y="0" width="52" height="52"/><rect x="0" y="58" width="52" height="52"/><rect x="58" y="58" width="52" height="52"/></g></svg>
      <div class="dots" style="position:relative;width:40px;height:40px"></div>`;
    const dots = boot.querySelector(".dots");
    for (let i = 0; i < 5; i++) dots.append(h("i", { style: { position: "absolute", left: "18px", top: "0", width: "5px", height: "5px", borderRadius: "50%", background: "#fff", transformOrigin: "2.5px 20px" } }));
    root.append(boot);
    desk = h("div", { style: { position: "absolute", inset: 0, opacity: 0 } });
    desk.append(wallpaper("bloomDark"));
    [["Recycle Bin", "🗑️"], ["This PC", "🖥️"], ["Documents", "📁"]].forEach(([n, e], i) => desk.append(h("div", { html: `<div style="font-size:32px">${e}</div><div>${n}</div>`,
      style: { position: "absolute", left: "12px", top: 12 + i * 90 + "px", width: "82px", textAlign: "center", color: "#fff", font: `12px ${WFONT}`, textShadow: "0 1px 3px #000" } })));
    br = chrome11({ tabs: [{ title: "New Tab", color: "#5f6368" }], url: "" });
    newtab = h("div", { style: { position: "absolute", inset: 0, background: "#1f1f1f", display: "flex", flexDirection: "column", alignItems: "center", paddingTop: "200px", gap: "30px" } });
    newtab.innerHTML = `<div style="width:580px;height:48px;border-radius:24px;background:#303134;display:flex;align-items:center;gap:12px;padding:0 20px;color:#9aa0a6;font:15px ${WFONT}">${ICON.search}<span>Search Google or type a URL</span></div>
      <div style="display:flex;gap:28px">${["News", "Weather", "Music", "Add shortcut"].map((n, i) => `<div style="text-align:center;color:#bdc1c6;font:12px ${WFONT}"><div style="width:48px;height:48px;border-radius:50%;background:#35363a;display:grid;place-items:center;font-weight:600;color:#e8eaed;margin:0 auto 8px">${i < 3 ? n[0] : "+"}</div>${n}</div>`).join("")}</div>`;
    br.body.append(newtab);
    desk.append(br);
    tb = taskbar11({ apps: ["taskview", "files", "browser", "store"], time: "2:36 PM" });
    desk.append(tb);
    mouse = new Mouse(desk, true);
    root.append(desk);
    cap = captions(root);
    tagR = tag(root, "Rohan", "Delhi", "हिन्दी", { x: 130, y: 120 });
  },
  at(t) {
    glow.style.opacity = .7 * SOFT(p(t, T.light, T.light + .4)) * (1 - p(t, T.boot, T.boot + .5));
    boot.style.opacity = SOFT(p(t, T.boot, T.boot + .6)) * (1 - SOFT(p(t, T.desk - .3, T.desk + .2)));
    [...boot.querySelectorAll(".dots i")].forEach((d, i) => { d.style.transform = `rotate(${(t * 300 - i * 24) % 360}deg)`; d.style.opacity = t > T.boot + .8 ? 1 : 0; });
    desk.style.opacity = SOFT(p(t, T.desk - .2, T.desk + .35));
    const brAt = tb.slotAt("browser");
    const mp = hand(t, [[0, [W / 2 + 60, H / 2 + 120]], [T.desk + .1, [W / 2 + 40, H / 2 + 100]], [T.clickBr, brAt], [T.open + .4, brAt], [T.type, [W / 2 + 120, 300]]], 3);
    mouse.at(mp[0], mp[1], clicking(t, [T.clickBr]), t > T.desk);
    const ok = p(t, T.open, T.open + .3);
    br.style.display = t >= T.open ? "" : "none";
    br.style.opacity = ok;
    br.style.transformOrigin = `${brAt[0]}px ${H}px`;
    br.style.transform = `scale(${.85 + .15 * SOFT(ok)}) translateY(${(1 - SOFT(ok)) * 40}px)`;
    tb.state(t >= T.open ? ["browser"] : [], t >= T.open ? "browser" : null, on(t, T.clickBr - .5, T.open) ? "browser" : null);
    const focus = t >= T.open + .4;
    br.typeUrl(t < T.type ? "" : typed(QUERY, t, T.type, 15), focus && Math.floor(t * 2.4) % 2 === 0, focus);
    tagR(t, T.desk + .2, DUR + 2);
    cap(t, [said(V1, T.mut1, .25), said(V2, T.mut2, .5)]);
  },
});
