// 1手ごとに「何を見ていなかったか」を盤から決め、直近の対局で多いものを弱点とする
import { CP_CAP, DROP_MIN, LEVEL_GAMES, MATE_MAX } from "./config.mjs";
import { exchangeGain, passed, pieceValue, positionFrom, takeable } from "./rules.mjs";
import { flip, matesWithin, toCp } from "./score.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

const HOME = Square.newByUSI("5i");
const HOME_PLY = 40; // ここまで玉を動かさなければ居玉とみなす
const COST_MAX = 1000; // 1回の失敗で数える損の上限。詰みだけで順位が決まらないようにする

// 1局の失敗 fails と、それを試された場面の数 seen
function find(game) {
  const fails = [], seen = { target: 0, take: 0, mate: 0 };
  const pos = positionFrom([]);
  for (let ply = 0; ply < game.moves.length; ply++) {
    const usi = game.moves[ply], move = pos.createMoveByUSI(usi);
    if (ply % 2 === 1) { pos.doMove(move); continue; }
    if (ply === HOME_PLY && pos.board.at(HOME)?.type === "king") fails.push({ id: "castle", ply, drop: DROP_MIN });
    const before = game.evals[ply].score, after = game.evals[ply + 1].score, mine = flip(after);
    const drop = toCp(before) - toCp(mine), bad = drop >= DROP_MIN;
    const fail = (id) => fails.push({ id, ply, drop });
    const even = Math.abs(toCp(before)) < CP_CAP; // 勝負が決まったあとは、点の動きで良し悪しを見られない
    const risky = even && !pos.checked ? takeable(passed(pos)) : [];
    const free = even ? takeable(pos) : [];
    const canMate = matesWithin(before, MATE_MAX);
    if (risky.length) seen.target++;
    if (free.length) seen.take++;
    if (canMate) seen.mate++;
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
  }
  return { fails, seen };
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
    for (const f of moments(game).fails) if (castle || f.id !== "castle") (groups[f.id] ??= []).push({ ...f, game });
  }
  const cost = (fails) => fails.reduce((sum, f) => sum + Math.max(DROP_MIN, Math.min(COST_MAX, f.drop)), 0);
  return Object.entries(groups).map(([id, fails]) => ({ id, fails, games: recent.length,
    seen: recent.reduce((sum, g) => sum + (moments(g).seen[id] ?? 0), 0) }))
    .sort((a, b) => cost(b.fails) - cost(a.fails));
}
