// 「続けるか変えるか」の問題の形を調べる。
//   node tools/find-switch-shapes.mjs              今ある形（js/switch.mjs）が条件に合うか。外れがあれば終了コード1
//   node tools/find-switch-shapes.mjs find [秒] [one]  相手の手をでたらめに選び、条件に合う形を出す。one なら、片方だけ行ける形だけ
import { createRequire } from "node:module";
import { silverPaths } from "../js/bogin.mjs";
import { Engine } from "../js/engine.mjs";
import { legalMoves, positionFrom } from "../js/rules.mjs";
import { toCp } from "../js/score.mjs";
import { SHAPES } from "../js/switch.mjs";
import { guards } from "../js/tactic.mjs";

const NODES = 150000;
const SLACK = 100; // 点数は探索ごとに100点ほどずれる。選ぶときは厳しく、選んだ形を調べ直すときはこの分だけゆるくする
const OWN = "2g2f 2f2e 6i7h 3i3h 3h2g 2g2f".split(" ");
const POOL = "3c3d 3c3d 2b3c 2b3c 3a2b 3a4b 4b3c 4a3b 4a3b 1c1d 4c4d 8c8d 8d8e 7a6b 5c5d 6a5b 5a4b 9c9d 7c7d 4b4c".split(" ");
const [mode, seconds = "60", only] = process.argv.slice(2);
const engine = new Engine(createRequire(import.meta.url)("../engine/yaneuraou.k-p.js"));
const score = async (moves) => toCp((await engine.search(moves, { nodes: NODES })).lines[0].score);

// 銀を進めた手と3六歩が、最善よりどれだけ悪いか
async function measure(moves, slack = 0) {
  const paths = silverPaths(positionFrom(moves)), best = await score(moves);
  const loss = async (move) => best + await score([...moves, move]);
  const silver = Math.min(...await series((paths.length > 0 ? paths : ["1e", "3e"]).map((s) => () => loss(`2f${s}`)))), pawn = await loss("3g3f");
  return { kind: paths.length > 0 ? "keep" : "change", silver, pawn, ok: paths.length > 0 ? silver <= 150 + slack && pawn >= 300 - slack : silver >= 600 - slack && pawn <= 150 + slack };
}
async function series(jobs) { const out = []; for (const job of jobs) out.push(await job()); return out; }

function random() {
  const moves = [];
  for (const own of OWN) {
    if (!legalMoves(positionFrom(moves)).includes(own)) return null;
    moves.push(own);
    const legal = legalMoves(positionFrom(moves)), list = POOL.filter((m) => legal.includes(m) && !moves.includes(m));
    moves.push(list[Math.floor(Math.random() * list.length)]);
  }
  const pos = positionFrom(moves), legal = legalMoves(pos), paths = silverPaths(pos);
  const usable = ["2f1e", "2f3e", "3g3f"].every((m) => legal.includes(m)) && guards(pos, "2c").length > 0 && paths.every((s) => guards(pos, s).length === 0);
  return usable && (only !== "one" || paths.length === 1) ? moves : null;
}

if (mode === "find") {
  for (const until = Date.now() + Number(seconds) * 1000; Date.now() < until;) {
    const moves = random();
    if (!moves) continue;
    const { kind, silver, pawn, ok } = await measure(moves);
    if (ok) console.log(`${kind} 銀-${silver} 3六歩-${pawn} | ${moves.join(" ")}`);
  }
} else {
  for (const [kind, list] of Object.entries(SHAPES)) {
    for (const text of list) {
      const r = await measure(text.split(" "), SLACK);
      if (!r.ok || r.kind !== kind) process.exitCode = 1;
      console.log(`${r.ok && r.kind === kind ? "ok  " : "だめ"} ${kind} 銀-${r.silver} 3六歩-${r.pawn} | ${text}`);
    }
  }
}
engine.dispose();
process.exit();
