import { Position } from "../vendor/tsshogi/position.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";
import { handPieceTypes, unpromotedPieceType } from "../vendor/tsshogi/piece.mjs";
import { LOSS_MIN, MAX_PLIES } from "./config.mjs";

const VALUES = { pawn: 1, lance: 3, knight: 4, silver: 5, gold: 6, bishop: 8, rook: 10, king: Infinity };

export const pieceValue = (type) => VALUES[unpromotedPieceType(type)];

function play(pos, usi) {
  const move = pos.createMoveByUSI(usi);
  if (!move || !pos.doMove(move)) throw new Error(`指せない手: ${usi}`);
  return move;
}

export function positionFrom(moves) {
  const pos = new Position();
  for (const usi of moves) play(pos, usi);
  return pos;
}

export function legalMoves(pos) {
  const result = [];
  const hand = pos.hand(pos.color);
  const origins = [...pos.board.listSquaresByColor(pos.color), ...handPieceTypes.filter((t) => hand.count(t) > 0)];
  for (const from of origins) {
    for (const to of Square.all) {
      const move = pos.createMove(from, to);
      if (!move) continue;
      if (pos.isValidMove(move)) result.push(move.usi);
      const promoted = move.withPromote();
      if (from instanceof Square && pos.isValidMove(promoted)) result.push(promoted.usi);
    }
  }
  return result;
}

export const positionKey = (pos) => pos.getSFEN(1);

// shortcut: 連続王手の千日手も引き分けにする。実戦で問題になったら反則負けに直す
export function gameEnd(moves) {
  const pos = new Position();
  const counts = new Map([[positionKey(pos), 1]]);
  for (const usi of moves) {
    play(pos, usi);
    const key = positionKey(pos);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (legalMoves(pos).length === 0) return { result: pos.color === "black" ? "lose" : "win", by: "mate" };
  if (counts.get(positionKey(pos)) >= 4) return { result: "draw", by: "repetition" };
  if (moves.length >= MAX_PLIES) return { result: "draw", by: "maxMoves" };
  return null;
}

const attackers = (pos, square, color) =>
  pos.listAttackers(square).map((s) => pos.board.at(s)).filter((piece) => piece.color === color);

const opponentOf = (color) => (color === "black" ? "white" : "black");

export const attackedSquares = (pos, by) =>
  Square.all.filter((s) => attackers(pos, s, by).length > 0).map((s) => s.usi);

export function threatenedPieces(pos, owner) {
  return pos.board.listSquaresByColor(owner).filter((square) => {
    const piece = pos.board.at(square);
    if (piece.type === "king") return false;
    const enemies = attackers(pos, square, opponentOf(owner));
    if (enemies.length === 0) return false;
    return attackers(pos, square, owner).length === 0
      || enemies.some((e) => pieceValue(e.type) < pieceValue(piece.type));
  }).map((s) => s.usi);
}

export function isFreeCapture(pos, usi) {
  const move = pos.createMoveByUSI(usi);
  if (!move?.capturedPieceType) return false;
  return attackers(pos, move.to, opponentOf(move.color)).length === 0
    || pieceValue(move.pieceType) < pieceValue(move.capturedPieceType);
}

// 先手の駒の点数 − 後手の駒の点数（玉を除く）
export function balance(pos) {
  let sum = 0;
  for (const square of pos.board.listNonEmptySquares()) {
    const piece = pos.board.at(square);
    if (piece.type !== "king") sum += (piece.color === "black" ? 1 : -1) * pieceValue(piece.type);
  }
  pos.blackHand.forEach((type, n) => { sum += n * pieceValue(type); });
  pos.whiteHand.forEach((type, n) => { sum -= n * pieceValue(type); });
  return sum;
}

// moves の局面から line を plies 手進める。played は実際に進めた手、loss は先手が失う点数
export function exchange(moves, line, plies) {
  const pos = positionFrom(moves);
  const start = balance(pos);
  const played = [];
  let last = null;
  for (const [i, usi] of line.entries()) {
    const next = pos.createMoveByUSI(usi);
    if (!next) break; // 読み筋の末尾の resign など
    // 数える範囲の最後が駒の取り合いの途中なら、取り返しが終わるまで続ける
    if (i >= plies && !(last.capturedPieceType && next.capturedPieceType && next.to.equals(last.to))) break;
    last = play(pos, usi);
    played.push(usi);
  }
  return { played, loss: (start - balance(pos)) / 2 }; // 取られた駒は相手の持ち駒になるので差は2倍で動く
}

export const materialLoss = (moves, line, plies) => exchange(moves, line, plies).loss;

// 読み筋のうち、指せる手が続く先頭の部分
export function playable(moves, line) {
  const pos = positionFrom(moves);
  const end = line.findIndex((usi) => {
    try { play(pos, usi); return false; } catch { return true; }
  });
  return end < 0 ? line : line.slice(0, end);
}

// square の駒を手番の側が取り、安い駒から順に取り合ったとき、手番の側が得する点。損なら取らないので0
export function exchangeGain(pos, square) {
  const target = pos.board.at(Square.newByUSI(square));
  if (!target || target.color === pos.color) return 0;
  const to = Square.newByUSI(square);
  const from = pos.listAttackers(to).filter((s) => pos.board.at(s).color === pos.color)
    .sort((a, b) => pieceValue(pos.board.at(a).type) - pieceValue(pos.board.at(b).type));
  for (const s of from) {
    const plain = pos.createMove(s, to);
    const move = [plain, plain?.withPromote()].find((m) => m && pos.isValidMove(m));
    if (!move) continue;
    const next = pos.clone();
    next.doMove(move);
    return Math.max(0, pieceValue(target.type) - exchangeGain(next, square));
  }
  return 0;
}

// 手番の側が取って min 点以上得する、相手の駒のマス
export const takeable = (pos, min = LOSS_MIN) => pos.board.listNonEmptySquares()
  .filter((s) => pos.board.at(s).color !== pos.color && pos.board.at(s).type !== "king")
  .map((s) => s.usi).filter((s) => exchangeGain(pos, s) >= min);

// 手番だけを相手に移した局面
export function passed(pos) {
  const next = pos.clone();
  next.setColor(opponentOf(pos.color));
  return next;
}

// 手番の側が、1手で詰ませる手。なければ null。歩を打つ詰みは反則なので数えない
export const mateIn1 = (pos, to = null) => legalMoves(pos).find((usi) => {
  if (usi.startsWith("P*") || (to && usi.slice(2, 4) !== to)) return false;
  const next = pos.clone();
  next.doMove(next.createMoveByUSI(usi));
  return next.checked && legalMoves(next).length === 0;
}) ?? null;

// 詰めろ。手番の側が1回休んだら、相手が1手で詰ませる手。王手されているときは、休めないので数えない
export const mateNext = (pos) => (pos.checked ? null : mateIn1(passed(pos)));

// 手番の側が3手以内で詰ませる手順（1手か3手）。なければ null。相手の受けは全部調べる。to があれば、1手目をそのマスへの手にしぼる
export function mateIn3(pos, to = null) {
  const quick = mateIn1(pos, to);
  if (quick) return [quick];
  const checks = legalMoves(pos).filter((usi) => !to || usi.slice(2, 4) === to).map((usi) => {
    const next = pos.clone();
    next.doMove(next.createMoveByUSI(usi));
    return next.checked ? { usi, next, replies: legalMoves(next) } : null;
  }).filter((c) => c && c.replies.length > 0).sort((a, b) => a.replies.length - b.replies.length);
  for (const { usi, next, replies } of checks) {
    let line = null;
    const all = replies.every((reply) => {
      const last = next.clone();
      last.doMove(last.createMoveByUSI(reply));
      const mate = mateIn1(last);
      if (mate) line = [usi, reply, mate];
      return mate;
    });
    if (all) return line;
  }
  return null;
}
