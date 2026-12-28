/**
 * Chess for the agent: the core sends the moves it read off the page, this rebuilds the position
 * with chess.js and asks Stockfish 19 Lite (WebAssembly, in a worker, public/engine) for the best
 * move. The language model never has to see or hold the position itself.
 */
import { Chess } from "chess.js";

export type EngineAsk = { id: string; moves?: string[]; fen?: string; ms?: number; skill?: number };
export type EngineAnswer = {
  id: string; ok: boolean; error?: string;
  used?: string[];          // the moves that were legal and applied, in order
  turn?: "white" | "black";
  over?: string;            // checkmate, stalemate, draw...
  best?: { san: string; from: string; to: string; promotion?: string };
  eval?: string;            // "+0.8" or "mate in 3", from the side to move
  fen?: string;
};

let worker: Worker | null = null;
let busy: Promise<unknown> = Promise.resolve();

function engine(): Worker {
  worker ??= new Worker("/engine/stockfish-19-lite-single.js");
  return worker;
}

/** Send UCI commands and resolve on the first line that `done` accepts. */
function uci(cmds: string[], done: (line: string) => boolean, timeout = 15000): Promise<string[]> {
  const w = engine();
  return new Promise((resolve, reject) => {
    const lines: string[] = [];
    const t = setTimeout(() => { w.removeEventListener("message", on); reject(new Error("engine timed out")); }, timeout);
    const on = (ev: MessageEvent) => {
      const line = String(ev.data);
      lines.push(line);
      if (done(line)) { clearTimeout(t); w.removeEventListener("message", on); resolve(lines); }
    };
    w.addEventListener("message", on);
    cmds.forEach((c) => w.postMessage(c));
  });
}

/** Move-list text from a page has noise ("1.", clocks, "0-1") and, on sites that draw pieces as icons
 *  (chess.com), moves without their piece letter: "♘c3" reads as "c3". A word shaped like a move must be
 *  used as one; a bare one may be a pawn or any piece, and the reading that keeps the WHOLE rest of the
 *  list legal wins (a wrong guess makes a later move impossible). */
const MOVE = /^([NBRQK])?([a-h]?[1-8]?)(x)?([a-h][1-8])(=?[NBRQ])?$|^O-O(-O)?$/;
function clean(raw: string) {
  return raw.replace(/[+#?!]+$/g, "").replace(/^\d+\.+/, "").replace(/0/g, "O").trim();
}
function replay(tokens: string[]) {
  const toks = tokens.map(clean).filter((t) => t && !/^(1-O|O-1|½-½|1\/2-1\/2|\*)$/.test(t) && MOVE.test(t));
  const game = new Chess();
  const used: string[] = [];
  let budget = 20000;  // tries in all: plenty for a real game, bounded for junk
  const go = (i: number): boolean => {
    if (i === toks.length) return true;
    if (--budget < 0) return false;
    const t = toks[i];
    const options = /^[NBRQK]|^O-O/.test(t) ? [t] : [t, ...["N", "B", "R", "Q", "K"].map((p) => p + t)];
    for (const o of options) {
      let m;
      try { m = game.move(o, { strict: false }); } catch { continue; }
      used.push(m.san);
      if (go(i + 1)) return true;
      used.pop();
      game.undo();
    }
    return false;
  };
  if (!go(0)) {  // couldn't explain every move: keep the longest legal start, and say so
    game.reset(); used.length = 0;
    for (const t of toks) {
      const options = /^[NBRQK]|^O-O/.test(t) ? [t] : [t, ...["N", "B", "R", "Q", "K"].map((p) => p + t)];
      const m = options.map((o) => { try { return game.move(o, { strict: false }); } catch { return null; } }).find(Boolean);
      if (!m) return { game, used, partial: true };
      used.push(m.san);
    }
  }
  return { game, used, partial: false };
}

let ready = false;

export async function ask(q: EngineAsk): Promise<EngineAnswer> {
  const run = async (): Promise<EngineAnswer> => {
    let game: Chess, used: string[] = [];
    if (q.fen) game = new Chess(q.fen);
    else ({ game, used } = replay(q.moves ?? []));
    const base = { id: q.id, ok: true, used, fen: game.fen(), turn: game.turn() === "w" ? "white" as const : "black" as const };
    if (game.isGameOver()) {
      const over = game.isCheckmate() ? `checkmate, ${game.turn() === "w" ? "black" : "white"} won`
        : game.isStalemate() ? "stalemate (draw)" : "draw";
      return { ...base, over };
    }
    if (!ready) { await uci(["uci"], (l) => l === "uciok"); ready = true; }
    const skill = Math.max(0, Math.min(20, q.skill ?? 20));
    await uci([`setoption name Skill Level value ${skill}`, "isready"], (l) => l === "readyok");
    const out = await uci([`position fen ${game.fen()}`, `go movetime ${q.ms ?? 800}`], (l) => l.startsWith("bestmove"));
    const uciMove = out[out.length - 1].split(" ")[1];
    const info = out.filter((l) => l.startsWith("info") && / score /.test(l)).pop() ?? "";
    const cp = info.match(/score cp (-?\d+)/), mate = info.match(/score mate (-?\d+)/);
    const m = game.move({ from: uciMove.slice(0, 2), to: uciMove.slice(2, 4), promotion: uciMove[4] });
    return {
      ...base,
      best: { san: m.san, from: m.from, to: m.to, promotion: m.promotion },
      eval: mate ? `mate in ${Math.abs(+mate[1])}${+mate[1] < 0 ? " for the opponent" : ""}` : cp ? `${(+cp[1] / 100 >= 0 ? "+" : "")}${(+cp[1] / 100).toFixed(1)}` : undefined,
    };
  };
  const p = busy.then(run, run).catch((e) => ({ id: q.id, ok: false, error: String(e?.message ?? e) }));
  busy = p;
  return p;
}
