// 対局中のヒント。次の目標と、そのための一手を、1段ずつくわしく言う
import { FOLLOW_WINNING, MIDDLE_EDGE } from "./config.mjs";
import { reach } from "./follow.mjs";
import { legalMoves, passed, positionFrom, takeable } from "./rules.mjs";
import { toCp } from "./score.mjs";
import { at } from "./tactic.mjs";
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

// 段は、目標、動かす駒、指す手。最後の段だけが指す手を言う。aim は nextAim の答え
export function makeHint(moves, aim) {
  const pos = positionFrom(moves), { move, name, why, how, look, marks } = aim;
  const drop = move[1] === "*", piece = NAMES[pos.createMoveByUSI(move).pieceType], from = drop ? {} : { [move.slice(0, 2)]: "asked" };
  // 2段目でも目標のマスは消さない（盤を思い浮かべずに考えられる）。青は動かす駒だけにする
  const goal = Object.fromEntries(Object.entries(marks).filter(([, mark]) => mark !== "asked").map(([s, mark]) => [s, mark === "hit" ? "goal" : mark]));
  // 緑の塗りは「動かす先」の色。2段目の目標は点線にして、行き先と読ませない
  const dotted = Object.values(goal).includes("goal") ? "\n点線は目標で、行き先とは限りません。" : "";
  return [
    { text: `${look ? `${look}\n` : ""}目標：${name}\n${why}`, marks },
    { text: `目標：${name}\nそのための一手：${drop ? `持ち駒の${piece}を使います。\nどこに打つと、` : `青い${piece}を動かします。\nどこへ動かすと、`}目標に近づくでしょう？${dotted}`, marks: { ...goal, ...from } },
    { text: `目標：${name}\n${describe(pos, move, false)}${how || !pos.createMoveByUSI(move).capturedPieceType ? `\n${how || purpose(pos, move)}` : ""}`, marks: { ...from, [move.slice(2, 4)]: "hit" } }];
}
