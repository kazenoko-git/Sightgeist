/* 1. Overwhelm: an assistant shape that never finishes forming (a chat bubble, a spinner, a
 * cursor, "Thinking…"), glitching harder as frustrated voices pile up, in many languages.
 * Generic on purpose: no real product. Ends on a hard cut at the loudest point. */
const VO = SG.voices;
const DUR = 13.0;
// [line, at, pan, gain dB]
const PILE = [
  ["o-hi", .9, -.5, -4], ["o-en1", 2.0, .55, -3], ["o-ta", 3.0, -.7, -3], ["o-en2", 3.8, .4, -2],
  ["o-bn", 4.7, -.3, -2], ["o-mr", 5.4, .7, -1], ["o-en3", 6.0, -.6, -1], ["o-te", 6.7, .3, 0],
  ["o-kn", 7.2, -.4, 0], ["o-en4", 7.8, .65, 0], ["o-hi2", 8.3, -.7, 1], ["o-en5", 8.7, .5, 1],
  ["o-en6", 9.1, -.2, 1], ["o-en7", 9.4, .75, 2],
  // the wall: everything again, faster, louder
  ["o-en2", 9.8, -.8, 3], ["o-ta", 10.0, .8, 3], ["o-en1", 10.3, -.5, 3], ["o-kn", 10.5, .2, 3], ["o-en3", 10.7, .6, 4],
  ["o-hi", 10.9, -.3, 4], ["o-mr", 11.1, .9, 4], ["o-bn", 11.3, -.9, 4], ["o-en6", 11.5, .1, 5], ["o-te", 11.6, -.6, 5],
  ["o-en7", 11.8, .4, 5], ["o-hi2", 12.0, -.2, 5], ["o-en5", 12.2, .7, 5], ["o-en4", 12.35, -.7, 5], ["o-en2", 12.5, 0, 6],
];
const FRAGS = ["Something went wrong.", "I'm sorry, I can't help with that.", "Please rephrase your question.", "Upgrade to continue",
  "₹1,999 / month", "Thinking…", "Error 429: too many requests", "As an AI, I can't see your screen.", "Copy this code and paste it…",
  "Here are 12 steps you can follow:", "Network error. Retry?", "Could you clarify?", "Limit reached", "Still thinking…",
  "I can't click things for you.", "Type your question below"];
let core, bubble, spin, caret, think, frags, lines, scan;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/drone.wav", gain: -2, dur: DUR },
    { at: 5.2, file: "sfx/glitch1.wav", gain: -16, pan: -.4 }, { at: 8.1, file: "sfx/glitch2.wav", gain: -13, pan: .5 },
    { at: 10.2, file: "sfx/glitch3.wav", gain: -11 }, { at: 11.4, file: "sfx/glitch1.wav", gain: -9, pan: .3 },
    { at: 12.2, file: "sfx/glitch3.wav", gain: -7, pan: -.3 },
    ...PILE.map(([id, at, pan, gain]) => ({ at, file: VO[id].file, pan, gain: gain - 3 })),
  ],
  build(root) {
    root.style.background = "#000";
    scan = h("div", { style: { position: "absolute", inset: 0, zIndex: 5, pointerEvents: "none",
      background: "repeating-linear-gradient(0deg, rgba(255,255,255,.035) 0 1px, transparent 1px 3px)" } });
    frags = FRAGS.map((s) => {
      const el = h("div", { text: s, style: { position: "absolute", font: "500 20px -apple-system, sans-serif", color: "#8a8a99",
        padding: "10px 16px", borderRadius: "14px", border: "1px solid rgba(255,255,255,.12)", background: "rgba(255,255,255,.04)", whiteSpace: "nowrap" } });
      root.append(el); return el;
    });
    // each voice, as words on screen (English for the other languages), where its voice sits
    lines = PILE.slice(0, 14).map(([id, , pan]) => {
      const v = VO[id];
      const el = h("div", { text: v.english || v.text, style: { position: "absolute", font: "700 30px -apple-system, sans-serif", color: "#fff",
        whiteSpace: "nowrap", textShadow: "0 0 18px rgba(255,255,255,.25)" } });
      el.pan = pan;
      root.append(el); return el;
    });
    core = h("div", { style: { position: "absolute", left: W / 2 - 160 + "px", top: H / 2 - 110 + "px", width: "320px", height: "220px" } });
    core.innerHTML = `
      <svg class="bub" viewBox="0 0 320 220" width="320" height="220" style="position:absolute;inset:0;overflow:visible">
        <path d="M40 30h240a26 26 0 0 1 26 26v80a26 26 0 0 1-26 26H120l-46 38v-38H40a26 26 0 0 1-26-26V56a26 26 0 0 1 26-26z" fill="none" stroke="#e8e8f0" stroke-width="5" stroke-linejoin="round"/></svg>
      <svg class="spin" viewBox="0 0 100 100" width="90" height="90" style="position:absolute;left:115px;top:50px"><circle cx="50" cy="50" r="38" fill="none" stroke="#e8e8f0" stroke-width="8" stroke-dasharray="70 170" stroke-linecap="round"/></svg>
      <div class="caret" style="position:absolute;left:156px;top:70px;width:6px;height:56px;background:#e8e8f0"></div>
      <div class="think" style="position:absolute;left:0;right:0;top:240px;text-align:center;font:500 26px -apple-system, sans-serif;color:#9a9aa8">Thinking…</div>`;
    root.append(core, scan);
    bubble = core.querySelector(".bub"); spin = core.querySelector(".spin"); caret = core.querySelector(".caret"); think = core.querySelector(".think");
  },
  at(t) {
    const f = Math.floor(t * 30), heat = clamp(Math.pow(t / DUR, 1.5) * 1.15);
    // the shape half-forms: draws in, breaks, tries something else
    const cyc = (t * (0.6 + heat * 2.2)) % 4, which = Math.floor(cyc), part = cyc - which;
    const flick = rnd(f) < heat * .45;
    core.style.opacity = (fade(t, .2, DUR, 1.2, 0) * (flick ? .25 + .5 * rnd(f + 9) : 1)).toFixed(3);
    const dash = 1100 * (1 - Math.min(1, part * 1.6));
    bubble.style.opacity = which === 0 || which === 3 ? 1 : .15;
    bubble.querySelector("path").style.strokeDasharray = "1100";
    bubble.querySelector("path").style.strokeDashoffset = which === 0 ? dash : which === 3 ? 1100 - dash : 0;
    spin.style.opacity = which === 1 ? 1 : 0;
    spin.style.transform = `rotate(${t * 520}deg)`;
    caret.style.opacity = which === 2 && Math.floor(t * 3) % 2 === 0 ? 1 : 0;
    think.style.opacity = (which >= 1 ? .9 : .3) * (1 - heat * .4);
    think.textContent = "Thinking" + ".".repeat(1 + Math.floor(t * 2) % 3);
    // glitch: slice offsets and colour split
    const gx = flick ? (rnd(f + 3) - .5) * 60 * heat : 0;
    core.style.transform = `translate(${gx}px, ${(rnd(f + 5) - .5) * 10 * heat}px) scale(${1.45 + heat * .15 * Math.sin(t * 13)})`;
    core.style.filter = heat > .15 ? `drop-shadow(${(4 + 10 * heat) * (rnd(f) - .3)}px 0 0 rgba(255,40,80,.8)) drop-shadow(${-(4 + 10 * heat) * (rnd(f + 1) - .3)}px 0 0 rgba(40,220,255,.8))` : "none";
    core.style.clipPath = flick && heat > .3 ? `inset(${rnd(f + 7) * 40}% 0 ${rnd(f + 8) * 40}% 0)` : "none";
    // UI fragments flicker in around it, more and more
    frags.forEach((el, i) => {
      const start = 2.5 + i * .55 * (1 - heat * .3);
      const vis = t > start && rnd(f * 3 + i) < .35 + heat * .6;
      el.style.opacity = vis ? (.25 + .55 * rnd(i * 7 + f)) : 0;
      const sx = rnd(i * 13 + 1), sy = rnd(i * 17 + 2);
      const jump = Math.floor(t * (1 + heat * 3) + i) ;
      el.style.left = (60 + (sx * .7 + rnd(jump * 5 + i) * .3) * (W - 460)) + "px";
      el.style.top = (40 + (sy * .7 + rnd(jump * 11 + i) * .3) * (H - 120)) + "px";
      el.style.transform = `skewX(${flick ? (rnd(f + i) - .5) * 20 : 0}deg)`;
    });
    // the voices' words, near where they're heard
    lines.forEach((el, i) => {
      const [, at] = PILE[i];
      const life = t - at;
      const v = life > 0 && life < 2.2 + heat * 2;
      el.style.opacity = v ? clamp(life * 5) * (1 - clamp((life - 1.6 - heat * 2) * 2)) * (flick && rnd(f + i) < .5 ? .4 : 1) : 0;
      const x = Math.min(W - 640, Math.max(30, W / 2 + el.pan * (W / 2 - 280) - 200 + (rnd(i * 3) - .5) * 140));
      const y = 90 + rnd(i * 29) * (H - 200);
      el.style.left = x + "px"; el.style.top = y + "px";
      el.style.fontSize = (24 + heat * 18 + rnd(i) * 8) + "px";
      el.style.transform = `translate(${flick ? (rnd(f + i * 2) - .5) * 30 : 0}px, 0) scale(${1 + life * .03})`;
    });
    scan.style.opacity = .4 + heat * .6;
    scan.style.transform = `translateY(${(f % 3)}px)`;
  },
});
