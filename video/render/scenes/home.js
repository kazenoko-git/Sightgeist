/* 3. Rohan comes home. Mostly sound: the door, footsteps, the chair, the PC waking. Two muttered
 * lines about AI. The camera starts on his dark desk and pushes into the monitor as Windows
 * wakes: the lock screen, "Welcome", the desktop. He opens the browser and types the address. */
const V1 = SG.voices["r-mut1"], V2 = SG.voices["r-mut2"];
const URL_ = "sightgeist.wingit.tech";
const T = { door: .35, steps: 1.0, mut1: 1.9, chair: 4.2, power: 5.0, lit: 5.35, mut2: 6.2, unlock: 8.4, desk: 9.7,
            clickBr: 11.0, open: 11.15, type: 11.9 };
T.enter = T.type + URL_.length / 14 + .25;
const DUR = T.enter + .35;
const SX = 388, SY = 150, SW = 760, SH = SW * H / W;   // the monitor's screen, in the room
let world, room, lamp, monitor, screen, lock, welcome, desk, br, tb, mouse, cap, tagR, newtab;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -28, dur: DUR, fadein: .5 },
    { at: T.door, file: "sfx/door.wav", gain: -4 },
    { at: T.steps, file: "sfx/steps.wav", gain: -6 },
    { at: T.mut1, file: V1.file, gain: -1, voice: true },
    { at: T.chair, file: "sfx/chair.wav", gain: -5 },
    { at: T.power, file: "sfx/pc_on.wav", gain: -12, dur: DUR - T.power, fadeout: .6 },
    { at: T.mut2, file: V2.file, gain: -1, voice: true },
    { at: T.unlock - .02, file: "sfx/click.wav", gain: -12 },
    { at: T.desk - .2, file: "sfx/chime.wav", gain: -14 },
    { at: T.clickBr, file: "sfx/click.wav", gain: -10 },
    { at: T.type, file: "sfx/type.wav", gain: -15 },
    { at: T.type + .9, file: "sfx/type.wav", gain: -16, offset: .2 },
    { at: T.enter - .05, file: "sfx/key.wav", gain: -6 },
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
      <div style="position:absolute;left:480px;top:722px;width:560px;height:46px;border-radius:8px;background:#141211;box-shadow:inset 0 0 0 1px #262220"></div>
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
    lock = h("div", { style: { position: "absolute", inset: 0, zIndex: 80 } });
    lock.append(wallpaper("bloomDark"));
    lock.append(h("div", { html: `<div style="font:600 112px ${WFONT};letter-spacing:-2px">2:36</div><div style="font:500 24px ${WFONT};margin-top:-4px">Tuesday, 29 December</div>`,
      style: { position: "absolute", left: 0, right: 0, top: "120px", textAlign: "center", color: "#fff", textShadow: "0 2px 20px rgba(0,0,0,.3)" } }));
    lock.append(h("div", { html: `${ICON.wifi}<svg width="24" height="12" viewBox="0 0 24 12"><rect x=".5" y=".5" width="20" height="11" rx="2.5" fill="none" stroke="#fff"/><rect x="2" y="2" width="13" height="8" rx="1.3" fill="#fff"/></svg>`,
      style: { position: "absolute", right: "28px", bottom: "26px", display: "flex", gap: "16px", color: "#fff" } }));
    screen.append(lock);
    welcome = h("div", { style: { position: "absolute", inset: 0, zIndex: 79, background: "rgba(10,20,45,.55)", backdropFilter: "blur(30px)", display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center", gap: "18px", color: "#fff", font: `500 26px ${WFONT}` } });
    welcome.innerHTML = `<div style="width:150px;height:150px;border-radius:50%;background:#5a6b8c;display:grid;place-items:center"><svg width="80" height="80" viewBox="0 0 80 80"><circle cx="40" cy="30" r="15" fill="#dfe6f3"/><path d="M12 72a28 22 0 0 1 56 0z" fill="#dfe6f3"/></svg></div>
      <div style="font-size:30px">Rohan</div><div class="dots" style="position:relative;width:40px;height:40px"></div><div style="font-size:18px;opacity:.85">Welcome</div>`;
    const dots = welcome.querySelector(".dots");
    for (let i = 0; i < 5; i++) dots.append(h("i", { style: { position: "absolute", left: "18px", top: "0", width: "5px", height: "5px", borderRadius: "50%", background: "#fff", transformOrigin: "2.5px 20px" } }));
    screen.append(welcome);
    cap = captions(root, { bottom: 50 });
    tagR = tag(root, "Rohan", "Delhi", "हिन्दी", { y: 120 });
  },
  at(t) {
    lamp.style.opacity = 1 - p(t, .1, .6);
    const lit = p(t, T.lit, T.lit + .5);
    room.querySelector(".glow").style.opacity = lit * (.8 + .2 * Math.sin(t * 2));
    screen.style.filter = `brightness(${lit})`;
    lock.style.display = t < T.unlock + .5 ? "" : "none";
    lock.style.transform = `translateY(${-H * SOFT(p(t, T.unlock, T.unlock + .45))}px)`;
    welcome.style.display = on(t, T.unlock, T.desk + .4) ? "flex" : "none";
    welcome.style.opacity = 1 - p(t, T.desk, T.desk + .4);
    [...welcome.querySelectorAll(".dots i")].forEach((d, i) => { d.style.transform = `rotate(${(t * 300 - i * 24) % 360}deg)`; });
    // the push: from the desk into the monitor while Windows wakes, then the screen is the frame
    const k = SOFT(p(t, 4.6, 9.4));
    const S = lerp(1, W / SW, k), cx = SX + SW / 2, cy = SY + SH / 2;
    const fx = lerp(W / 2, cx, k), fy = lerp(H / 2 + 40, cy, k);
    const drift = 1 + .04 * (1 - k) * p(t, 0, 4.6);
    world.style.transformOrigin = "0 0";
    world.style.transform = `translate(${W / 2 - fx * S * drift}px, ${H / 2 - fy * S * drift}px) scale(${S * drift})`;
    room.style.transform = `translate(${(1 - k) * -14 * p(t, 0, 5)}px, 0)`;
    const brAt = tb.slotAt("browser");
    const mp = hand(t, [[T.unlock - .8, [W / 2 + 60, H / 2 + 120]], [T.unlock, [W / 2 + 30, H / 2 + 60]], [T.desk + .3, [W / 2 + 30, H / 2 + 60]],
                        [T.clickBr, brAt], [T.open + .4, brAt], [T.type, [W / 2 + 120, 300]]], 3);
    mouse.at(mp[0], mp[1], clicking(t, [T.unlock, T.clickBr]), t > T.unlock - .8);
    const ok = p(t, T.open, T.open + .3);
    br.style.display = t >= T.open ? "" : "none";
    br.style.opacity = ok;
    br.style.transformOrigin = `${brAt[0]}px ${H}px`;
    br.style.transform = `scale(${.85 + .15 * SOFT(ok)}) translateY(${(1 - SOFT(ok)) * 40}px)`;
    tb.state(t >= T.open ? ["browser"] : [], t >= T.open ? "browser" : null, on(t, T.clickBr - .5, T.open) ? "browser" : null);
    const focus = t >= T.open + .4;
    br.typeUrl(t < T.type ? "" : typed(URL_, t, T.type, 14), focus && Math.floor(t * 2.4) % 2 === 0, focus);
    tagR(t, T.desk + .2, DUR + 2);
    cap(t, [said(V1, T.mut1, .5), said(V2, T.mut2, .5)]);
  },
});
