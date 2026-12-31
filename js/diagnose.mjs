// 1手ごとに「何を見ていなかったか」を盤から決め、直近の対局で多いものを弱点とする
import { CP_CAP, DROP_MIN, LEVEL_GAMES, LOSS_MIN, MATE_MAX } from "./config.mjs";
import { exchangeGain, passed, pieceValue, positionFrom, takeable } from "./rules.mjs";
import { flip, matesWithin, toCp } from "./score.mjs";
import { helped, undone } from "./log.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

const HOME = Square.newByUSI("5i");
const HOME_PLY = 40; // ここまで玉を動かさなければ居玉とみなす
const COST_MAX = 1000; // 1回の失敗で数える損の上限。詰みだけで順位が決まらないようにする

const LOSING = ["target", "land", "guard"]; // 駒をただで取られる失敗

// 1局の失敗 fails と、その力が要った場面 scenes。scenes の id は understand.mjs の TOPICS。もどした悪い手も数え、その失敗には game（その手で終わる対局）が付く
function find(game) {
  const { fails, scenes } = walk(game), help = helped(game);
  const all = undone(game).map((g) => ({ g, ...walk(g, g.moves.length - 1) }));
  return { fails: [...fails, ...all.flatMap(({ g, fails: list }) => list.map((f) => ({ ...f, game: g })))],
    scenes: [...scenes.map((s) => ({ ...s, helped: help.has(s.ply) })), ...all.flatMap((x) => x.scenes)].sort((a, b) => a.ply - b.ply) };
}

// from から後の、自分の手を調べる
function walk(game, from = 0) {
  const fails = [], scenes = [];
  const pos = positionFrom([]);
  for (let ply = 0; ply < game.moves.length; ply++) {
    const usi = game.moves[ply], move = pos.createMoveByUSI(usi);
    if (ply % 2 === 1 || ply < from) { pos.doMove(move); continue; }
    if (ply === HOME_PLY && from === 0) {
      const home = pos.board.at(HOME)?.type === "king" && pos.board.at(HOME).color === "black";
      scenes.push({ id: "castle", ply, ok: !home });
      if (home) fails.push({ id: "castle", ply, drop: DROP_MIN });
    }
    const before = game.evals[ply].score, after = game.evals[ply + 1].score, mine = flip(after);
    const drop = toCp(before) - toCp(mine), bad = drop >= DROP_MIN;
    let failed = null;
    const fail = (id) => { failed = id; fails.push({ id, ply, drop }); };
    const even = Math.abs(toCp(before)) < CP_CAP; // 勝負が決まったあとは、点の動きで良し悪しを見られない
    const risky = even && !pos.checked ? takeable(passed(pos)) : [];
    const free = even ? takeable(pos) : [];
    const canMate = matesWithin(before, MATE_MAX);
    const got = move.capturedPieceType ? pieceValue(move.capturedPieceType) : 0;
    pos.doMove(move);

    if (canMate && !("mate" in mine && mine.win)) fail("mate");
    else if (matesWithin(after, MATE_MAX) && !("mate" in before && !before.win)) fail("king");
    else if (even && bad) {
      const lost = takeable(pos), to = move.to.usi;
      if (lost.includes(to) && exchangeGain(pos, to) > got) fail(got ? "trade" : "land");
      else if (lost.some((s) => risky.includes(s))) fail("target");
      else if (free.length && got < 3) fail("take");
      else if (lost.length) fail("guard");
    }
    const met = even && move.pieceType !== "king" && pos.listAttackers(move.to).some((s) => pos.board.at(s).color === "white"); // 動かした先に相手が来られる
    const scene = (id, seen, bad) => { if (seen || bad) scenes.push({ id, ply, ok: !bad }); };
    scene("safe", risky.length > 0 || (met && !got && pieceValue(pos.board.at(move.to).type) >= LOSS_MIN), LOSING.includes(failed));
    scene("take", free.length > 0, failed === "take");
    scene("trade", met && got > 0, failed === "trade");
    scene("mate", canMate, failed === "mate");
  }
  return { fails, scenes };
}

const cache = new WeakMap(); // 終わった対局は変わらない
export function moments(game) {
  if (!cache.has(game)) cache.set(game, find(game));
  return cache.get(game);
}

// 直近の対局の失敗を種類ごとにまとめ、損の大きい順に並べる。castle が false なら居玉は数えない
export function diagnose(games, { castle = true } = {}) {
  const recent = games.filter((g) => g.drops).slice(-LEVEL_GAMES);
  const groups = {};
  for (const game of recent) {
    for (const f of moments(game).fails) if (castle || f.id !== "castle") (groups[f.id] ??= []).push({ game, ...f });
  }
  const cost = (fails) => fails.reduce((sum, f) => sum + Math.max(DROP_MIN, Math.min(COST_MAX, f.drop)), 0);
  return Object.entries(groups).map(([id, fails]) => ({ id, fails, games: recent.length }))
    .sort((a, b) => cost(b.fails) - cost(a.fails));
}
