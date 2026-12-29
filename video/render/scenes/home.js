/* 3. Rohan comes home. Mostly sound: the door, footsteps, the chair. Two muttered lines about AI.
 * His PC is already on: the camera starts on the dark room lit by the monitor and pushes into it.
 * He opens the browser and asks it, in Hindi, for an AI that can see his screen. */
const V1 = SG.voices["r-mut1"], V2 = SG.voices["r-mut2"];
const QUERY = "ऐसा AI जो मेरी स्क्रीन देखकर मदद करे";
const QCH = [...QUERY];
const T = { door: .35, steps: 1.0, mut1: 1.9, chair: 4.2, mut2: 6.0, desk: 8.0, clickBr: 8.75, open: 8.9, type: 9.55 };
T.enter = T.type + QCH.length / 13 + .3;
const DUR = T.enter + .35;
const SX = 388, SY = 150, SW = 760, SH = SW * H / W;   // the monitor's screen, in the room
let world, room, lamp, monitor, screen, desk, br, tb, mouse, cap, tagR, newtab, black;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR, fadein: .6 },
    { at: T.door, file: "sfx/door.wav", gain: -9 },
    { at: T.steps, file: "sfx/steps.wav", gain: -12 },
    { at: T.mut1, file: V1.file, gain: -1, voice: true },
    { at: T.chair, file: "sfx/chair.wav", gain: -11 },
    { at: T.mut2, file: V2.file, gain: -1, voice: true },
    { at: T.clickBr, file: "sfx/click.wav", gain: -16 },
    { at: T.type, file: "sfx/type.wav", gain: -21, dur: T.enter - T.type - .3, fadeout: .1 },
    { at: T.enter, file: "sfx/key.wav", gain: -13 },
  ],
  build(root) {
    root.style.background = "#000";
    world = h("div", { style: { position: "absolute", inset: 0 } });
    root.append(world);
    room = h("div", { style: { position: "absolute", inset: "-60px", background: "radial-gradient(70% 60% at 22% 30%, #1a2233 0%, #0a0d14 55%, #040507 100%)" } });
    room.innerHTML = `<div style="position:absolute;left:120px;top:90px;width:300px;height:380px;background:linear-gradient(180deg,#2c3a55,#18233a);opacity:.55;
        -webkit-mask:repeating-linear-gradient(180deg,#000 0 16px,transparent 16px 21px)"></div>
      <div style="position:absolute;left:0;right:0;top:700px;bottom:0;background:linear-gradient(180deg,#17120e,#0b0907)"></div>
      <div style="position:absolute;left:0;right:0;top:696px;height:6px;background:#2a2119"></div>
      <div style="position:absolute;left:1240px;top:580px;width:120px;height:120px;border-radius:12px;background:#1b1612;box-shadow:0 0 0 1px #2a221b"></div>
      <div style="position:absolute;left:560px;top:742px;width:420px;height:30px;border-radius:7px;background:#141211;box-shadow:inset 0 0 0 1px #262220"></div>
      <div class="glow" style="position:absolute;left:${SX - 140}px;top:${SY - 100}px;width:${SW + 400}px;height:${SH + 360}px;background:radial-gradient(closest-side, rgba(90,140,255,.28), transparent);opacity:0"></div>`;
    lamp = h("div", { style: { position: "absolute", inset: 0, pointerEvents: "none", background: "linear-gradient(90deg, rgba(255,190,120,.35), transparent 40%)" } });
    monitor = h("div", { style: { position: "absolute", left: SX - 14 + "px", top: SY - 14 + "px", width: SW + 28 + "px", height: SH + 40 + "px", borderRadius: "14px",
      background: "#0b0b0d", boxShadow: "0 0 0 1px #222, 0 30px 80px rgba(0,0,0,.7)" } });
    monitor.innerHTML = `<div style="position:absolute;left:50%;bottom:-86px;width:120px;height:86px;transform:translateX(-50%);background:linear-gradient(90deg,#111,#1c1c1f,#111)"></div>
      <div style="position:absolute;left:50%;bottom:-96px;width:300px;height:12px;border-radius:6px;transform:translateX(-50%);background:#161618"></div>`;
    world.append(room, lamp, monitor);
    screen = h("div", { style: { position: "absolute", left: SX + "px", top: SY + "px", width: W + "px", height: H + "px", transformOrigin: "0 0",
      transform: `scale(${SW / W})`, overflow: "hidden", background: "#000" } });
    world.append(screen);
    desk = h("div", { style: { position: "absolute", inset: 0 } });
    desk.append(wallpaper("bloomDark"));
    [["Recycle Bin", "🗑️"], ["This PC", "🖥️"], ["Documents", "📁"]].forEach(([n, e], i) => desk.append(h("div", { html: `<div style="font-size:32px">${e}</div><div>${n}</div>`,
      style: { position: "absolute", left: "12px", top: 12 + i * 90 + "px", width: "82px", textAlign: "center", color: "#fff", font: `12px ${WFONT}`, textShadow: "0 1px 3px #000" } })));
    br = chrome11({ tabs: [{ title: "New Tab", color: "#5f6368" }], url: "" });
    newtab = h("div", { style: { position: "absolute", inset: 0, background: "#1f1f1f", display: "flex", flexDirection: "column", alignItems: "center", paddingTop: "200px", gap: "30px" } });
    newtab.innerHTML = `<div style="width:580px;height:48px;border-radius:24px;background:#303134;display:flex;align-items:center;gap:12px;padding:0 20px;color:#9aa0a6;font:15px ${WFONT}">${ICON.search}<span>Search or type a URL</span></div>
      <div style="display:flex;gap:28px">${["News", "Weather", "Music", "Add shortcut"].map((n, i) => `<div style="text-align:center;color:#bdc1c6;font:12px ${WFONT}"><div style="width:48px;height:48px;border-radius:50%;background:#35363a;display:grid;place-items:center;font-weight:600;color:#e8eaed;margin:0 auto 8px">${i < 3 ? n[0] : "+"}</div>${n}</div>`).join("")}</div>`;
    br.body.append(newtab);
    desk.append(br);
    tb = taskbar11({ apps: ["taskview", "files", "browser", "store"], time: "2:36 PM" });
    desk.append(tb);
    mouse = new Mouse(desk, true);
    screen.append(desk);
    black = h("div", { style: { position: "absolute", inset: 0, background: "#000", zIndex: 99 } });   // in from the silence's black
    root.append(black);
    cap = captions(root);
    tagR = tag(root, "Rohan", "Delhi", "हिन्दी", { x: 130, y: 120 });
  },
  at(t) {
    black.style.opacity = 1 - SOFT(p(t, 0, .7));
    lamp.style.opacity = 1 - p(t, .1, .6);
    room.querySelector(".glow").style.opacity = .8 + .2 * Math.sin(t * 2);
    // the push: from the desk into the monitor while Windows wakes, then the screen is the frame
    const k = SOFT(p(t, 3.6, 8.2));
    const S = lerp(1, W / SW, k), cx = SX + SW / 2, cy = SY + SH / 2;
    const fx = lerp(W / 2, cx, k), fy = lerp(H / 2 + 40, cy, k);
    const drift = 1 + .04 * (1 - k) * p(t, 0, 3.6);
    world.style.transformOrigin = "0 0";
    world.style.transform = `translate(${W / 2 - fx * S * drift}px, ${H / 2 - fy * S * drift}px) scale(${S * drift})`;
    room.style.transform = `translate(${(1 - k) * -14 * p(t, 0, 5)}px, 0)`;
    const brAt = tb.slotAt("browser");
    const mp = hand(t, [[0, [W / 2 + 60, H / 2 + 120]], [T.desk, [W / 2 + 40, H / 2 + 100]], [T.clickBr, brAt], [T.open + .4, brAt], [T.type, [W / 2 + 120, 300]]], 3);
    mouse.at(mp[0], mp[1], clicking(t, [T.clickBr]), true);
    const ok = p(t, T.open, T.open + .3);
    br.style.display = t >= T.open ? "" : "none";
    br.style.opacity = ok;
    br.style.transformOrigin = `${brAt[0]}px ${H}px`;
    br.style.transform = `scale(${.85 + .15 * SOFT(ok)}) translateY(${(1 - SOFT(ok)) * 40}px)`;
    tb.state(t >= T.open ? ["browser"] : [], t >= T.open ? "browser" : null, on(t, T.clickBr - .5, T.open) ? "browser" : null);
    const focus = t >= T.open + .4;
    br.typeUrl(t < T.type ? "" : QCH.slice(0, Math.floor((t - T.type) * 13)).join(""), focus && Math.floor(t * 2.4) % 2 === 0, focus);
    tagR(t, T.desk - .4, DUR + 2);
    cap(t, [said(V1, T.mut1, .5), said(V2, T.mut2, .5)]);
  },
});
