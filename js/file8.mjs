// 飛車先を守る短い対局の決まり。相手は8筋を攻め続け、LIMIT 手の間、破られなければ勝ち。エンジンは使わない
import { exchangeGain, gameEnd, legalMoves, pieceValue, positionFrom } from "./rules.mjs";

export const LIMIT = 10;
const PUSH = ["8c8d", "8d8e", "8e8f", "8b8f", "P*8g"];
const QUIET = ["7a7b", "6a5b", "5a4b", "9c9d", "1c1d", "4a3b", "7c7d", "9d9e", "1d1e"];

// usi を指したときの、取った点と、指した駒を取り返されて失う点
function trade(pos, usi) {
  const move = pos.createMoveByUSI(usi), next = pos.clone();
  next.doMove(move);
  return { won: move.capturedPieceType ? pieceValue(move.capturedPieceType) : 0, lost: exchangeGain(next, usi.slice(2, 4)), move };
}

// 自分の陣の左側へ、取り返されずに成るか、駒を得して取る手
const breaks = (pos, usi) => {
  if (!/^[789][ghi]/.test(usi.slice(2, 4))) return false;
  const { won, lost } = trade(pos, usi);
  return (usi.endsWith("+") && lost === 0) || (won > 1 && won > lost);
};

export function foeMove(moves) {
  const pos = positionFrom(moves), legal = legalMoves(pos);
  const ok = (usi) => legal.includes(usi) && (({ won, lost }) => lost <= Math.max(won, 1))(trade(pos, usi));
  const back = moves.at(-1)?.slice(2, 4);
  return legal.find((usi) => breaks(pos, usi))
    ?? legal.find((usi) => usi.slice(2, 4) === back && (({ won, lost }) => won > 1 && won >= lost)(trade(pos, usi)))
    ?? (moves.at(-1) === "P*8g" && legal.includes("8f8b") ? "8f8b" : undefined)
    ?? PUSH.find(ok) ?? QUIET.find(ok) ?? legal.find(ok) ?? legal[0];
}

// 最後の手で勝負がついたか。まだなら null
export function judge(moves) {
  if (moves.length === 0) return null;
  const theirs = moves.length % 2 === 0;
  if (theirs && breaks(positionFrom(moves.slice(0, -1)), moves.at(-1))) return { winner: "white", kind: "broken", square: moves.at(-1).slice(2, 4) };
  const end = gameEnd(moves);
  if (end) return { winner: end.result === "draw" ? null : theirs ? "white" : "black", kind: end.by };
  return theirs && moves.length >= LIMIT * 2 ? { winner: "black", kind: "held" } : null;
}

// 指し直しは、相手が8六へ歩を突く直前の、自分の番から。突かれていなければ始めから
export const retryFrom = (moves) => moves.slice(0, Math.max(0, moves.indexOf("8e8f") - 1));

// 負けた対局で、8六へ来た歩を取ったかどうか
export const took = (moves) => moves[moves.indexOf("8e8f") + 1]?.slice(2, 4) === "8f";
