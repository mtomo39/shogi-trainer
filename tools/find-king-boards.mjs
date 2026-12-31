// 受け方の練習の盤をさがす。エンジン同士に、ときどきでたらめに指させ、先手（あなた）の番の盤を集める。
//   node tools/find-king-boards.mjs [秒] [race]
//   race を付けると、先手が攻め勝つ対局にして、mate と attack を多く集める
// 1行に、種類と、js/king-boards.mjs と js/race-boards.mjs に入れる形の盤を出す。
//   reply: 王手されていて、受けの選び方で助かるかが変わる盤。むずかしさ、助かる手の数、だめな手の数
//   mate: 自分が3手で詰ませる盤（race-boards.mjs の MATE）。attack: どちらも3手では詰まず、最善手が詰めろをかける手の盤（同じく ATTACK）
//   danger: 1回休むと、相手がちょうど3手で詰ませる盤。safe: 玉のそばに相手の駒がいるが、休んでも3手では詰まない盤
import { createRequire } from "node:module";
import { REPLY_MIN } from "../js/config.mjs";
import { Engine } from "../js/engine.mjs";
import { reach } from "../js/follow.mjs";
import { chooseMove } from "../js/opponent.mjs";
import { threatens } from "../js/race.mjs";
import { gradeReplies, levelOf } from "../js/reply.mjs";
import { gameEnd, legalMoves, mateIn3, passed, positionFrom } from "../js/rules.mjs";

const until = Date.now() + Number(process.argv[2] ?? 60) * 1000;
const raceOnly = process.argv[3] === "race";
const engine = new Engine(createRequire(import.meta.url)("../engine/yaneuraou.k-p.js"));
const after = (moves, usi) => positionFrom([...moves, usi]);
const out = (...cells) => console.log(cells.join("\t"));

async function reply(moves, legal) {
  const g = gradeReplies(moves, (await engine.search(moves, { nodes: 800000, multipv: legal.length })).lines);
  const bad = g ? Object.keys(g.bad).length : 0;
  // 答えをはっきり言えて、当てずっぽうでは当たりにくい盤だけ
  if (!g || Object.keys(g.weak).length > 0 || g.ok.length + bad !== legal.length || bad * 2 < legal.length) return false;
  out("reply", levelOf(g), g.ok.length, bad, JSON.stringify({ level: levelOf(g), moves: moves.join(" "), ok: g.ok.join(" "),
    bad: Object.fromEntries(Object.entries(g.bad).map(([m, b]) => [m, `${b.kind} ${b.line.slice(0, 8).join(" ")}`])) }));
  return true;
}

async function threat(moves, pos) {
  const line = mateIn3(passed(pos));
  if (line?.length === 1) return false;
  if (!line) { if (Math.random() < 0.05) out("safe", JSON.stringify({ moves: moves.join(" ") })); return false; }
  const [top] = (await engine.search(moves, { nodes: 400000 })).lines, [save] = top.pv;
  if (("mate" in top.score) || mateIn3(after(moves, save))) return false; // 受けがないか、先に相手の玉を詰ませる盤は使わない
  out("danger", top.score.cp, JSON.stringify({ moves: moves.join(" "), line: line.join(" "), save }));
  return true;
}

// 自分が攻めている盤
async function race(moves, pos) {
  const win = mateIn3(pos);
  if (win?.length === 1) return false;
  const danger = mateIn3(passed(pos));
  if (win) { out("mate", danger ? "先に詰まされそう" : "余裕あり", JSON.stringify({ moves: moves.join(" ") })); return true; }
  if (danger) return false;
  const [top] = (await engine.search(moves, { nodes: 400000 })).lines, [move] = top.pv;
  if ("mate" in top.score || top.score.cp < -300 || !threatens(pos, move)) return false;
  out("attack", top.score.cp, JSON.stringify({ moves: moves.join(" "), move }));
  return true;
}

// 相手が詰めろを受けずに、詰めろをかけ返してきた盤。先に詰ませば勝ち
function rush(moves, pos) {
  if (mateIn3(passed(pos))?.length !== 3) return false;
  const usi = legalMoves(pos).find((m) => threatens(pos, m) && mateIn3(after(moves, m))?.length === 3);
  if (usi) out("mate", "先に詰まされそう", JSON.stringify({ moves: [...moves, usi].join(" ") }));
  return Boolean(usi);
}

while (Date.now() < until) {
  const moves = [];
  const both = raceOnly && Math.random() < 0.7; // 両方が攻め合う対局
  let kept = -20;
  while (!gameEnd(moves) && moves.length < 120 && Date.now() < until) {
    const pos = positionFrom(moves), black = moves.length % 2 === 0;
    if (black && moves.length > 30 && moves.length - kept >= 4) {
      const legal = legalMoves(pos);
      if (pos.checked ? !raceOnly && legal.length >= REPLY_MIN && legal.length <= 12 && await reply(moves, legal)
        : (reach(pos, "black").length >= 2 && await race(moves, pos)) || (reach(pos, "white").length >= 2 && await threat(moves, pos))) kept = moves.length;
    }
    if (raceOnly && !black && !pos.checked && moves.length > 30 && moves.length - kept >= 4 && reach(pos, "black").length >= 2 && reach(pos, "white").length >= 1 && rush(moves, pos)) kept = moves.length;
    const { lines } = await engine.search(moves, { nodes: 8000, multipv: 6 });
    // 攻める側は、悪くなければ王手を選ぶ
    const lead = both || black === raceOnly, check = lead && lines.find((l) => !("mate" in l.score) && !("mate" in lines[0].score) && lines[0].score.cp - l.score.cp < 400 && after(moves, l.pv[0]).checked);
    moves.push(!lead ? chooseMove(pos, lines, Math.random() < 0.3 ? 2 : 4) : check ? check.pv[0] : Math.random() < 0.08 ? chooseMove(pos, lines, 2) : lines[0].pv[0]);
  }
}
process.exit();
