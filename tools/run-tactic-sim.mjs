// 戦法の練習の案内どおりに指す役を、相手と対戦させる。決まらない局があれば終了コード1。
//   node tools/run-tactic-sim.mjs <bogin|migi> <open|gold|solid> [回数]
import { createRequire } from "node:module";
import { BOGIN } from "../js/bogin.mjs";
import { BOGIN_EVEN, BOGIN_MOVES } from "../js/config.mjs";
import { Engine } from "../js/engine.mjs";
import { MIGI } from "../js/migi.mjs";
import { gameEnd } from "../js/rules.mjs";
import { toCp } from "../js/score.mjs";
import { achieved, foeMove, guide, makePlan, SEARCH } from "../js/tactic.mjs";

const [id, foe, games = "3"] = process.argv.slice(2);
const tactic = { bogin: BOGIN, migi: MIGI }[id];
const engine = new Engine(createRequire(import.meta.url)("../engine/yaneuraou.k-p.js"));

async function run() {
  const moves = [], plan = makePlan(tactic, foe);
  for (;;) {
    const { lines } = await engine.search(moves, SEARCH);
    const won = achieved(tactic, moves, foe);
    if (won && (won !== tactic.shift || toCp(lines[0].score) >= BOGIN_EVEN)) return { won, moves };
    if (moves.length >= BOGIN_MOVES * 2) return { won: null, moves };
    moves.push((await guide(tactic, moves, lines, engine)).move);
    if (gameEnd(moves)) return { won: achieved(tactic, moves, foe), moves };
    moves.push(foeMove(tactic, moves, foe, plan, (await engine.search(moves, SEARCH)).lines));
    if (gameEnd(moves)) return { won: null, moves };
  }
}
for (let i = 0; i < Number(games); i++) {
  const { won, moves } = await run();
  if (!won) process.exitCode = 1;
  console.log(`${id} ${foe} ${won ?? "決まらない"} ${Math.ceil(moves.length / 2)}手 | ${moves.join(" ")}`);
}
engine.dispose();
process.exit();
