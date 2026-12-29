/* 4. Discovery, carrying straight on from Rohan's search: Enter, a plain search-results page (no
 * real search engine's name, look or colours) with Sightgeist's own title and description as the
 * top result. He clicks it: the real site (a picture of it, render/site_shot.py), Download for
 * Windows, the installer, and the pill appears above the taskbar; its eyes follow his mouse. */
const DUR = 11.2;
const URL_ = "sightgeist.wingit.tech";
const QUERY = "AI that can see my screen and help";
const S = { res: .12, click: 1.55 };
const T = { load: 1.7, dl: 3.45, bubble: 3.7, open: 4.8, inst: 5.05, done: 6.85, close: 7.2, pill: 7.5 };
const SITE = ["sightgeist.wingit.tech", "Sightgeist — sees your screen, acts on it, draws the answer", "A Mac assistant that sees your screen, uses your computer for you and draws answers right where you're looking. Built on Sarvam AI."];
const PAA = ["Is there an AI that can see my screen?", "Can an AI assistant control my computer?", "Which AI assistant understands Hindi?"];
let cam, br, site, serp, bubble, inst, bar, sg, mouse, dl, siteInfo, tb;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR },
    { at: S.click, file: "sfx/click.wav", gain: -16 },
    { at: T.dl, file: "sfx/click.wav", gain: -16 },
    { at: T.open, file: "sfx/click.wav", gain: -16 },
    { at: T.done + .1, file: "sfx/tone.wav", gain: -28 },
    { at: T.pill - .1, file: "sfx/swish.wav", gain: -26 },
  ],
  async build(root) {
    siteInfo = await fetch("/video/build/site.json").then((r) => r.json());
    cam = h("div", { style: { position: "absolute", inset: 0 } });
    root.append(cam);
    cam.append(wallpaper("bloomDark"));
    br = chrome11({ tabs: [{ title: "New Tab", color: "#5f6368" }], url: URL_ });
    site = h("img", { src: "/video/build/site.png", style: { position: "absolute", left: 0, top: 0, width: W + "px" } });
    br.body.append(site);
    // a plain depiction of the search page (dark theme, as his browser is): Sightgeist's real title and description on top
    serp = h("div", { style: { position: "absolute", inset: 0, background: "#202124", font: `14px Arial, ${WFONT}`, color: "#bdc1c6", overflow: "hidden" } });
    const G = [["G", "#8ab4f8"], ["o", "#f28b82"], ["o", "#fdd663"], ["g", "#8ab4f8"], ["l", "#81c995"], ["e", "#f28b82"]].map(([c, k]) => `<span style="color:${k}">${c}</span>`).join("");
    serp.innerHTML = `<div style="height:88px;display:flex;align-items:center;padding:0 0 0 28px;gap:36px">
        <div style="font:500 30px 'Product Sans', Arial, sans-serif;letter-spacing:-1px">${G}</div>
        <div style="width:690px;height:46px;border-radius:24px;background:#303134;display:flex;align-items:center;padding:0 20px;font-size:16px;color:#e8eaed;gap:12px"><span style="flex:1">${QUERY}</span><span style="color:#9aa0a6">✕</span><span style="width:1px;height:26px;background:#5f6368"></span>${ICON.search}</div></div>
      <div style="display:flex;gap:26px;padding:0 0 0 178px;font-size:14px;color:#9aa0a6;border-bottom:1px solid #3c4043;height:40px;align-items:flex-start">
        <span style="color:#e8eaed;border-bottom:3px solid #8ab4f8;padding-bottom:9px">All</span><span>Images</span><span>Videos</span><span>News</span><span>Shopping</span><span>More</span></div>
      <div style="padding:14px 0 0 178px;font-size:13px;color:#9aa0a6">About 1,24,00,000 results (0.38 seconds)</div>
      <div class="list" style="position:absolute;left:178px;top:170px;width:650px">
        <div class="r" style="margin-bottom:30px">
          <div style="display:flex;align-items:center;gap:12px"><span style="width:28px;height:28px;border-radius:50%;background:#fff;display:grid;place-items:center"><img src="/app/src-tauri/icons/32x32.png" width="18" height="18"></span>
            <div><div style="color:#dadce0;font-size:14px">Sightgeist</div><div style="color:#9aa0a6;font-size:12px">https://${SITE[0]}</div></div></div>
          <div class="ti" style="font-size:20px;color:#8ab4f8;margin:8px 0 4px;line-height:1.3">${SITE[1]}</div>
          <div style="font-size:14px;line-height:1.58;color:#bdc1c6">${SITE[2]}</div></div>
        <div style="font-size:20px;color:#e8eaed;margin-bottom:10px">People also ask</div>
        ${PAA.map((q) => `<div style="height:50px;border-top:1px solid #3c4043;display:flex;align-items:center;justify-content:space-between;font-size:16px;color:#e8eaed">${q}<span style="color:#9aa0a6">⌄</span></div>`).join("")}
      </div>`;
    br.body.append(serp);
    bubble = h("div", { style: { position: "absolute", right: "14px", top: "84px", width: "360px", borderRadius: "10px", background: "#2d2e31", color: "#e8eaed", zIndex: 5,
      boxShadow: "0 8px 30px rgba(0,0,0,.5)", font: `13px ${WFONT}`, padding: "14px 16px", opacity: 0 } });
    bubble.innerHTML = `<div style="font-weight:600;margin-bottom:12px">Recent download history</div>
      <div class="row" style="display:flex;gap:12px;align-items:center;padding:8px;border-radius:8px"><img src="/app/src-tauri/icons/64x64.png" width="32" height="32">
      <div style="flex:1"><div>Sightgeist-setup.exe</div><div class="st" style="color:#9aa0a6;font-size:12px;margin-top:2px">4.8 MB • Done</div><div class="pb" style="height:3px;background:#3c4043;border-radius:2px;margin-top:6px"><i style="display:block;height:100%;width:0;background:#8ab4f8;border-radius:2px"></i></div></div></div>`;
    br.append(bubble);
    dl = bubble.querySelector(".pb i");
    cam.append(br);
    inst = winWindow({ x: W / 2 - 250, y: H / 2 - 220, w: 500, hh: 380, dark: false, title: "Sightgeist Setup", icon: `<img src="/app/src-tauri/icons/32x32.png" width="16" height="16" style="display:block">` });
    inst.style.zIndex = 20;
    inst.style.font = `12px ${WFONT}`;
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
    tb = taskbar11({ apps: ["taskview", "files", "browser", "store", "sightgeist"], running: ["browser"], active: "browser", time: "2:36 PM" });
    cam.append(tb);
    sg = new Sightgeist(cam, { x: W / 2 - 220, y: H - 48 - 82 });
    mouse = new Mouse(cam, true);
  },
  at(t) {
    const d = siteInfo.download;
    const dlBtn = [d.x + d.width / 2, br.top + d.y + d.height / 2];
    const bubbleRow = [W - 200, 150];
    const res = [178 + 230, br.top + 170 + 58];
    const mp = hand(t, [[0, [W / 2 + 120, 300]], [.55, [W / 2 + 120, 300]], [S.click, res], [T.load + .5, res], [T.dl, dlBtn], [T.bubble + .3, dlBtn], [T.open, bubbleRow], [T.inst + .3, bubbleRow],
      [T.close, [W / 2 + 160, H / 2 + 60]], [T.pill + .9, [W / 2 + 80, H - 230]], [T.pill + 2.1, [W / 2 + 200, 420]], [DUR, [W / 2 + 200, 420]]], 7);
    mouse.at(mp[0], mp[1], clicking(t, [S.click, T.dl, T.open]));
    br.typeUrl(t < S.click + .1 ? QUERY : URL_, false, t < S.res);
    const sv = p(t, S.res, S.res + .3);
    serp.style.display = t < T.load + .3 ? "" : "none";
    serp.style.opacity = sv * (1 - p(t, T.load, T.load + .3));
    serp.querySelector(".list").style.transform = `translateY(${(1 - eo(sv)) * 10}px)`;
    serp.querySelector(".ti").style.textDecoration = on(t, S.click - .35, T.load) ? "underline" : "none";
    const ld = p(t, T.load, T.load + .35);
    site.style.opacity = ld;
    site.style.transform = `translateY(${(1 - eo(ld)) * 14}px)`;
    br.tabEls[0].querySelector(".tt").textContent = t > T.load ? "Sightgeist — sees your screen, acts on it, draws the answer" : t > S.res ? QUERY : "New Tab";
    bubble.style.opacity = fade(t, T.bubble, T.inst + .1, .15, .15);
    dl.style.width = (p(t, T.bubble, T.bubble + .8) * 100) + "%";
    bubble.querySelector(".st").textContent = t < T.bubble + .8 ? `${(p(t, T.bubble, T.bubble + .8) * 4.8).toFixed(1)} / 4.8 MB` : "4.8 MB • Done";
    bubble.querySelector(".row").style.background = on(t, T.open - .4, T.inst) ? "#3c4043" : "transparent";
    const iv = fade(t, T.inst, T.close, .14, .14);
    inst.style.display = iv > 0 ? "" : "none";
    inst.style.opacity = iv;
    inst.style.transform = `scale(${.94 + .06 * POP(p(t, T.inst, T.inst + .25))})`;
    bar.style.width = (eo(p(t, T.inst + .2, T.done)) * 100) + "%";
    inst.body.querySelector(".file").textContent = t < T.done ? ["Extract: Sightgeist.exe", "Extract: WebView2Loader.dll", "Create shortcut: Sightgeist.lnk"][Math.floor(p(t, T.inst, T.done) * 2.99)] : "Completed";
    tb.state(t > T.close ? ["browser", "sightgeist"] : ["browser"], "browser");
    const pv = p(t, T.pill, T.pill + .4);
    sg.host.style.display = t >= T.pill ? "" : "none";
    sg.host.style.opacity = Math.min(1, pv * 2);
    sg.host.style.transform = `translateY(${(1 - POP(pv)) * 40}px) scale(${.85 + .15 * POP(pv)})`;
    sg.only({});
    sg.text("", "Control computer");
    sg.look(mouse.x, mouse.y);
    cam2(t, [[0, [1.04, W / 2, H / 2]], [T.close, [1, W / 2, H / 2]], [T.pill + .5, [1, W / 2, H / 2]], [T.pill + 2.15, [1.5, W / 2, H - 200]], [DUR, [1.5, W / 2, H - 200]]], [[cam, 1]]);
  },
});
