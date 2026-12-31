import { ANALYSIS_MS, DROP_MIN, LOSS_MIN, LOSS_PLIES, MATE_MAX } from "./config.mjs";
import { findDrops, judgeMove } from "./blunder.mjs";
import { legalMoves, materialLoss, playable, positionFrom } from "./rules.mjs";
import { flip, matesWithin, toCp } from "./score.mjs";

const PV_KEEP = 8; // 判定に使うのは先頭の数手だけ

// 終わった対局の全局面を評価する。game.evals の続きから始めるので、途中で閉じても再開できる
export async function analyzeGame(game, engine, onStep) {
  const total = game.moves.length + 1;
  for (let i = game.evals.length; i < total; i++) {
    const moves = game.moves.slice(0, i);
    if (i === total - 1 && legalMoves(positionFrom(moves)).length === 0) {
      game.evals.push({ score: { mate: 0, win: false }, pv: [] });
    } else {
      const { score, pv } = (await engine.search(moves, { movetime: ANALYSIS_MS })).lines[0];
      game.evals.push({ score, pv: pv.slice(0, PV_KEEP) });
    }
    if (i < total - 1) onStep(i + 1, total);
  }
  game.drops = findDrops(game.moves, game.evals).map((d) => withLines(game, d, game.evals[d.ply].pv, game.evals[d.ply + 1].pv));
  game.evals = game.evals.map(({ score }) => ({ score, pv: [] })); // 読み筋はもう使わないので容量を空ける
  onStep(total, total);
}

// 振り返りで見せる手順を付ける。best は代わりの手から、line は指した手のあとの相手から始まる
function withLines(game, drop, best, line) {
  const before = game.moves.slice(0, drop.ply);
  return { ...drop, best: playable(before, best), line: playable([...before, drop.move], line) };
}

// 手順を残していない前の版の対局には、調べ直して付ける
export async function fillLines(game, drop, engine) {
  const before = game.moves.slice(0, drop.ply);
  const search = async (moves) => (legalMoves(positionFrom(moves)).length === 0 ? []
    : (await engine.search(moves, { movetime: ANALYSIS_MS })).lines[0].pv.slice(0, PV_KEEP));
  const best = await search(before);
  return withLines(game, drop, best, await search([...before, drop.move]));
}

// 対局中に、指したばかりの手（moves の最後）が評価落ちかを見る。reply は相手が手を選ぶための探索の1行目、
// before は指す前の局面の探索の1行目（なければ駒損と詰みだけを見る）。
// それだけでは読みが浅いので、あやしいときだけ指す前と後を調べ直す
export async function spotSlip(moves, reply, engine, before = null) {
  const fell = before !== null && toCp(before.score) - toCp(flip(reply.score)) >= DROP_MIN;
  if (!fell && !matesWithin(reply.score, MATE_MAX) && materialLoss(moves, reply.pv, LOSS_PLIES) < LOSS_MIN) return null;
  const found = await reviewMove(moves, engine);
  return found.bad ? found : null;
}

// 評価落ちのうち、理由を盤で見せられる悪手だけ
export async function spotBlunder(moves, reply, engine) {
  const found = await spotSlip(moves, reply, engine);
  return found?.kind ? found : null;
}

// 指した手（moves の最後）を、指す前と後を調べ直して見る。bad は悪手か
export async function reviewMove(moves, engine) {
  const ply = moves.length - 1;
  const search = async (at) => (await engine.search(at, { movetime: ANALYSIS_MS })).lines[0];
  const before = await search(moves.slice(0, ply)), after = await search(moves);
  const drop = judgeMove(moves, ply, before, after);
  return withLines({ moves }, { ply, move: moves[ply], kind: null, ...drop, bad: drop !== null, scores: [before.score, after.score] }, before.pv.slice(0, PV_KEEP), after.pv.slice(0, PV_KEEP));
}
