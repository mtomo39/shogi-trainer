// 対局中のヒント。今の盤で何をするかを、見る所、動かす駒、指す手の順に、1段ずつくわしく言う
import { FOLLOW_WINNING, MIDDLE_EDGE, OK_GAP } from "./config.mjs";
import { guideFollow, reach, tellFollow } from "./follow.mjs";
import { legalMoves, passed, positionFrom, takeable } from "./rules.mjs";
import { toCp } from "./score.mjs";
import { at, paint, tell } from "./tactic.mjs";
import { describe, NAMES } from "./teach.mjs";
import { squareName } from "./board.mjs";

const GUARDS = ["gold", "silver"], LONG = ["rook", "bishop", "dragon", "horse"];
const squaresOf = (pos, types) => pos.board.listSquaresByColor("black").filter((s) => types.includes(pos.board.at(s).type));
const kingOf = (pos, color) => pos.board.listSquaresByColor(color).find((s) => pos.board.at(s).type === "king");
const beside = (pos) => { const k = kingOf(pos, "black"); return squaresOf(pos, GUARDS).filter((s) => Math.max(Math.abs(s.file - k.file), Math.abs(s.rank - k.rank)) === 1).length; };
const room = (pos) => { const from = squaresOf(pos, LONG).map((s) => s.usi); return legalMoves(pos).filter((m) => from.includes(m.slice(0, 2))).length; };

// 今の形勢を一言で。score は手番のあなたから見た評価
export function sideText(score) {
  const cp = toCp(score);
  return cp >= FOLLOW_WINNING ? "今は、あなたが大きく有利です。" : cp >= MIDDLE_EDGE ? "今は、あなたが有利です。"
    : cp <= -FOLLOW_WINNING ? "今は、相手が大きく有利です。" : cp <= -MIDDLE_EDGE ? "今は、相手が有利です。" : "今は、大きな差はありません。";
}

// その手で何をするのか。盤を見て確かめられることだけを言う
export function purpose(pos, usi) {
  const move = pos.createMoveByUSI(usi), name = NAMES[move.pieceType], next = pos.clone();
  next.doMove(move);
  if (move.capturedPieceType) return `相手の${NAMES[move.capturedPieceType]}を取ります。`;
  if (next.checked) return "王手をかけて、相手の玉を追います。";
  const mine = passed(next), before = takeable(pos), [aim] = takeable(mine).filter((s) => !before.includes(s));
  if (aim) return `次に、相手の${squareName(aim)}の${NAMES[at(mine, aim).type]}を取るぞ、とねらいます。`;
  if (move.pieceType === "king") return "玉の場所を変えて、守りを整えます。";
  if (beside(mine) > beside(pos)) return "玉のとなりに、守りの駒を集めます。";
  if (reach(mine).length > reach(pos).length) return "相手の玉へ向かう駒を、増やします。";
  if (!pos.checked && !LONG.includes(move.pieceType) && room(mine) - room(pos) >= 2) return "飛車や角が動ける場所を、広げます。";
  if (usi[1] === "*") return `持っている${name}を、盤に出して使います。`;
  return usi[3] < usi[1] ? `${name}を前に進めて、使いやすくします。` : `${name}を、別の場所から使います。`;
}

// 段は3つ。最後の段だけが指す手を言う。lines はこの盤の候補で良い順、aim は序盤の戦法の案内 { tactic, goal, move }
export function makeHint(moves, lines, aim = null) {
  const pos = positionFrom(moves), [best] = lines, side = sideText(best.score);
  let { goal, move } = guideFollow(moves, lines);
  // 攻める手は、いちばん良い手とほぼ同じか、はっきり勝っているときだけすすめる
  const chosen = lines.find((l) => l.pv[0] === move);
  if (["near", "promote"].includes(goal) && toCp(best.score) - toCp(chosen.score) > OK_GAP && toCp(chosen.score) < FOLLOW_WINNING) { goal = "other"; move = best.pv[0]; }
  let look;
  if (aim && !["mate", "guard"].includes(goal)) {
    move = aim.move;
    const { name, why, squares } = tell(aim.tactic, pos, aim.goal, move);
    look = { text: `次の目標：${name}\n${why}`, marks: paint(squares, aim.goal === "defend" ? "missed" : "hit") };
  } else if (goal === "other") look = { text: `急いで取る駒も、守る駒もありません。\nこういうときは、次のことをします。\n${purpose(pos, move)}`, marks: {} };
  else {
    const { ask, name, why, squares } = tellFollow(pos, goal, goal === "defend" ? move : undefined), take = name === "駒を取る";
    look = { text: `${take ? "見る所4：得して取れる駒は？" : ask}\n${why}`, marks: paint(squares, !take && ["mate", "guard", "defend"].includes(goal) ? "missed" : "hit") };
  }
  const drop = move[1] === "*", piece = NAMES[pos.createMoveByUSI(move).pieceType];
  const next = pos.clone();
  next.doMove(next.createMoveByUSI(move));
  const saved = !pos.checked && takeable(passed(pos)).length > 0 && takeable(next).length === 0; // 取られそうな駒が、なくなる
  const aimText = saved ? "取られそうな駒を、助けます。" : purpose(pos, move);
  const from = drop ? {} : { [move.slice(0, 2)]: "asked" };
  return { goal, move, steps: [
    { text: `${side}\n${look.text}`, marks: look.marks },
    { text: `${drop ? `持ち駒の${piece}を使います。` : `青い${piece}を動かします。`}\n${aimText}\n${drop ? "どこに打つか" : "どこへ動かすか"}、考えてみましょう。`, marks: from },
    { text: `${describe(pos, move, false)}\n${saved || !pos.createMoveByUSI(move).capturedPieceType ? `${aimText}\n` : ""}手まで見たので、この対局はレベルに数えません。`, marks: { ...from, [move.slice(2, 4)]: "hit" } }] };
}
