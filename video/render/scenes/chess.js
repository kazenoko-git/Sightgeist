/* 7. Chess, a child on Windows (light): "Can you play chess with me? I'll be white."
 * Sightgeist's answer is out/chess; every Black move is its engine's (out/chess/moves.json,
 * from app/src/engine.ts via chess_moves.py), played with the ghost cursor as chess_turn does. */
const SAY = 1.35;  // reply-1 up to "Sure, I'd love to!"
const C = SG.chess.turns[0], KV = SG.voices.chess, KV2 = SG.voices.chess2, MV = SG.chess_moves;
const SQ = 62, BX = 390, BY = 46;  // the board inside the browser body
const T = { mic: .6, ask: .9 };
T.talk = T.ask + KV.dur + 1.3; T.moves = T.talk + SAY + .3;
const STEP = .85, HALF = 6;
T.oops = T.moves + HALF * STEP + .15;
const DUR = T.oops + KV2.dur + .7;
let cam, sg, ov, mouse, sub, card, br, boardEl, list, pieces, micAt, origin;

// replay the moves on a plain board (the moves are legal: the engine checked them)
const START = ["rnbqkbnr", "pppppppp", "", "", "", "", "PPPPPPPP", "RNBQKBNR"];
const GLYPH = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const HALFMOVES = [["e2", "e4"], ["e7", "e5"], ["f1", "c4"], ["g8", "f6"], ["d1", "h5"], ["f6", "h5"]];
const sqXY = (s) => [BX + ("abcdefgh".indexOf(s[0])) * SQ + SQ / 2, BY + (8 - +s[1]) * SQ + SQ / 2];

scene({
  dur: DUR,
  cues: [
    { at: 0, file: "sfx/room.wav", gain: -30, dur: DUR },
    { at: T.mic, file: "sfx/click.wav", gain: -9 }, { at: T.ask, file: KV.file }, { at: T.talk, file: C.clips[0].file, dur: SAY },
    ...HALFMOVES.map((_, i) => ({ at: T.moves + i * STEP + .7, file: "sfx/clack.wav", gain: i === 5 ? -4 : -8 })),
    { at: T.oops, file: KV2.file, gain: 1 },
  ],
  build(root) {
    cam = h("div", { style: { position: "absolute", inset: 0, filter: "saturate(1.1) brightness(1.02)" } });
    root.append(cam);
    cam.append(wallpaper("grass"));
    br = chromeWindow({ x: 70, y: 18, w: W - 140, hh: H - 48 - 36, mac: false, tabs: [{ title: "Chess · Play with a friend", color: "#779556", letter: "♞" }],
      url: "chess.example.com/play/friend", profile: "A", profileColor: "#43a047" });
    const page = h("div", { style: { position: "absolute", inset: 0, background: "#302e2b", color: "#eee", font: "15px system-ui, sans-serif" } });
    boardEl = h("div", { style: { position: "absolute", left: BX + "px", top: BY + "px", width: SQ * 8 + "px", height: SQ * 8 + "px",
      display: "grid", gridTemplateColumns: `repeat(8, ${SQ}px)`, boxShadow: "0 6px 20px rgba(0,0,0,.4)" } });
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++)
      boardEl.append(h("div", { style: { width: SQ + "px", height: SQ + "px", background: (r + c) % 2 ? "#779556" : "#ebecd0", position: "relative" } },
        c === 0 ? h("span", { text: 8 - r, style: { position: "absolute", left: "3px", top: "2px", fontSize: "11px", fontWeight: 700, color: (r + c) % 2 ? "#ebecd0" : "#779556" } }) : null,
        r === 7 ? h("span", { text: "abcdefgh"[c], style: { position: "absolute", right: "4px", bottom: "1px", fontSize: "11px", fontWeight: 700, color: (r + c) % 2 ? "#ebecd0" : "#779556" } }) : null));
    page.append(boardEl);
    list = h("div", { style: { position: "absolute", left: BX + SQ * 8 + 40 + "px", top: BY + "px", width: "260px" } });
    page.append(list);
    br.body.append(page);
    // the pieces, positioned freely so they can be dragged
    pieces = [];
    START.forEach((row, r) => [...row].forEach((ch, c) => {
      const white = ch === ch.toUpperCase();
      const el = h("div", { text: GLYPH[ch.toLowerCase()], style: { position: "absolute", width: SQ + "px", height: SQ + "px", display: "grid", placeItems: "center",
        fontSize: "48px", lineHeight: 1, color: white ? "#fff" : "#1b1b1b", zIndex: 3,
        textShadow: white ? "0 0 1px #000, 0 0 1px #000, 0 1px 1px #000, 0 2px 4px rgba(0,0,0,.4)" : "0 0 1px #fff, 0 2px 3px rgba(0,0,0,.35)" } });
      el.sq = "abcdefgh"[c] + (8 - r);
      page.append(el);
      pieces.push(el);
    }));
    cam.append(br, winTaskbar({ apps: ["files", "browser", "sightgeist"], activeApp: "browser", time: "16:05", date: "29-12-2026" }));
    sg = new Sightgeist(cam, { x: W / 2 - 220, y: H - 48 - 74 });
    ov = new Overlay(cam);
    mouse = new Mouse(cam, true);
    sub = subtitles(root);
    card = nameCard(root, "Arav, 10", "Hyderabad", "English", { x: 40, y: 380, dark: false });
    const m = sg.root.querySelector("#mic").getBoundingClientRect();
    micAt = [m.left + m.width / 2, m.top + m.height / 2];
    const b = br.body.getBoundingClientRect();
    origin = [b.left, b.top];
  },
  at(t) {
    card(t, .3, 3.6);
    const gp = (s) => { const [x, y] = sqXY(s); return [origin[0] + x, origin[1] + y]; };
    // board state at t: half-move i is being dragged during [s, s+.7]
    const at = (i) => T.moves + i * STEP;
    const done = HALFMOVES.filter((_, i) => t >= at(i) + .7).length;
    const pos = {};
    pieces.forEach((el) => { pos[el.sq] = el; el.cur = el.sq; el.style.display = ""; });
    const board = Object.fromEntries(pieces.map((el) => [el.sq, el]));
    let dragging = null;
    HALFMOVES.forEach(([f, to], i) => {
      if (t < at(i)) return;
      const el = board[f];
      if (t < at(i) + .7) { dragging = { el, f, to, x: p(t, at(i) + .1, at(i) + .65) }; return; }
      if (board[to]) board[to].style.display = "none";
      board[to] = el; delete board[f];
    });
    for (const [s, el] of Object.entries(board)) { const [x, y] = sqXY(s); el.style.left = x - SQ / 2 + "px"; el.style.top = y - SQ / 2 + "px"; el.style.zIndex = 3; }
    let ghost = null, kid = null;
    if (dragging) {
      const [x0, y0] = sqXY(dragging.f), [x1, y1] = sqXY(dragging.to), e = ease(dragging.x);
      dragging.el.style.left = lerp(x0, x1, e) - SQ / 2 + "px"; dragging.el.style.top = lerp(y0, y1, e) - SQ / 2 - 6 * Math.sin(Math.PI * e) + "px";
      dragging.el.style.zIndex = 5;
      const pt = [origin[0] + lerp(x0, x1, e), origin[1] + lerp(y0, y1, e)];
      const i = HALFMOVES.indexOf(HALFMOVES.find(([a, b]) => a === dragging.f && b === dragging.to));
      if (i % 2) ghost = { pt, label: `Stockfish: ${MV.turns[(i - 1) / 2].black}`, i }; else kid = pt;
    }
    // the move list on the page (what chess_turn reads)
    const sans = MV.moves.slice(0, done);
    let ml = "";
    for (let i = 0; i < sans.length; i += 2) ml += `<div style="display:flex;gap:16px;padding:4px 10px;${i / 2 % 2 ? "" : "background:#3a3835"}"><span style="color:#8b8987;width:22px">${i / 2 + 1}.</span><b style="width:60px">${sans[i]}</b><b>${sans[i + 1] || ""}</b></div>`;
    const html = `<h2 style="margin:0 0 6px">New game</h2><p style="margin:4px 0">You: White</p><p style="margin:4px 0">Opponent: Black</p><p style="margin:10px 0 14px"><b>${done % 2 ? "Black" : "White"} to move</b></p>${ml}`;
    if (list.innerHTML !== html) list.innerHTML = html;
    // the child's mouse; Sightgeist's ghost cursor for Black
    let mp;
    if (t < T.moves) mp = track(t, [[0, [800, 500]], [.2, [800, 500]], [T.mic - .05, micAt], [T.ask + 2, micAt], [T.moves - .3, gp("e2")]]);
    else if (kid) mp = kid;
    else {
      const next = HALFMOVES.findIndex((_, i) => i % 2 === 0 && t < at(i));
      const prev = HALFMOVES[Math.max(0, Math.min(done, 6) - 1)][1];
      mp = next >= 0 ? track(t, [[at(next - 1) + .7, gp(prev)], [at(next) - .05, gp(HALFMOVES[next][0])]]) : track(t, [[at(4) + .7, gp("h5")], [DUR, [origin[0] + 760, origin[1] + 300]]]);
    }
    mouse.at(mp[0], mp[1], !!kid || on(t, T.mic - .05, T.mic + .12));
    const gpos = ghost ? ghost.pt : (() => {
      const next = HALFMOVES.findIndex((_, i) => i % 2 === 1 && t < at(i));
      return next >= 0 ? gp(HALFMOVES[next][0]).map((v, k) => v + (k ? 26 : 30)) : gp("h5").map((v, k) => v + (k ? 26 : 30));
    })();
    ov.cursor({ x: gpos[0], y: gpos[1], label: ghost ? ghost.label : done % 2 === 1 && done < 6 ? `Stockfish: ${MV.turns[(done - 1) / 2].black}` : done >= 6 ? `Stockfish: ${MV.turns[2].black}` : "Waiting for the opponent",
      visible: t > T.moves - .4, moving: !!ghost, press: !!ghost && ghost.pt && false });
    pillAsk(sg, t, { mic: T.mic, ask: T.ask, askDur: KV.dur, note: T.talk, talk: T.talk, talkEnd: T.talk + SAY, request: C.request, task: "Play chess game" });
    if (t > T.moves) sg.only({ thinking: done < 6 });
    sg.look(...(ghost ? ghost.pt : [mouse.x, mouse.y]));
    camera(cam, t, [[0, [1, W / 2, H / 2]], [T.moves - .5, [1, W / 2, H / 2]], [T.moves + .5, [1.28, origin[0] + BX + 330, origin[1] + BY + 250]], [DUR, [1.32, origin[0] + BX + 330, origin[1] + BY + 250]]]);
    sub(t, [[T.talk, T.talk + SAY + .3, "Sure, I'd love to!"]]);
  },
});
