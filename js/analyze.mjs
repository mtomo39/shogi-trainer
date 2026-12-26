import { ANALYSIS_MS } from "./config.mjs";
import { findDrops } from "./blunder.mjs";
import { legalMoves, playable, positionFrom } from "./rules.mjs";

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
