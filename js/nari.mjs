// 成り駒将棋の決まり。ふつうの始めの盤から、次に取られない成り駒を先に作ったほうが勝ち
import { chooseMove } from "./opponent.mjs";
import { gameEnd, legalMoves, passed, positionFrom } from "./rules.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

const promoted = (pos, color) => pos.board.listNonEmptySquares()
  .filter((s) => { const p = pos.board.at(s); return p.color === color && p.type !== p.unpromoted().type; }).map((s) => s.usi);
const reaches = (pos, square) => legalMoves(pos).filter((usi) => usi.slice(2, 4) === square);

// 手番の側が、相手にすぐ取られずに成れる手
export const openings = (pos) => legalMoves(pos).filter((usi) => {
  if (!usi.endsWith("+")) return false;
  const next = pos.clone();
  next.doMove(next.createMoveByUSI(usi));
  return reaches(next, usi.slice(2, 4)).length === 0;
});

// 成り駒へ利いている駒はあるのに、取ると玉が取られるので取れない
export const pinned = (pos, square) => reaches(pos, square).length === 0
  && pos.listAttackers(Square.newByUSI(square)).some((s) => pos.board.at(s).color === pos.color);

// 指し直す盤に、負けを防げる手があるか。なければ、2手ずつさらにもどす
export function retryFrom(moves) {
  const safe = (line) => legalMoves(positionFrom(line)).some((usi) => {
    const next = [...line, usi], result = judge(next);
    return result ? result.winner !== "white" : openings(positionFrom(next)).length === 0;
  });
  let line = moves;
  while (line.length >= 2 && !safe(line)) line = line.slice(0, -2);
  return line;
}

// 最後の手で勝負がついたか。winner は "black" か "white"、引き分けは null。まだなら null を返す
export function judge(moves) {
  if (moves.length === 0) return null;
  const pos = positionFrom(moves), mover = passed(pos).color;
  const left = promoted(pos, pos.color)[0]; // 直前の手で取らなかったので、先にできていた成り駒が残った
  if (left) return { winner: pos.color, square: left, kind: "ignored" };
  const safe = promoted(pos, mover).find((s) => reaches(pos, s).length === 0);
  if (safe) return { winner: mover, square: safe, kind: "safe" };
  const end = gameEnd(moves);
  return end && { winner: end.result === "draw" ? null : mover, kind: end.by };
}

// 相手の手。取れる成り駒は必ず取り、取られずに成れるなら成る。ほかは、ふつうの対局と同じ
export function foeMove(pos, lines, level, random = Math.random) {
  const takes = promoted(pos, passed(pos).color).flatMap((s) => reaches(pos, s));
  if (takes.length > 0) return lines.find((l) => takes.includes(l.pv[0]))?.pv[0] ?? takes[0];
  return openings(pos)[0] ?? chooseMove(pos, lines, level, random);
}
