import { DRILLS_PER_GAME, DROP_MIN, LOSS_MIN, LOSS_PLIES, MATE_MAX, REVIEW_MAX } from "./config.mjs";
import { materialLoss } from "./rules.mjs";
import { flip, matesWithin, toCp } from "./score.mjs";

const mateSide = (score) => ("mate" in score ? (score.win ? "win" : "lose") : null);

// moves[ply]（先手の手）の前後の評価から評価落ちを見つける。評価落ちでなければ null
export function judgeMove(moves, ply, before, after) {
  const move = moves[ply];
  const mine = flip(after.score); // after は相手の手番の評価
  const drop = toCp(before.score) - toCp(mine);
  const result = (kind) => ({ ply, move, drop, kind });

  if (matesWithin(after.score, MATE_MAX) && mateSide(before.score) !== "lose") return result("mated");
  if (matesWithin(before.score, MATE_MAX) && mateSide(mine) !== "win") return result("missedMate");
  if (drop < DROP_MIN) return null;

  const start = moves.slice(0, ply);
  const loss = (line) => materialLoss(start, line, 1 + LOSS_PLIES);
  const lost = loss([move, ...after.pv]) >= LOSS_MIN && loss(before.pv) < LOSS_MIN;
  return result(lost ? "material" : null);
}

// evals[i] は i 手指した局面の評価
export function findDrops(moves, evals) {
  const drops = [];
  for (let ply = 0; ply < moves.length; ply += 2) {
    const drop = judgeMove(moves, ply, evals[ply], evals[ply + 1]);
    if (drop) drops.push(drop);
  }
  return drops;
}

// focus は今のレベルの課題の種類。それを先に選ぶ
export function pickForDrill(drops, focus = null) {
  const weight = (d) => (d.kind === focus ? 2 : d.kind === "material" ? 0 : 1);
  return drops.filter((d) => d.kind)
    .sort((a, b) => weight(b) - weight(a) || b.drop - a.drop)
    .slice(0, DRILLS_PER_GAME);
}

// 振り返りで説明する手。理由を言えるものを先に選び、指した順に並べる
export const pickForReview = (drops) => [...drops]
  .sort((a, b) => Boolean(b.kind) - Boolean(a.kind) || b.drop - a.drop)
  .slice(0, REVIEW_MAX)
  .sort((a, b) => a.ply - b.ply);
