/* 1. Overwhelm, as an escalation in three stages that rise with Winter's crescendo.
 * 1 (0-5 s): one calm chat app, its question already typed: sent on the first beat, a wait, then a non-answer ("describe your screen").
 * 2 (5-9.6 s): more chat apps slide in, each a different kind (a sidebar chat with a model picker, a
 *    centred prompt with chips and an upgrade wall, a dark one that keeps "thinking", a long-document
 *    reader that answers Hindi with a wall of English, a search chat that hits its limit). Each voice
 *    reacts to the thing on screen.
 * 3 (9.6-14 s): the windows multiply, shrink and tile, faster and faster, the voices overlap, and it
 *    cuts to silence on the music's peak.
 * Every app is generic and invented: no real product's name, logo, colours or exact layout. */
const VO = SG.voices;
const DUR = 14.0;
const AW = 560, AH = 372;
const FONT = "'Inter', -apple-system, 'Kohinoor Devanagari', sans-serif";
// stage 2: [kind, enters at]
const KINDS = [["calm", 0], ["picker", 5.0], ["upgrade", 6.1], ["think", 6.85], ["reader", 7.5], ["limit", 8.3]];
// [voice, at, pan, gain]: stages 1-2 react to one thing each; stage 3 overlaps
const LINES = [["o-kn", 1.95, 0, -1], ["o-hi", 5.6, -.5, -1], ["o-en1", 6.5, .35, -1], ["o-hi2", 7.15, .55, -1], ["o-en6", 7.85, -.2, -1],
  ["o-ta", 8.55, -.55, -1], ["o-en3", 9.05, .6, 0],
  ["o-te", 9.75, -.7, 0], ["o-bn", 10.3, .7, 0], ["o-en2", 10.75, -.3, 1], ["o-mr", 11.2, .45, 1], ["o-en5", 11.6, -.6, 2], ["o-en7", 12.0, .25, 2],
  ["o-en4", 12.35, -.8, 3], ["o-kn", 12.7, .8, 3], ["o-en1", 12.95, -.1, 3], ["o-hi", 13.15, .5, 4], ["o-ta", 13.3, -.45, 4], ["o-en6", 13.45, .1, 5], ["o-hi2", 13.6, -.75, 5], ["o-en3", 13.7, .65, 5]];
const STAGE3 = [9.6, 10.9, 11.9, 12.7, 13.25, 13.65];   // tile layouts: each a new, denser grid
const GRIDS = [[3, 2], [4, 3], [6, 4], [8, 6], [11, 8], [15, 10]];
let stage, wins = {}, grid, words = [], cap, scan;
const NEAR = { "o-hi": 1, "o-en1": 2, "o-hi2": 2, "o-en6": 3, "o-ta": 4, "o-en3": 5 };   // stage 2: the app each voice reacts to
const pos = {};
const OS = 40;

function appWin(name, dark) {
  const w = h("div", { style: { position: "absolute", width: AW + "px", height: AH + "px", borderRadius: "14px", overflow: "hidden", font: `14px ${FONT}`,
    background: dark ? "#141418" : "#fbfbfc", color: dark ? "#e8e8ec" : "#1d1d22", boxShadow: "0 24px 70px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.08)" } });
  w.innerHTML = `<div style="height:34px;display:flex;align-items:center;gap:7px;padding:0 12px;background:${dark ? "#1d1d22" : "#efeff2"};font-size:12px;color:${dark ? "#9a9aa6" : "#6b6b76"}">
    <i style="width:10px;height:10px;border-radius:50%;background:${dark ? "#3a3a44" : "#d4d4da"}"></i><i style="width:10px;height:10px;border-radius:50%;background:${dark ? "#3a3a44" : "#d4d4da"}"></i>
    <span style="flex:1;text-align:center;margin-right:34px">${name}</span></div><div class="in" style="position:absolute;left:0;right:0;top:34px;bottom:0"></div>`;
  return w;
}
const box = (txt, dark, extra = "") => `<div class="box" style="position:absolute;left:28px;right:28px;bottom:20px;height:46px;border-radius:23px;display:flex;align-items:center;padding:0 18px;gap:10px;
  background:${dark ? "#22222a" : "#fff"};border:1px solid ${dark ? "#33333d" : "#e1e1e6"};color:${dark ? "#c8c8d0" : "#55555f"}${extra}"><span class="q">${txt}</span><span class="cr" style="width:1.5px;height:18px;background:currentColor;opacity:0"></span><span style="flex:1"></span>
  <span style="width:30px;height:30px;border-radius:50%;background:${dark ? "#3a3a46" : "#1d1d22"};display:grid;place-items:center"><svg width="13" height="13" viewBox="0 0 16 16"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="#fff" stroke-width="2"/></svg></span></div>`;
const spinner = () => `<svg class="spin" width="22" height="22" viewBox="0 0 22 22"><circle cx="11" cy="11" r="8" fill="none" stroke="currentColor" stroke-opacity=".2" stroke-width="2.5"/><path d="M11 3a8 8 0 0 1 8 8" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>`;
const MODELS = ["Lumen 3", "Lumen 3 mini", "Lumen 3.5", "Lumen 3.5 Turbo", "Lumen 4 (preview)", "Lumen 4o", "Lumen 4o mini", "Lumen 4.1 nano", "Lumen o2", "Lumen o2 pro", "Lumen 5 beta", "Lumen Legacy"];
const WALLTXT = "Certainly! Here is a detailed overview of the document you uploaded. The billing statement covers the period from 1 November to 30 November and includes several line items, adjustments and applicable taxes. To understand the total amount, first review the summary section, which lists the opening balance, payments received, and any outstanding dues carried forward from the previous cycle. Next, examine the itemised charges. Each charge is described with its unit rate, quantity and the tax component levied under the applicable slab. Note that late payment surcharges, if any, are computed on the basis of the due date mentioned in the header. Finally, consider the payment options available, including online transfer, auto-debit and…";

function makeApp(kind) {
  const dark = kind === "think" || kind === "limit";
  const w = appWin({ calm: "Assistant", picker: "Chat", upgrade: "Ask", think: "Assistant · Deep", reader: "Reader", limit: "Search chat" }[kind], dark);
  const inn = w.querySelector(".in");
  if (kind === "calm") {
    inn.innerHTML = `<div class="hello" style="position:absolute;left:0;right:0;top:92px;text-align:center;font:600 24px ${FONT}">How can I help today?</div>
      <div class="user" style="position:absolute;right:28px;top:40px;max-width:330px;padding:10px 14px;border-radius:16px;background:#ececf1;opacity:0">मेरी स्क्रीन पर ये error क्या है?</div>
      <div class="wait" style="position:absolute;left:28px;top:104px;display:flex;align-items:center;gap:10px;color:#8a8a96;opacity:0">${spinner()}<span>Thinking…</span></div>
      <div class="ans" style="position:absolute;left:28px;right:40px;top:104px;line-height:1.5;opacity:0"></div>${box("", false)}`;
  } else if (kind === "picker") {
    inn.innerHTML = `<div style="position:absolute;left:0;top:0;bottom:0;width:150px;background:#f1f1f4;padding:12px 10px;font-size:12px;color:#55555f">
        <div style="font-weight:600;margin-bottom:10px">+ New chat</div>${["Trip plan", "Fix my resume", "Email to bank", "Excel formula help", "What is SIP?", "Recipe ideas"].map((s) => `<div style="padding:6px 6px;border-radius:6px">${s}</div>`).join("")}</div>
      <div class="pick" style="position:absolute;left:166px;top:12px;padding:6px 10px;border-radius:8px;font-weight:600;background:#ececf1">Lumen 4o ▾</div>
      <div class="menu" style="position:absolute;left:166px;top:46px;width:200px;border-radius:10px;background:#fff;box-shadow:0 10px 30px rgba(0,0,0,.22);padding:6px;font-size:12px;opacity:0;z-index:2">
        ${MODELS.map((m, i) => `<div style="padding:4px 8px;border-radius:6px;${i === 5 ? "background:#ececf1" : ""}">${m}${i === 4 || i === 10 ? ' <span style="color:#b07b00">new</span>' : i === 9 ? ' <span style="color:#888">Pro</span>' : ""}</div>`).join("")}</div>
      <div style="position:absolute;left:166px;right:20px;top:110px;text-align:center;font:600 20px ${FONT};color:#33333c">What's on your mind?</div>${box("Message Chat", false, ";left:166px")}`;
  } else if (kind === "upgrade") {
    inn.innerHTML = `<div style="position:absolute;left:0;right:0;top:0;height:30px;background:#fff4e0;color:#7a4b00;font-size:12px;display:flex;align-items:center;justify-content:center;gap:8px">You're on the Free plan · <b>Upgrade to Pro</b></div>
      <div style="position:absolute;left:0;right:0;top:66px;text-align:center;font:600 22px ${FONT}">Ask anything</div>
      <div style="position:absolute;left:0;right:0;top:110px;display:flex;justify-content:center;gap:8px;font-size:12px">${["✎ Write", "◎ Learn", "</> Code", "☰ Plan", "★ Pro tools"].map((c) => `<span style="padding:6px 12px;border-radius:16px;border:1px solid #e1e1e6">${esc(c)}</span>`).join("")}</div>
      <div class="price" style="position:absolute;left:36px;right:36px;top:52px;bottom:16px;border-radius:14px;background:#fff;box-shadow:0 14px 40px rgba(0,0,0,.28);padding:16px;opacity:0;z-index:3">
        <div style="font:700 17px ${FONT};margin-bottom:12px">Choose your plan</div><div style="display:flex;gap:10px">
        ${[["Free", "$0", "", "Limited messages"], ["Plus", "$20/mo", "≈ ₹1,700", "More messages"], ["Pro", "$200/mo", "≈ ₹17,000", "Everything"]].map(([n, pr, r, d], i) =>
          `<div style="flex:1;border:1px solid ${i === 2 ? "#1d1d22" : "#e1e1e6"};border-radius:10px;padding:10px"><div style="font-weight:600">${n}</div><div style="font:700 20px ${FONT};margin-top:4px">${pr}</div><div style="font-size:12px;color:#b23b3b;height:16px">${r}</div><div style="font-size:11px;color:#777;margin-top:4px">${d}</div><div style="margin-top:10px;padding:6px;border-radius:8px;text-align:center;font-size:12px;${i === 2 ? "background:#1d1d22;color:#fff" : "background:#f1f1f4"}">${i ? "Upgrade" : "Current"}</div></div>`).join("")}</div></div>
      ${box("Ask anything", false)}`;
  } else if (kind === "think") {
    inn.innerHTML = `<div style="position:absolute;right:24px;top:22px;padding:8px 12px;border-radius:14px;background:#26262e">Can you fill this form for me?</div>
      <div style="position:absolute;left:24px;top:70px;font-size:13px;color:#9a9aa6;display:flex;gap:8px;align-items:center">${spinner()}<span class="tt">Thinking</span></div>
      <div class="trace" style="position:absolute;left:24px;right:24px;top:100px;font-size:12px;line-height:1.55;color:#6f6f7c;border-left:2px solid #2e2e38;padding-left:12px;height:180px;overflow:hidden"></div>${box("", true)}`;
  } else if (kind === "reader") {
    inn.innerHTML = `<div class="drop" style="position:absolute;left:24px;right:24px;top:16px;height:64px;border:2px dashed #cfcfd8;border-radius:12px;display:flex;align-items:center;justify-content:center;gap:10px;color:#77778a;font-size:13px">
        <span style="font-size:20px">⤓</span> Drop files here · PDF, DOCX up to 20 MB</div>
      <div class="file" style="position:absolute;left:24px;top:16px;padding:8px 12px;border-radius:10px;background:#f1f1f4;font-size:12px;opacity:0">📄 bill-november.pdf · 38 pages</div>
      <div class="hq" style="position:absolute;right:24px;top:18px;padding:8px 12px;border-radius:14px;background:#ececf1;opacity:0">इसमें मेरा बिल कितना है?</div>
      <div class="wall" style="position:absolute;left:24px;right:24px;top:66px;bottom:80px;font-size:11.5px;line-height:1.45;color:#33333c;overflow:hidden;opacity:0"></div>${box("Ask about your files", false)}`;
  } else if (kind === "limit") {
    inn.innerHTML = `<div style="position:absolute;right:24px;top:20px;padding:8px 12px;border-radius:14px;background:#26262e">Just book the cheapest train for me</div>
      <div class="steps" style="position:absolute;left:24px;top:64px;right:60px;font-size:12px;line-height:1.6;color:#c8c8d0;opacity:0">Here are 12 steps you can follow:<br>1. Open the railway booking website.<br>2. Create an account and verify your phone…<br>3. Enter your source and destination…</div>
      <div class="err" style="position:absolute;left:24px;right:24px;top:166px;padding:10px 12px;border-radius:10px;background:#3a1517;color:#ff9b9b;font-size:12px;opacity:0">⚠ Error 429: Too many requests. Please slow down.</div>
      <div class="lim" style="position:absolute;left:24px;right:24px;top:214px;padding:12px;border-radius:12px;background:#24242c;border:1px solid #3a3a46;font-size:12.5px;opacity:0"><b>You've reached your message limit.</b><br><span style="color:#9a9aa6">Upgrade, or try again at 7:40 PM.</span></div>
      ${box("", true)}<div style="position:absolute;left:40px;bottom:72px;display:flex;gap:6px;font-size:11px;color:#9a9aa6"><span style="padding:3px 9px;border-radius:10px;border:1px solid #3a3a46">⌕ Search <b style="color:#6fa8ff">on</b></span><span style="padding:3px 9px;border-radius:10px;border:1px solid #3a3a46">Reason</span></div>`;
  }
  return w;
}

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/drone.wav", gain: -21, dur: DUR, fadein: 3 },
    { at: .3, file: "sfx/key.wav", gain: -18 },
    ...KINDS.slice(1).map(([, at]) => ({ at: at, file: "sfx/swish.wav", gain: -26 })),   // the swish peaks at the slide's fastest (.22 s in)
    ...STAGE3.map((at, i) => ({ at: at - .02, file: `sfx/glitch${(i % 3) + 1}.wav`, gain: -27 + i * 1.5 })),
    ...LINES.map(([id, at, pan, gain]) => ({ at, file: VO[id].file, pan, gain: gain - 2, voice: true })),
  ],
  build(root) {
    root.style.background = "#000";
    stage = h("div", { style: { position: "absolute", inset: 0, background: "radial-gradient(1100px 700px at 50% 45%, #15151c, #030304)" } });
    root.append(stage);
    for (const [k] of KINDS) { wins[k] = makeApp(k); stage.append(wins[k]); }
    // overscanned by OS px on every side: its shake (up to 7 px) and its colour-split shadows (8 px) never
    // uncover the frame's edge, where the cyan shadow used to show as a line on the left
    grid = h("div", { style: { position: "absolute", inset: -OS + "px", display: "none", background: "#050507" } });
    root.append(grid);
    words = LINES.slice(1).map(([id, at, pan], i) => {
      const v = VO[id];
      const el = h("div", { style: { position: "absolute", zIndex: 9, color: "#fff", whiteSpace: "nowrap", textShadow: "0 2px 14px #000, 0 0 2px #000" } });
      el.innerHTML = `<div style="font:800 ${30 + (i % 3) * 6}px ${FONT}, 'Tamil Sangam MN', 'Kohinoor Bangla', 'Kohinoor Telugu', 'Kannada Sangam MN'">${esc(v.text)}</div>` +
        (v.english ? `<div style="font:600 14px ${FONT};opacity:.75">${esc(v.english)}</div>` : "");
      el.at = at; el.pan = pan; el.dur = v.dur; el.near = i < 6 ? NEAR[id] : null; el.k = i;
      root.append(el); return el;
    });
    scan = h("div", { style: { position: "absolute", inset: 0, zIndex: 8, pointerEvents: "none", background: "repeating-linear-gradient(0deg, rgba(255,255,255,.03) 0 1px, transparent 1px 3px)" } });
    root.append(scan);
    cap = captions(root);
    // part of the picture, not a caption: it stays in the clean cut, for the whole intro, gone at the hard cut
    root.append(h("div", { text: "*Heavily dramatised.", style: { position: "absolute", left: "22px", bottom: "16px", zIndex: 999, font: "500 14px 'Inter', sans-serif", color: "rgba(200,200,208,.78)", textShadow: "0 0 3px rgba(0,0,0,.9), 0 1px 4px rgba(0,0,0,.7)", letterSpacing: ".01em" } }));
  },
  at(t) {
    const f = Math.floor(t * 30);
    // stage 3's tiles are copies of the windows in their worst state: made once, when stage 2 has peaked
    if (t >= STAGE3[0] && !grid.children.length) {
      STAGE3.forEach((_, gi) => {
        const [c, r] = GRIDS[gi], layer = h("div", { style: { position: "absolute", left: OS + "px", top: OS + "px", width: W + "px", height: H + "px", display: "none" } });
        const tw = (W - 20) / c, th = tw * AH / AW, oy = (H - th * r) / 2;
        for (let i = 0; i < c * r; i++) {
          const cl = wins[KINDS[1 + ((i * 7 + gi * 3) % 5)][0]].cloneNode(true);
          Object.assign(cl.style, { left: 10 + (i % c) * tw + "px", top: oy + Math.floor(i / c) * th + "px", transformOrigin: "0 0", transform: `scale(${(tw - 6) / AW})`, filter: "none", opacity: 1, display: "" });
          layer.append(cl);
        }
        grid.append(layer);
      });
    }
    // ---- stage 1: the calm app, centred and large ----
    const ci = wins.calm.querySelector(".in");
    const q = [..."मेरी स्क्रीन पर ये error क्या है?"];
    ci.querySelector(".q").textContent = t < .3 ? q.join("") : "";
    ci.querySelector(".cr").style.opacity = t < .3 ? 1 : 0;
    ci.querySelector(".hello").style.opacity = 1 - p(t, .3, .45);
    ci.querySelector(".user").style.opacity = p(t, .3, .45);
    ci.querySelector(".wait").style.opacity = on(t, .5, 1.55) ? 1 : 0;
    ci.querySelector(".spin").style.transform = `rotate(${t * 300}deg)`;
    const ans = "I'm not able to see your screen. Could you describe what you're looking at, or copy the error text here?";
    ci.querySelector(".ans").textContent = t < 1.55 ? "" : ans.slice(0, Math.floor(p(t, 1.55, 2.35) * ans.length));
    ci.querySelector(".ans").style.opacity = t >= 1.55 ? 1 : 0;
    // ---- stage 2: the others slide in; the row tightens with each ----
    const n = KINDS.filter(([, a]) => t >= a).length;
    // a fanned row: each new app makes them all smaller and spreads them so each stays mostly visible
    const SCS = [1.35, 1.0, .82, .7, .6, .52];
    const lay = (m) => { const sc = SCS[m - 1], step = m > 1 ? Math.min(AW * sc * .92, (W - 100 - AW * sc) / (m - 1)) : 0;
      return { sc, step, left: (W - (AW * sc + (m - 1) * step)) / 2, spread: Math.min(1, (m - 1) / 3) }; };
    const lastA = KINDS[n - 1][1], u = n > 1 ? SOFT(p(t, lastA, lastA + .45)) : 1;
    const L0 = lay(Math.max(1, n - 1)), L1 = lay(n);
    const sc = lerp(L0.sc, L1.sc, u), step = lerp(L0.step, L1.step, u), left = lerp(L0.left, L1.left, u), spread = lerp(L0.spread, L1.spread, u);
    KINDS.forEach(([k, a], i) => {
      const w = wins[k];
      const slotX = left + i * step;
      const slotY = H / 2 - AH * sc / 2 + (i % 2 ? 60 : -50) * spread - 10;
      const k0 = i === 0 ? 1 : SOFT(p(t, a, a + .45));
      const x = i === 0 ? slotX : lerp(W + 60, slotX, k0);
      w.style.display = t >= a ? "" : "none";
      w.style.zIndex = 1 + i;
      w.style.transformOrigin = "0 0"; w.style.left = "0px"; w.style.top = "0px";
      w.style.transform = `translate(${x}px, ${slotY}px) scale(${sc}) rotate(${(i % 2 ? 1 : -1) * spread * 1.2}deg)`;
      w.style.opacity = i === 0 ? 1 : Math.min(1, k0 * 2);
      pos[i] = [x + AW * sc / 2, slotY, slotY + AH * sc];
      w.style.filter = i < n - 2 ? `brightness(${1 - .25 * (n - 2 - i) / 4})` : "none";
    });
    const pk = wins.picker.querySelector(".menu");
    pk.style.opacity = p(t, 5.35, 5.55); pk.style.transform = `translateY(${(1 - eo(p(t, 5.35, 5.6))) * -8}px)`;
    const pr = wins.upgrade.querySelector(".price");
    pr.style.opacity = p(t, 6.4, 6.6); pr.style.transform = `scale(${.94 + .06 * POP(p(t, 6.4, 6.65))})`;
    const trace = ["Understanding the request…", "The user wants a form filled.", "I cannot interact with forms directly.", "Considering what the form might contain…",
      "Perhaps I should explain how forms work.", "Reconsidering the approach…", "Drafting general guidance on filling forms…", "Checking guidelines…", "Re-reading the question…", "Thinking about the best way to explain…"];
    wins.think.querySelector(".trace").innerHTML = trace.slice(0, Math.max(0, Math.floor((t - 7.05) * 6))).map((s) => `<div>${s}</div>`).join("");
    wins.think.querySelector(".tt").textContent = `Thinking · ${Math.max(0, Math.floor((t - 6.85) * 9))}s`;
    wins.think.querySelector(".spin").style.transform = `rotate(${t * 300}deg)`;
    const r = wins.reader;
    r.querySelector(".drop").style.opacity = 1 - p(t, 7.85, 8.0);
    r.querySelector(".file").style.opacity = p(t, 7.85, 8.0);
    r.querySelector(".hq").style.opacity = p(t, 8.0, 8.15);
    r.querySelector(".wall").style.opacity = t > 8.25 ? 1 : 0;
    r.querySelector(".wall").textContent = WALLTXT.slice(0, Math.floor(Math.max(0, t - 8.25) * 520));
    const L = wins.limit;
    L.querySelector(".steps").style.opacity = p(t, 8.55, 8.7);
    L.querySelector(".err").style.opacity = p(t, 8.9, 9.0);
    L.querySelector(".lim").style.opacity = p(t, 9.2, 9.35);
    // ---- stage 3: multiply, shrink, tile; faster cuts ----
    const g = STAGE3.filter((a) => t >= a).length;
    stage.style.display = g ? "none" : "";
    grid.style.display = g ? "" : "none";
    [...grid.children].forEach((layer, i) => {
      layer.style.display = i === g - 1 ? "" : "none";
      if (i !== g - 1) return;
      const a = STAGE3[i], b = STAGE3[i + 1] ?? DUR;
      layer.style.transformOrigin = "50% 50%";
      layer.style.transform = `scale(${1.1 - .1 * p(t, a, b)}) rotate(${(i % 2 ? 1 : -1) * .6}deg)`;
      layer.style.filter = rnd(f) < .2 + i * .1 ? `hue-rotate(${(rnd(f + 2) - .5) * 40}deg) contrast(1.2)` : "none";
    });
    const heat = clamp(p(t, 9.6, DUR) * 1.2);
    stage.style.transformOrigin = "50% 50%";
    stage.style.transform = `scale(${1 + p(t, 0, 9.6) * .05})`;
    grid.style.transform = `translate(${(rnd(f) - .5) * 14 * heat}px, ${(rnd(f + 1) - .5) * 8 * heat}px)`;
    grid.style.filter = rnd(f + 5) < heat * .5 ? `drop-shadow(${8 * heat}px 0 0 rgba(255,40,80,.6)) drop-shadow(${-8 * heat}px 0 0 rgba(40,220,255,.6))` : "none";
    scan.style.opacity = g ? .4 + heat * .6 : .15;
    words.forEach((el, i) => {
      const life = t - el.at;
      if (el.near != null) {
        // stage 2: the reaction pops up by the app it's about, for as long as it's said
        const end = Math.min(el.dur + .25, 9.6 - el.at);
        el.style.opacity = life > 0 && life < end ? clamp(life * 8) * (1 - clamp((life - end + .2) * 5)) : 0;
        if (life <= 0 || life > end) return;
        const [cx, top, bot] = pos[el.near] || [W / 2, H / 2, H / 2];
        const above = el.k % 2 === 0, wd = el.offsetWidth || 400;
        el.style.left = clamp(cx - wd / 2, 30, W - wd - 30) + "px";
        el.style.top = (above ? Math.max(40, top - 90) : Math.min(H - 120, bot + 22)) + "px";
        el.style.transform = `scale(${.9 + .1 * POP(clamp(life * 4))})`;
        return;
      }
      el.style.opacity = life > 0 && life < 1.4 ? clamp(life * 6) * (1 - clamp((life - 1.0) * 3)) : 0;
      el.style.left = Math.max(30, Math.min(W - 620, W / 2 + el.pan * (W / 2 - 340) - 240)) + "px";
      el.style.top = 80 + rnd(i * 31 + 7) * (H - 260) + "px";
      el.style.transform = `scale(${1 + life * .08})`;
    });
    // stage 1's one reaction is a caption; the rest are drawn by what they react to
    const kn = VO["o-kn"];
    cap(t, [[LINES[0][1], LINES[0][1] + kn.dur + .25, kn.text, kn.english]]);
  },
});
