// 「成功の続き」の案内どおりに指す役を、相手と対戦させる。勝てない局があれば終了コード1。
//   node tools/run-follow-sim.mjs <相手のレベル> [始まりの盤の番号。なければ順番に] [回数] [bogin か migi]
import { createRequire } from "node:module";
import { FOLLOW_MOVES } from "../js/config.mjs";
import { Engine } from "../js/engine.mjs";
import { guideFollow, startsOf } from "../js/follow.mjs";
import { chooseMove } from "../js/opponent.mjs";
import { gameEnd, positionFrom } from "../js/rules.mjs";
import { SEARCH } from "../js/tactic.mjs";

const [level, first = 0, games = 3] = process.argv.slice(2, 5).map(Number);
const STARTS = startsOf(process.argv[5]);
const engine = new Engine(createRequire(import.meta.url)("../engine/yaneuraou.k-p.js"));
const LETTER = { mate: "詰", defend: "守", take: "取", promote: "成", near: "玉", other: "他" };
for (let i = 0; i < games; i++) {
  const start = STARTS[(first + i) % STARTS.length].split(" "), moves = [...start];
  let said = "", end = null;
  while (!end && moves.length - start.length < FOLLOW_MOVES * 2) {
    const { goal, move } = guideFollow(moves, (await engine.search(moves, SEARCH)).lines);
    said += LETTER[goal];
    moves.push(move);
    end = gameEnd(moves);
    if (end) break;
    moves.push(chooseMove(positionFrom(moves), (await engine.search(moves, SEARCH)).lines, level));
    end = gameEnd(moves);
  }
  if (end?.result !== "win") process.exitCode = 1;
  console.log(`レベル${level} 盤${(first + i) % STARTS.length} ${end?.result ?? "区切り"} ${said.length}手 ${said}`);
}
engine.dispose();
process.exit();
