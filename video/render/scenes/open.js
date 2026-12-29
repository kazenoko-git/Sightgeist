/* 1. Overwhelm. It breathes first: one voice, "How do I even use this?", a pause, then "This is
 * way too expensive!", and only then the pile-up. In the centre, a generic AI assistant that
 * never quite works: a glowing orb with a sparkle that keeps half-forming, loading rings, a
 * prompt box that never answers. No real product. Hard cut at the loudest point. */
const VO = SG.voices;
const DUR = 15.0;
// [line, at, pan, gain dB]
const PILE = [
  ["o-hi", 1.5, 0, -1], ["o-en1", 5.0, .25, -1],
  ["o-ta", 7.4, -.6, -2], ["o-en2", 8.3, .5, -2], ["o-bn", 9.0, -.3, -2], ["o-mr", 9.6, .7, -1],
  ["o-en3", 10.15, -.6, -1], ["o-te", 10.7, .3, 0], ["o-kn", 11.15, -.45, 0], ["o-en4", 11.6, .65, 0],
  ["o-hi2", 12.0, -.7, 1], ["o-en5", 12.35, .5, 1], ["o-en6", 12.65, -.2, 1], ["o-en7", 12.9, .75, 2],
  ["o-en2", 13.15, -.8, 3], ["o-ta", 13.3, .8, 3], ["o-en1", 13.45, -.5, 3], ["o-kn", 13.6, .2, 3], ["o-en3", 13.75, .6, 4],
  ["o-hi", 13.9, -.3, 4], ["o-mr", 14.0, .9, 4], ["o-bn", 14.1, -.9, 4], ["o-en6", 14.2, .1, 5], ["o-te", 14.3, -.6, 5],
  ["o-en7", 14.4, .4, 5], ["o-hi2", 14.5, -.2, 5], ["o-en5", 14.6, .7, 5], ["o-en4", 14.7, -.7, 5],
];
const FRAGS = ["Something went wrong.", "I'm sorry, I can't help with that.", "Please rephrase your question.", "Upgrade to continue",
  "₹1,999 / month", "Error 429: too many requests", "As an AI, I can't see your screen.", "Copy this code and paste it…",
  "Here are 12 steps you can follow:", "Network error. Retry?", "Could you clarify?", "Limit reached", "Still thinking…",
  "I can't click things for you.", "Regenerate response", "Your session has expired"];
let stage, orb, star, rings, box, boxText, think, frags, words, scan, cap;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/drone.wav", gain: -10, dur: DUR, fadein: 2 },
    { at: 7.3, file: "sfx/glitch1.wav", gain: -18, pan: -.4 }, { at: 9.8, file: "sfx/glitch2.wav", gain: -15, pan: .5 },
    { at: 11.8, file: "sfx/glitch3.wav", gain: -12 }, { at: 13.2, file: "sfx/glitch1.wav", gain: -10, pan: .3 },
    { at: 14.2, file: "sfx/glitch3.wav", gain: -8, pan: -.3 },
    ...PILE.map(([id, at, pan, gain]) => ({ at, file: VO[id].file, pan, gain: gain - 2, voice: true })),
  ],
  build(root) {
    root.style.background = "#000";
    stage = h("div", { style: { position: "absolute", inset: 0 } });
    root.append(stage);
    frags = FRAGS.map((s) => {
      const el = h("div", { text: s, style: { position: "absolute", font: "500 19px 'Inter', -apple-system, sans-serif", color: "#8a8a99",
        padding: "10px 16px", borderRadius: "14px", border: "1px solid rgba(255,255,255,.12)", background: "rgba(255,255,255,.04)", whiteSpace: "nowrap" } });
      stage.append(el); return el;
    });
    // each voice as words on screen: its own script, the English small underneath
    words = PILE.slice(2, 14).map(([id, , pan]) => {
      const v = VO[id];
      const el = h("div", { style: { position: "absolute", color: "#fff", whiteSpace: "nowrap", textShadow: "0 0 18px rgba(255,255,255,.25)" } });
      el.innerHTML = `<div style="font:700 30px 'Inter', -apple-system, 'Kohinoor Devanagari', 'Tamil Sangam MN', 'Kohinoor Bangla', 'Kohinoor Telugu', 'Kannada Sangam MN', sans-serif">${esc(v.text)}</div>` +
        (v.english ? `<div style="font:500 14px 'Inter', sans-serif;opacity:.6;margin-top:2px">${esc(v.english)}</div>` : "");
      el.pan = pan;
      stage.append(el); return el;
    });
    orb = h("div", { style: { position: "absolute", left: W / 2 - 110 + "px", top: H / 2 - 230 + "px", width: "220px", height: "220px" } });
    orb.innerHTML = `
      <div class="glow" style="position:absolute;inset:-70px;border-radius:50%;background:radial-gradient(circle, rgba(140,120,255,.45), rgba(80,160,255,.14) 45%, transparent 70%)"></div>
      <div class="ball" style="position:absolute;inset:30px;border-radius:50%;background:conic-gradient(from 0deg, #7b6cff, #4fb3ff, #a46cff, #ff7ad9, #7b6cff);filter:blur(10px);opacity:.85"></div>
      <div class="core" style="position:absolute;inset:44px;border-radius:50%;background:radial-gradient(circle at 40% 35%, #fff, #c9c4ff 30%, #6d5cff 75%)"></div>
      <svg class="star" viewBox="-50 -50 100 100" width="120" height="120" style="position:absolute;left:50px;top:50px;overflow:visible">
        <path d="M0-40C4-12 12-4 40 0 12 4 4 12 0 40-4 12-12 4-40 0-12-4-4-12 0-40z" fill="#fff"/></svg>
      <svg class="rings" viewBox="0 0 220 220" width="220" height="220" style="position:absolute;inset:0;overflow:visible">
        <circle cx="110" cy="110" r="104" fill="none" stroke="rgba(255,255,255,.75)" stroke-width="3" stroke-dasharray="90 560" stroke-linecap="round"/>
        <circle cx="110" cy="110" r="124" fill="none" stroke="rgba(160,180,255,.45)" stroke-width="2" stroke-dasharray="40 740" stroke-linecap="round"/></svg>`;
    star = orb.querySelector(".star"); rings = orb.querySelector(".rings");
    box = h("div", { style: { position: "absolute", left: W / 2 - 300 + "px", top: H / 2 + 40 + "px", width: "600px", height: "58px", borderRadius: "29px",
      background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.16)", display: "flex", alignItems: "center", gap: "12px", padding: "0 22px",
      font: "400 20px 'Inter', -apple-system, sans-serif", color: "#9a9aa8" } });
    box.innerHTML = `<span class="tx">Ask anything</span><span class="cr" style="width:2px;height:24px;background:#ddd"></span><span style="flex:1"></span>
      <span style="width:36px;height:36px;border-radius:50%;background:rgba(255,255,255,.12);display:grid;place-items:center"><svg width="16" height="16" viewBox="0 0 16 16"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="#bbb" stroke-width="1.8"/></svg></span>`;
    boxText = box.querySelector(".tx");
    think = h("div", { style: { position: "absolute", left: 0, right: 0, top: H / 2 + 116 + "px", textAlign: "center", font: "500 22px 'Inter', -apple-system, sans-serif", color: "#8d8d9c" } });
    stage.append(orb, box, think);
    scan = h("div", { style: { position: "absolute", inset: 0, zIndex: 5, pointerEvents: "none",
      background: "repeating-linear-gradient(0deg, rgba(255,255,255,.035) 0 1px, transparent 1px 3px)" } });
    root.append(scan);
    cap = captions(root, { bottom: 60 });
  },
  at(t) {
    const f = Math.floor(t * 30);
    const heat = clamp(Math.pow(p(t, 6.5, DUR), 1.4) * 1.1);   // calm until the pile starts
    const flick = rnd(f) < heat * .45;
    const born = eo(p(t, .2, 2.2));
    const cyc = (t * (.35 + heat * 1.8)) % 1;
    const form = Math.sin(Math.PI * Math.min(1, cyc * 1.25));
    orb.style.opacity = (born * (flick ? .3 + .5 * rnd(f + 9) : 1)).toFixed(3);
    orb.querySelector(".core").style.transform = `scale(${.55 + .45 * form * born})`;
    orb.querySelector(".ball").style.transform = `rotate(${t * 90}deg) scale(${.7 + .3 * form})`;
    orb.querySelector(".glow").style.opacity = .5 + .5 * form;
    star.style.transform = `scale(${.2 + .8 * form}) rotate(${t * 40}deg)`;
    star.style.transformOrigin = "60px 60px";
    star.style.opacity = form > .25 ? 1 : 0;
    rings.style.transformOrigin = "110px 110px";
    rings.style.transform = `rotate(${t * (260 + heat * 600)}deg)`;
    const q = "Can you just do this for me?";
    const tq = t < 2.6 ? "" : t < 4.6 ? typed(q, t, 2.6, 15) : q;
    boxText.textContent = tq || "Ask anything";
    boxText.style.color = tq ? "#e8e8ee" : "#6f6f7c";
    box.querySelector(".cr").style.opacity = Math.floor(t * 2.4) % 2 ? 1 : 0;
    box.style.opacity = eo(p(t, 1.0, 2.0)) * (flick ? .5 : 1);
    think.textContent = t > 4.8 ? "Thinking" + ".".repeat(1 + Math.floor(t * 2) % 3) : "";
    think.style.opacity = .5 + .5 * Math.sin(t * 5);
    const gx = flick ? (rnd(f + 3) - .5) * 60 * heat : 0;
    const sc = 1 + heat * .12 * Math.sin(t * 13) + p(t, 0, DUR) * .08;
    stage.style.transformOrigin = "50% 50%";
    stage.style.transform = `translate(${gx}px, ${(rnd(f + 5) - .5) * 10 * heat}px) scale(${sc})`;
    stage.style.filter = heat > .12 ? `drop-shadow(${(4 + 10 * heat) * (rnd(f) - .3)}px 0 0 rgba(255,40,80,.7)) drop-shadow(${-(4 + 10 * heat) * (rnd(f + 1) - .3)}px 0 0 rgba(40,220,255,.7))` : "none";
    stage.style.clipPath = flick && heat > .35 ? `inset(${rnd(f + 7) * 30}% 0 ${rnd(f + 8) * 30}% 0)` : "none";
    frags.forEach((el, i) => {
      const start = 6.8 + i * .42 * (1 - heat * .3);
      const vis = t > start && rnd(f * 3 + i) < .3 + heat * .6;
      el.style.opacity = vis ? (.25 + .55 * rnd(i * 7 + f)) : 0;
      const sx = rnd(i * 13 + 1), sy = rnd(i * 17 + 2), jump = Math.floor(t * (1 + heat * 3) + i);
      el.style.left = (60 + (sx * .7 + rnd(jump * 5 + i) * .3) * (W - 460)) + "px";
      el.style.top = (40 + (sy * .7 + rnd(jump * 11 + i) * .3) * (H - 140)) + "px";
      el.style.transform = `skewX(${flick ? (rnd(f + i) - .5) * 20 : 0}deg)`;
    });
    words.forEach((el, i) => {
      const at = PILE[i + 2][1], life = t - at;
      const v = life > 0 && life < 2.4 + heat;
      el.style.opacity = v ? clamp(life * 5) * (1 - clamp((life - 1.8 - heat) * 2)) * (flick && rnd(f + i) < .5 ? .4 : 1) : 0;
      const x = Math.min(W - 560, Math.max(30, W / 2 + el.pan * (W / 2 - 300) - 200 + (rnd(i * 3) - .5) * 140));
      el.style.left = x + "px"; el.style.top = 70 + rnd(i * 29) * (H - 230) + "px";
      el.style.transformOrigin = "0 50%";
      el.style.transform = `translate(${flick ? (rnd(f + i * 2) - .5) * 30 : 0}px, 0) scale(${1 + heat * .35 + life * .03})`;
    });
    scan.style.opacity = .3 + heat * .7;
    scan.style.transform = `translateY(${(f % 3)}px)`;
    cap(t, [said(VO["o-hi"], 1.5, .6), said(VO["o-en1"], 5.0, .6)]);
  },
});
