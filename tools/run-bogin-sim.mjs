// 棒銀練習の案内どおりに指す役を、相手と対戦させる。決まらない局があれば終了コード1。
//   node tools/run-bogin-sim.mjs <open|gold|solid> [回数]
import { createRequire } from "node:module";
import { achieved, foeMove, guide, makePlan, SEARCH } from "../js/bogin.mjs";
import { BOGIN_EVEN, BOGIN_MOVES } from "../js/config.mjs";
import { Engine } from "../js/engine.mjs";
import { gameEnd } from "../js/rules.mjs";
import { toCp } from "../js/score.mjs";

const [foe, games = "3"] = process.argv.slice(2);
const engine = new Engine(createRequire(import.meta.url)("../engine/yaneuraou.k-p.js"));

async function run() {
  const moves = [], plan = makePlan(foe);
  for (;;) {
    const { lines } = await engine.search(moves, SEARCH);
    const won = achieved(moves, foe);
    if (won && (won !== "file3" || toCp(lines[0].score) >= BOGIN_EVEN)) return { won, moves };
    if (moves.length >= BOGIN_MOVES * 2) return { won: null, moves };
    moves.push((await guide(moves, lines, engine)).move);
    if (gameEnd(moves)) return { won: achieved(moves, foe), moves };
    moves.push(foeMove(moves, foe, plan, (await engine.search(moves, SEARCH)).lines));
    if (gameEnd(moves)) return { won: null, moves };
  }
}
for (let i = 0; i < Number(games); i++) {
  const { won, moves } = await run();
  if (!won) process.exitCode = 1;
  console.log(`${foe} ${won ?? "決まらない"} ${Math.ceil(moves.length / 2)}手 | ${moves.join(" ")}`);
}
engine.dispose();
process.exit();
