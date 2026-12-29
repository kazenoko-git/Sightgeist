/* 3. Discovery, Windows 11 dark: type sightgeist.wingit.tech, Download for Windows, run the
 * installer, and the pill appears; its eyes follow the mouse. The site is a picture of the
 * real site (render/site_shot.py). */
const DUR = 13.2;
const BX = 118, BY = 30, BW = 1300, BH = 730;  // the browser window
const URL_ = "sightgeist.wingit.tech";
let cam, br, site, newtab, bubble, inst, bar, sg, mouse, dl, siteInfo;
const T = { click: 1.0, type: 1.25, enter: 2.75, load: 2.95, dl: 4.9, bubble: 5.2, open: 6.3, inst: 6.6, done: 8.7, close: 9.2, pill: 9.5 };

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR },
    { at: T.click, file: "sfx/click.wav", gain: -8 },
    { at: T.type, file: "sfx/type.wav", gain: -14 },
    { at: T.enter, file: "sfx/click.wav", gain: -12 },
    { at: T.dl, file: "sfx/click.wav", gain: -8 },
    { at: T.open, file: "sfx/click.wav", gain: -8 },
    { at: T.pill, file: "sfx/whoosh.wav", gain: -20 },
  ],
  async build(root) {
    siteInfo = await fetch("/video/build/site.json").then((r) => r.json());
    cam = h("div", { style: { position: "absolute", inset: 0 } });
    root.append(cam);
    cam.append(wallpaper("bloomDark"));
    // a clean desktop: a few neutral icons
    const icons = [["Recycle Bin", "🗑️"], ["This PC", "🖥️"], ["Documents", "📁"]];
    icons.forEach(([n, e], i) => cam.append(h("div", { html: `<div style="font-size:34px">${e}</div><div>${n}</div>`, style: { position: "absolute", left: "14px",
      top: 14 + i * 92 + "px", width: "84px", textAlign: "center", color: "#fff", font: "12px 'Segoe UI', -apple-system, sans-serif", textShadow: "0 1px 3px #000" } })));
    br = chromeWindow({ x: BX, y: BY, w: BW, hh: BH, mac: false, dark: true, tabs: [{ title: "New tab", color: "#5f6368", letter: "" }], url: "", profile: "A", profileColor: "#7e57c2" });
    newtab = h("div", { style: { position: "absolute", inset: 0, background: "#202124", display: "flex", flexDirection: "column", alignItems: "center", paddingTop: "190px", gap: "34px" } });
    newtab.innerHTML = `<div style="width:560px;height:46px;border-radius:23px;background:#303134;display:flex;align-items:center;gap:12px;padding:0 18px;color:#9aa0a6;font:15px 'Segoe UI', -apple-system, sans-serif">${ICON.search}<span>Search or type a URL</span></div>
      <div style="display:flex;gap:26px">${["N", "W", "M", "+"].map((l, i) => `<div style="text-align:center;color:#bdc1c6;font:12px -apple-system, sans-serif"><div style="width:48px;height:48px;border-radius:50%;background:#35363a;display:grid;place-items:center;font-weight:600;color:#e8eaed;margin:0 auto 8px">${l}</div>${["News", "Weather", "Music", "Add shortcut"][i]}</div>`).join("")}</div>`;
    site = h("img", { src: "/video/build/site.png", style: { position: "absolute", left: 0, top: 0, width: BW + "px", opacity: 0 } });
    br.body.append(newtab, site);
    // Chrome's download bubble
    bubble = h("div", { style: { position: "absolute", right: "14px", top: "86px", width: "360px", borderRadius: "10px", background: "#2d2e31", color: "#e8eaed", zIndex: 5,
      boxShadow: "0 8px 30px rgba(0,0,0,.5)", font: "13px 'Segoe UI', -apple-system, sans-serif", padding: "14px 16px", opacity: 0 } });
    bubble.innerHTML = `<div style="font-weight:600;margin-bottom:12px">Recent download history</div>
      <div class="row" style="display:flex;gap:12px;align-items:center;padding:8px;border-radius:8px"><img src="/app/src-tauri/icons/64x64.png" width="32" height="32">
      <div style="flex:1"><div>Sightgeist-setup.exe</div><div class="st" style="color:#9aa0a6;font-size:12px;margin-top:2px">4.8 MB • Done</div><div class="pb" style="height:3px;background:#3c4043;border-radius:2px;margin-top:6px"><i style="display:block;height:100%;width:0;background:#8ab4f8;border-radius:2px"></i></div></div></div>`;
    br.append(bubble);
    dl = bubble.querySelector(".pb i");
    cam.append(br);
    // the installer
    inst = winWindow({ x: W / 2 - 250, y: H / 2 - 200, w: 500, hh: 380, dark: false, title: "Sightgeist Setup", icon: `<img src="/app/src-tauri/icons/32x32.png" width="16" height="16" style="display:block">` });
    inst.style.zIndex = 20;
    inst.body.innerHTML = `<div style="background:#fff;padding:18px 22px;border-bottom:1px solid #ddd;display:flex;justify-content:space-between;align-items:center">
        <div><div style="font-weight:700;font-size:13px">Installing</div><div class="what" style="font-size:12px;color:#555;margin-top:4px">Please wait while Sightgeist is being installed.</div></div>
        <img src="/app/src-tauri/icons/64x64.png" width="44" height="44"></div>
      <div style="padding:26px 30px;background:#f3f3f3;height:240px;font-size:12px;color:#333">
        <div class="file" style="margin-bottom:10px">Extract: Sightgeist.exe</div>
        <div style="height:16px;background:#e6e6e6;border:1px solid #bcbcbc"><i class="bar" style="display:block;height:100%;width:0;background:#06b025"></i></div>
        <div style="margin-top:20px;width:110px;height:24px;border:1px solid #adadad;background:#e1e1e1;display:grid;place-items:center">Show details</div></div>
      <div style="position:absolute;bottom:0;left:0;right:0;height:52px;border-top:1px solid #ddd;display:flex;justify-content:flex-end;gap:8px;align-items:center;padding:0 14px;background:#f0f0f0">
        <span style="width:80px;height:24px;border:1px solid #adadad;display:grid;place-items:center;color:#999">&lt; Back</span>
        <span class="nx" style="width:80px;height:24px;border:1px solid #0067c0;display:grid;place-items:center;color:#999">Next &gt;</span>
        <span style="width:80px;height:24px;border:1px solid #adadad;display:grid;place-items:center">Cancel</span></div>`;
    bar = inst.body.querySelector(".bar");
    cam.append(inst);
    cam.append(winTaskbar({ dark: true, apps: ["files", "browser", "store"], activeApp: "browser", time: "09:05", date: "28-12-2026" }));
    sg = new Sightgeist(cam, { x: W / 2 - 220, y: H - 48 - 78 });
    mouse = new Mouse(cam, true);
  },
  at(t) {
    const s = BW / 1536, d = siteInfo.download;
    const dlBtn = [BX + (d.x + d.width / 2) * s, BY + 80 + (d.y + d.height / 2) * s];
    const omniAt = [BX + 400, BY + 60];
    const bubbleRow = [BX + BW - 200, BY + 145];
    const mp = track(t, [[0, [900, 600]], [.3, [900, 600]], [T.click - .05, omniAt], [T.load + .3, omniAt], [T.dl - .1, dlBtn], [T.bubble + .2, dlBtn],
      [T.open - .1, bubbleRow], [T.inst + .3, bubbleRow], [T.close, [W / 2 + 120, H / 2 + 40]], [T.pill + .6, [W / 2 + 60, H - 220]],
      [T.pill + 1.5, [W / 2 - 340, H - 260]], [T.pill + 2.3, [W / 2 + 60, H - 290]], [T.pill + 2.9, [W / 2 + 90, H - 50]], [T.pill + 3.4, [W / 2 - 380, H - 60]], [DUR, [W / 2 - 150, H - 250]]]);
    const down = [T.click, T.dl, T.open].some((c) => on(t, c - .05, c + .1));
    mouse.at(mp[0], mp[1], down);
    br.url.textContent = t < T.click ? "" : t < T.enter ? typed(URL_, t, T.type, 15) + (Math.floor(t * 2.5) % 2 ? "|" : " ") : URL_;
    br.omni.style.boxShadow = on(t, T.click, T.enter) ? "inset 0 0 0 2px #8ab4f8" : "none";
    site.style.opacity = p(t, T.load, T.load + .25);
    const tab = br.querySelector("span[style*='flex:1']");
    if (tab) tab.textContent = t > T.load ? "Sightgeist — sees your screen, acts on it, draws the answer" : "New tab";
    bubble.style.opacity = fade(t, T.bubble, T.inst + .1, .15, .15);
    dl.style.width = (p(t, T.bubble, T.bubble + .8) * 100) + "%";
    bubble.querySelector(".st").textContent = t < T.bubble + .8 ? `${(p(t, T.bubble, T.bubble + .8) * 4.8).toFixed(1)} / 4.8 MB` : "4.8 MB • Done";
    bubble.querySelector(".row").style.background = on(t, T.open - .4, T.inst) ? "#3c4043" : "transparent";
    const iv = fade(t, T.inst, T.close, .12, .12);
    inst.style.display = iv > 0 ? "" : "none";
    inst.style.opacity = iv;
    inst.style.transform = `scale(${.96 + .04 * eo(p(t, T.inst, T.inst + .2))})`;
    bar.style.width = (eo(p(t, T.inst + .2, T.done)) * 100) + "%";
    inst.body.querySelector(".file").textContent = t < T.done ? ["Extract: Sightgeist.exe", "Extract: WebView2Loader.dll", "Create shortcut: Sightgeist.lnk"][Math.floor(p(t, T.inst, T.done) * 2.99)] : "Completed";
    // the pill pops up and looks at the mouse
    const pv = p(t, T.pill, T.pill + .35);
    sg.host.style.display = t >= T.pill ? "" : "none";
    sg.host.style.opacity = pv;
    sg.host.style.transform = `translateY(${(1 - eo(pv)) * 30}px) scale(${.9 + .1 * eo(pv)})`;
    sg.only({});
    sg.text("", "Control computer");
    sg.look(mouse.x, mouse.y);
    camera(cam, t, [[0, [1, W / 2, H / 2]], [T.pill + .8, [1, W / 2, H / 2]], [T.pill + 2.2, [2.5, W / 2 - 150, H - 120]], [DUR, [2.6, W / 2 - 150, H - 115]]]);
  },
});
