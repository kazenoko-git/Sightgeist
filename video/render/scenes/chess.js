/* 7. Chess, Winter still playing underneath. A child on Windows: "Can you play chess with me?
 * I'll be white." Sightgeist's answer is out/chess (its first sentence); every Black move is its
 * engine's (out/chess/moves.json). Its cursor does what chess_turn sends: "Waiting for the
 * opponent", "Stockfish: <move>", then the drag as _show_cursor sends it ("Grab" with a click,
 * .45 s, "Drop here"). The child's own mouse is a hand: curved, overshooting, settling.
 * Her "Hey, my queen!" is a caption only: no kid voice we tried sounded natural saying it. */
const SAY = 1.35;  // reply-1 up to "Sure, I'd love to!"
const C = SG.chess.turns[0], KV = SG.voices.chess, KV2 = SG.voices.chess2, MV = SG.chess_moves;
const SQ = 64, BX = 380, BY = 40;  // the board inside the browser body
const B = 1.0;   // the bridge: Sightgeist's ghost flies off Rohan's screen and opens Diya's
const T = { mic: .5 + B, ask: .75 + B };
T.talk = T.ask + KV.dur + .4; T.moves = T.talk + SAY + .35;
// [from, to, start]: White by hand (.75 s), Black by Sightgeist (label, then Grab .45 s Drop)
const HALF = [["e2", "e4"], ["e7", "e5"], ["f1", "c4"], ["g8", "f6"], ["d1", "h5"], ["f6", "h5"]];
const starts = []; { let s = T.moves; HALF.forEach((_, i) => { starts.push(s); s += i % 2 ? 1.55 : .85; }); }
const end = (i) => starts[i] + (i % 2 ? 1.42 : .75);
T.oops = end(5) + .35;
const DUR = T.oops + KV2.dur + .35;
const START = ["rnbqkbnr", "pppppppp", "", "", "", "", "PPPPPPPP", "RNBQKBNR"];
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const sqXY = (s) => [BX + "abcdefgh".indexOf(s[0]) * SQ + SQ / 2, BY + (8 - +s[1]) * SQ + SQ / 2];
let bridge, ghost, cam, sg, ov, mouse, cap, tagK, br, list, pieces, micAt, origin, gevents;

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR },
    { at: T.mic, file: "sfx/click.wav", gain: -15 }, { at: T.ask, file: KV.file, voice: true }, { at: T.talk, file: C.clips[0].file, dur: SAY, fadeout: .06, voice: true, sg: true },
    ...HALF.map((_, i) => ({ at: end(i) - .02, file: "sfx/clack.wav", gain: i === 5 ? -8 : -12 })),
    { at: .02, file: "sfx/swoosh_low.wav", gain: -19 },   // its peak (.42 s) on the ghost's fastest frame
  ],
  build(root) {
    bridge = h("img", { src: "/video/build/bridge/answers-end.jpg", style: { position: "absolute", inset: 0, width: W + "px", height: H + "px" } });
    root.append(bridge);
    cam = h("div", { style: { position: "absolute", inset: 0 } });
    root.append(cam);
    ghost = ghostSprite(root, 110);
    cam.append(wallpaper("grass"));
    br = chrome11({ x: 60, y: 14, w: W - 120, hh: H - 48 - 28, maximized: false, dark: false, tabs: [{ title: "Chess · Play with a friend", color: "#779556", letter: "♞" }],
      url: "chess.example.com/play/friend" });
    const page = h("div", { style: { position: "absolute", inset: 0, background: "#302e2b", color: "#eee", font: `15px ${WFONT}` } });
    const board = h("div", { style: { position: "absolute", left: BX + "px", top: BY + "px", width: SQ * 8 + "px", height: SQ * 8 + "px",
      display: "grid", gridTemplateColumns: `repeat(8, ${SQ}px)`, boxShadow: "0 6px 20px rgba(0,0,0,.4)", borderRadius: "4px", overflow: "hidden" } });
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      const dark = (r + c) % 2, col = dark ? "#ebecd0" : "#779556";
      board.append(h("div", { class: "sq", "data-sq": "abcdefgh"[c] + (8 - r), style: { width: SQ + "px", height: SQ + "px", background: dark ? "#779556" : "#ebecd0", position: "relative" } },
        c === 0 ? h("span", { text: 8 - r, style: { position: "absolute", left: "3px", top: "2px", fontSize: "11px", fontWeight: 700, color: col } }) : null,
        r === 7 ? h("span", { text: "abcdefgh"[c], style: { position: "absolute", right: "4px", bottom: "1px", fontSize: "11px", fontWeight: 700, color: col } }) : null));
    }
    page.append(board);
    list = h("div", { style: { position: "absolute", left: BX + SQ * 8 + 44 + "px", top: BY + "px", width: "280px" } });
    page.append(list);
    br.body.append(page);
    cam.append(br, taskbar11({ dark: false, apps: ["taskview", "files", "browser", "sightgeist"], running: ["browser", "sightgeist"], active: "browser", time: "4:52 PM" }));
    // the pieces: one glyph per box, centred on its own ink (measured), so every piece sits true
    pieces = [];
    START.forEach((row, r) => [...row].forEach((ch, c) => {
      const white = ch === ch.toUpperCase();
      const el = h("div", { style: { position: "absolute", width: SQ + "px", height: SQ + "px", zIndex: 3, filter: "drop-shadow(0 2px 2px rgba(0,0,0,.35))" } });
      el.innerHTML = `<svg width="${SQ}" height="${SQ}" viewBox="0 0 ${SQ} ${SQ}" style="overflow:visible"><text x="0" y="0" font-size="52" font-family="'Segoe UI Symbol','Apple Symbols','DejaVu Sans',serif"
        fill="${white ? "#fff" : "#1d1d1d"}" stroke="${white ? "#1d1d1d" : "#0a0a0a"}" stroke-width="${white ? 1.6 : .8}" paint-order="stroke">${GLYPH[ch.toLowerCase()]}</text></svg>`;
      el.sq = "abcdefgh"[c] + (8 - r);
      page.append(el);
      const tx = el.querySelector("text"), b = tx.getBBox();
      tx.setAttribute("x", (SQ / 2 - (b.x + b.width / 2)).toFixed(2));
      tx.setAttribute("y", (SQ / 2 - (b.y + b.height / 2) + (ch.toLowerCase() === "p" ? 2 : 1)).toFixed(2));
      pieces.push(el);
    }));
    sg = new Sightgeist(cam, { x: W / 2 - 220, y: H - 48 - 82 });
    ov = new Overlay(cam);
    mouse = new Mouse(cam, true);
    cap = captions(root, { bottom: 138 });
    tagK = tag(root, "Diya, 10", "Hyderabad", "English", { y: 110 });
    micAt = micOf(sg);
    const bb = br.body.getBoundingClientRect();
    origin = [bb.left, bb.top];
    // Sightgeist's cursor events, in order, as the core sends them
    const gp = (s) => { const [x, y] = sqXY(s); return [origin[0] + x, origin[1] + y]; };
    gevents = [[T.moves - .3, { label: "Waiting for the opponent", x: gp("e7")[0] + 40, y: gp("e7")[1] + 30 }]];
    HALF.forEach(([f, to], i) => {
      if (i % 2 === 0) { if (i) gevents.push([end(i - 1) + .2, { label: "Waiting for the opponent" }]); return; }
      const s = starts[i], [x1, y1] = gp(f), [x2, y2] = gp(to);
      gevents.push([s - .15, { label: `Stockfish: ${MV.turns[(i - 1) / 2].black}` }]);
      gevents.push([s + .25, { x: x1, y: y1, label: "Grab", click: true }]);
      gevents.push([s + .25 + .35 + .45, { x: x2, y: y2, label: "Drop here" }]);
    });
  },
  at(t) {
    ghostFly(cam, ghost, t, .05, .95);
    bridge.style.display = t < 1 ? "" : "none";
    tagK(t, B + .2, B + 3.8);
    const gp = (s) => { const [x, y] = sqXY(s); return [origin[0] + x, origin[1] + y]; };
    // the board at t; a half-move's piece travels with whoever is moving it
    const board = Object.fromEntries(pieces.map((el) => [el.sq, el]));
    pieces.forEach((el) => { el.style.display = ""; el.style.zIndex = 3; });
    let moving = null, done = 0;
    HALF.forEach(([f, to], i) => {
      if (t < starts[i]) return;
      if (t < end(i)) { moving = { el: board[f], f, to, i }; return; }
      if (board[to]) board[to].style.display = "none";
      board[to] = board[f]; delete board[f]; done = i + 1;
    });
    for (const [s, el] of Object.entries(board)) { const [x, y] = sqXY(s); el.style.left = x - SQ / 2 + "px"; el.style.top = y - SQ / 2 + "px"; }
    // Sightgeist's cursor (the real overlay glide)
    const g = ghostCursor(ov, t, gevents, { hideAt: T.oops + 1.4 });
    // the child's mouse: to the mic, then a hand's drag for each White move
    const keys = [[0, [W / 2 + 180, 470]], [.1, [W / 2 + 180, 470]], [T.mic, micAt], [T.ask + 1.2, micAt]];
    HALF.forEach(([f, to], i) => {
      if (i % 2) return;
      keys.push([starts[i] - .05, gp(f)], [starts[i] + .1, gp(f)], [end(i) - .08, gp(to)], [end(i) + .15, gp(to)]);
      if (i < 4) keys.push([end(i) + .9, [gp(to)[0] + 150, gp(to)[1] + 90]]);
    });
    keys.push([DUR, [gp("h5")[0] + 160, gp("h5")[1] + 70]]);
    const mp = hand(t, keys, 21);
    const down = clicking(t, [T.mic]) || (moving && moving.i % 2 === 0);
    mouse.at(mp[0], mp[1], down);
    if (moving) {
      const [x0, y0] = sqXY(moving.f), [x1, y1] = sqXY(moving.to);
      let x, y;
      if (moving.i % 2 === 0) { x = mp[0] - origin[0]; y = mp[1] - origin[1]; }                  // in the child's hand
      else if (t < starts[moving.i] + .25 + .35 + .45) { x = x0; y = y0; }                            // grabbed, waiting
      else { x = g[0] - origin[0]; y = g[1] - origin[1]; }                                          // dragged with the ghost
      moving.el.style.left = x - SQ / 2 + "px"; moving.el.style.top = y - SQ / 2 - 3 + "px"; moving.el.style.zIndex = 6;
    }
    // highlight the last move's squares, as chess sites do
    const last = done ? HALF[done - 1] : null;
    for (const s of br.body.querySelectorAll(".sq")) s.style.boxShadow = last && last.includes(s.dataset.sq) ? "inset 0 0 0 64px rgba(255,214,64,.42)" : "none";
    const sans = MV.moves.slice(0, done);
    let ml = "";
    for (let i = 0; i < sans.length; i += 2) ml += `<div style="display:flex;gap:16px;padding:5px 12px;border-radius:4px;${i / 2 % 2 ? "" : "background:#3a3835"}"><span style="color:#8b8987;width:22px">${i / 2 + 1}.</span><b style="width:64px">${sans[i]}</b><b>${sans[i + 1] || ""}</b></div>`;
    const html = `<div style="font:700 22px ${WFONT};margin:0 0 8px">New game</div><div style="margin:4px 0;opacity:.8">You: White · Opponent: Black</div><div style="margin:12px 0 14px;font-weight:700">${done % 2 ? "Black" : "White"} to move</div>${ml}`;
    if (list.innerHTML !== html) list.innerHTML = html;
    pillAsk(sg, t, { mic: T.mic, ask: T.ask, askDur: KV.dur, note: T.talk, talk: T.talk, talkEnd: T.talk + SAY, request: C.request, task: "Play chess game" });
    if (t > T.moves) sg.only({ thinking: done < 6 });
    sg.look(...(t > T.moves ? g : [mouse.x, mouse.y]));
    const bc = [origin[0] + BX + SQ * 4, origin[1] + BY + SQ * 4];
    cam2(t, [[0, [1.08, W / 2, H - 230]], [T.talk, [1.0, W / 2, H / 2]], [T.moves + .4, [1.2, bc[0] + 80, bc[1]]], [T.oops, [1.32, bc[0] + 170, bc[1] - 40]], [DUR, [1.42, origin[0] + BX + SQ * 7.5, origin[1] + BY + SQ * 3]]], [[cam, 1]]);
    cap(t, [said(KV, T.ask, .3), [T.talk, T.talk + SAY + .3, "Sure, I'd love to!", "", "sg"], said(KV2, T.oops, .3)]);
  },
});
