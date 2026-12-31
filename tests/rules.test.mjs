import test from "node:test";
import assert from "node:assert/strict";
import { Position } from "../vendor/tsshogi/position.mjs";
import { attackedSquares, gameEnd, isFreeCapture, legalMoves, mateIn3, materialLoss, pieceValue, positionFrom, positionKey, threatenedPieces } from "../js/rules.mjs";

const HANG = ["7g7f", "3c3d", "7i6h", "8c8d"]; // 8八の角に味方の利きがない
const shuffle = ["2h3h", "8b7b", "3h2h", "7b8b"];
const sfen = (s) => Position.newBySFEN(s);

test("初期局面の合法手は30", () => assert.equal(legalMoves(positionFrom([])).length, 30));
test("非合法手は例外", () => assert.throws(() => positionFrom(["7g7e"])));
test("成りと不成を別の手として返す", () => {
  const moves = legalMoves(positionFrom(["7g7f", "3c3d"])).filter((m) => m.startsWith("8h2b"));
  assert.deepEqual(moves.sort(), ["8h2b", "8h2b+"]);
});
test("取られる駒", () => assert.deepEqual(threatenedPieces(positionFrom(HANG), "black"), ["8h"]));
test("守られた同じ点数の駒は取られる駒ではない", () =>
  assert.deepEqual(threatenedPieces(positionFrom(["7g7f", "3c3d"]), "black"), []));
test("安い駒に狙われた駒は、守られていても取られる駒", () =>
  assert.ok(threatenedPieces(sfen("4k4/9/9/4p4/4R4/4L4/9/9/4K4 b - 1"), "black").includes("5e")));
test("玉は取られる駒に入れない", () =>
  assert.deepEqual(threatenedPieces(sfen("4k4/9/9/9/4r4/9/9/9/4K4 b - 1"), "black"), []));
test("利いているマス", () =>
  assert.deepEqual(attackedSquares(sfen("4k4/9/9/9/9/9/9/9/4K4 b - 1"), "black").sort(), ["4h", "4i", "5h", "6h", "6i"]));
test("駒の点数。成っても増えない", () =>
  assert.deepEqual(["pawn", "lance", "knight", "silver", "gold", "bishop", "rook", "dragon", "promPawn", "king"].map(pieceValue),
    [1, 3, 4, 5, 6, 8, 10, 10, 1, Infinity]));
test("タダ取り", () => {
  const p = positionFrom(["7g7f", "3c3d", "8h4d"]);
  assert.equal(isFreeCapture(p, "2b4d"), true);
  assert.equal(isFreeCapture(p, "8c8d"), false);
});
test("守られた安い駒を高い駒で取るのはタダ取りではない", () =>
  assert.equal(isFreeCapture(sfen("4k4/4r4/9/9/4P4/4L4/9/9/4K4 w - 1"), "5b5e"), false));
test("千日手は同じ局面の4回目", () => {
  assert.equal(gameEnd([...shuffle, ...shuffle]), null);
  assert.deepEqual(gameEnd([...shuffle, ...shuffle, ...shuffle]), { result: "draw", by: "repetition" });
});
test("局面の鍵は手数を含まない", () =>
  assert.equal(positionKey(positionFrom(shuffle)), positionKey(positionFrom([]))));
test("詰みの局面に合法手はない", () =>
  assert.equal(legalMoves(sfen("4k4/4G4/4P4/9/9/9/9/9/4K4 w - 1")).length, 0));
test("駒損は取り返しまで数える", () => {
  const m = ["7g7f", "3c3d"];
  assert.equal(materialLoss(m, ["8h4d", "2b4d", "2h8h"], 6), 8);
  assert.equal(materialLoss(m, ["8h2b+", "3a2b"], 1), 0);
});
test("詰みの勝ち負けはユーザー（先手）から見る", () => {
  const win = "8g8f 3c3d 4i5h 2b7g 8i7g 7a6b B*2d 2c2d 5i4i B*3h 2h3h 8b9b B*4b 5a5b 4b5a+ 6a5a 1i1h B*9h 5h5i 1c1d 7i6h 4a3b 8f8e 9h7f 2g2f 2d2e 3h4h 7f6g 6h6g 3a4b B*6a 5a6a 5i5h B*1f 1g1f 8c8d B*4a 5b4a 4h2h 1d1e 8h7i B*3h 2h3h 7c7d B*5b 4a5a 7i6h 6a7b 5b4a+ 5a6a 4a5b 6a7a 7g6e 2a1c 5b6b 7a8b S*7a 8b8c 6b8d".split(" ");
  const lose = "4i5h 1a1b 6g6f 5a5b 7i7h 4a5a 4g4f 6c6d 5g5f 8b9b 9i9h 7a7b 8h7i 9b8b 5h4h 5a4a 4f4e 4c4d 1i1h 6d6e 6i5h 5b4c 5f5e 3a4b 4e4d 4c3b 4d4c+ 3b3a 4c4b 3a4b P*4c 4b4c S*7f 4a3b 4h5g 6a5b 2h4h 4c3d 7i8h 8c8d 4h4f 5b4c 7f6e 4c5d 4f4c+ 3d4c P*4d 4c3d 5i4h R*4e 4h3h 4e4i+ 3h2h 4i5h 3i3h 5h3h 2h1i G*2h".split(" ");
  assert.deepEqual(gameEnd(win), { result: "win", by: "mate" });
  assert.deepEqual(gameEnd(lose), { result: "lose", by: "mate" });
});

test("3手詰: 手順を返し、1手目を行き先のマスでしぼれる", () => {
  // 金2枚と、5三の歩。5一の玉は1手では詰まない
  const pos = Position.newBySFEN("4k4/9/4P4/9/9/9/9/9/4K4 b 2G 1"), one = mateIn3(pos);
  assert.deepEqual([one.length, one[0]], [1, "G*5b"]);
  assert.equal(mateIn3(pos, "9i"), null);
  assert.deepEqual(mateIn3(pos, "5b"), ["G*5b"]);
  assert.equal(mateIn3(Position.newBySFEN("4k4/9/9/9/9/9/9/9/4K4 b G 1")), null);
});
