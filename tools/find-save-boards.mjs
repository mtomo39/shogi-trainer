// 駒の助け方の練習の盤をさがす。エンジン同士に、ときどきでたらめに指させ、先手の駒が取られそうな盤を集める。
//   node tools/find-save-boards.mjs [秒]
// js/save-boards.mjs に入れる形で、1行に1つ出す。良い手は2回調べて、同じになった盤だけ
import { createRequire } from "node:module";
import { LOSS_MIN, LOSS_PLIES, SAVE_LINES } from "../js/config.mjs";
import { Engine } from "../js/engine.mjs";
import { chooseMove } from "../js/opponent.mjs";
import { exchange, gameEnd, legalMoves, positionFrom } from "../js/rules.mjs";
import { gradeSave, target, way } from "../js/save.mjs";

const until = Date.now() + Number(process.argv[2] ?? 60) * 1000;
const engine = new Engine(createRequire(import.meta.url)("../engine/yaneuraou.k-p.js"));

async function save(moves, pos, square) {
  const grade = async () => gradeSave(moves, (await engine.search(moves, { nodes: 1500000, multipv: SAVE_LINES })).lines);
  const one = await grade();
  if (!one || one.ok.length > 3) return false;
  const two = await grade();
  if (!two || [...two.ok].sort().join() !== [...one.ok].sort().join()) return false;
  // 引っかかる手: 駒は助かって見えるのに、駒を損する手。良い手と別の助け方になるよう、逃げる手から先に試す
  const traps = legalMoves(pos).filter((m) => !one.ok.includes(m) && way(pos, m, square))
    .sort((a, b) => (b.slice(0, 2) === square) - (a.slice(0, 2) === square));
  for (const trap of traps.slice(0, 12)) {
    const [top] = (await engine.search([...moves, trap], { nodes: 300000 })).lines, line = top.pv.slice(0, 8);
    if ("mate" in top.score || exchange(moves, [trap, ...line], 1 + LOSS_PLIES).loss < LOSS_MIN) continue;
    console.log(JSON.stringify({ moves: moves.join(" "), ok: one.ok.join(" "), trap, line: line.join(" ") }));
    return true;
  }
  return false;
}

while (Date.now() < until) {
  const moves = [];
  let kept = -20;
  while (!gameEnd(moves) && moves.length < 100 && Date.now() < until) {
    const pos = positionFrom(moves), black = moves.length % 2 === 0;
    const square = black && moves.length > 16 && moves.length - kept >= 8 ? target(pos) : null;
    if (square && await save(moves, pos, square)) kept = moves.length;
    const { lines } = await engine.search(moves, { nodes: 8000, multipv: 6 });
    moves.push(chooseMove(pos, lines, black ? 3 : Math.random() < 0.1 ? 2 : 4));
  }
}
process.exit();
