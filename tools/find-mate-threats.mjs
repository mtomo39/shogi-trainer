// 詰めろの練習の盤をさがす。エンジン同士に、ときどきでたらめに指させ、先手（あなた）の番の盤を集める。
//   node tools/find-mate-threats.mjs [秒]
// 1行に、詰めろかどうか、相手が詰ませる手、受けられる手の数、玉のそばの相手の駒の数、盤を出す
import { createRequire } from "node:module";
import { Engine } from "../js/engine.mjs";
import { reach } from "../js/follow.mjs";
import { chooseMove } from "../js/opponent.mjs";
import { gameEnd, legalMoves, mateIn1, mateNext, positionFrom } from "../js/rules.mjs";

const until = Date.now() + Number(process.argv[2] ?? 60) * 1000;
const engine = new Engine(createRequire(import.meta.url)("../engine/yaneuraou.k-p.js"));
while (Date.now() < until) {
  const moves = [];
  let kept = -20;
  while (!gameEnd(moves) && moves.length < 160 && Date.now() < until) {
    const pos = positionFrom(moves), black = moves.length % 2 === 0;
    if (black && moves.length > 30 && !pos.checked && moves.length - kept >= 20 && reach(pos, "white").length >= 2) {
      const mate = mateNext(pos);
      const saves = mate ? legalMoves(pos).filter((m) => { const next = pos.clone(); next.doMove(next.createMoveByUSI(m)); return mateIn1(next) === null; }).length : 0;
      if (!mate || saves >= 2) { kept = moves.length; console.log([mate ? "詰めろ" : "まだ", mate ?? "-", saves, reach(pos, "white").length, pos.getSFEN(1)].join("\t")); }
    }
    const { lines } = await engine.search(moves, { nodes: 30000, multipv: 5 });
    moves.push(black ? chooseMove(pos, lines, 2) : Math.random() < 0.1 ? chooseMove(pos, lines, 2) : lines[0].pv[0]);
  }
}
process.exit();
