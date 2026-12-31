import test from "node:test";
import assert from "node:assert/strict";
import { legalMoves, positionFrom, takeable } from "../js/rules.mjs";
import { flip, matesWithin, toCp } from "../js/score.mjs";
import { chooseMove } from "../js/opponent.mjs";

const L = (m, score) => ({ pv: [m], score });
const sequence = (...values) => () => values.shift() ?? 0;
const p1 = positionFrom(["7g7f"]), p3 = positionFrom(["7g7f", "3c3d", "8h4d"]);

test("互角に一番近い手", () => assert.equal(
  chooseMove(p1, [L("3c3d", { cp: 40 }), L("8c8d", { cp: -5 }), L("9c9d", { cp: -300 })]), "8c8d"));
test("頭打ちより大きい差も比べる", () => assert.equal(
  chooseMove(p1, [L("3c3d", { cp: 5000 }), L("8c8d", { cp: 2500 })]), "8c8d"));
test("タダの駒は取る", () => assert.equal(
  chooseMove(p3, [L("2b4d", { cp: 2400 }), L("8b6b", { cp: 0 })]), "2b4d"));
test("3手以内の詰みは指す", () => assert.equal(
  chooseMove(p1, [L("8c8d", { cp: 0 }), L("3c3d", { mate: 3, win: true })]), "3c3d"));
test("3手より長い詰みや、詰まされる手は選ばない", () => assert.equal(
  chooseMove(p1, [L("3c3d", { mate: 5, win: true }), L("8c8d", { cp: 900 }), L("9c9d", { mate: 2, win: false })]), "8c8d"));
test("詰まされるタダ取りはしない", () => assert.equal(
  chooseMove(p3, [L("8b6b", { cp: 0 }), L("2b4d", { mate: 2, win: false })]), "8b6b"));
test("詰みの手しかなければ先頭の手", () => assert.equal(
  chooseMove(p1, [L("3c3d", { mate: 6, win: false }), L("8c8d", { mate: 2, win: false })]), "3c3d"));
test("0手の負けは反転すると勝ち", () => {
  assert.deepEqual(flip({ mate: 0, win: false }), { mate: 0, win: true });
  assert.deepEqual(flip({ cp: 30 }), { cp: -30 });
});
test("評価値は±2000で頭打ち", () =>
  assert.deepEqual([{ cp: 3500 }, { cp: -2001 }, { cp: 7 }, { mate: 9, win: true }, { mate: 0, win: false }].map(toCp),
    [2000, -2000, 7, 2000, -2000]));
test("n手以内の詰み", () => {
  assert.equal(matesWithin({ mate: 3, win: true }, 3), true);
  assert.equal(matesWithin({ mate: 5, win: true }, 3), false);
  assert.equal(matesWithin({ mate: 1, win: false }, 3), false);
  assert.equal(matesWithin({ cp: 1000 }, 3), false);
});
test("段階が低い相手は、ときどきでたらめに指す。いちばん上は指さない", () => {
  const lines = [L("3c3d", { cp: 0 })];
  assert.notEqual(chooseMove(p1, lines, 1, () => 0), "3c3d");
  assert.equal(chooseMove(p1, lines, 1, () => 0.99), "3c3d");
  assert.equal(chooseMove(p1, lines, 5, () => 0), "3c3d");
});
test("でたらめに指すときも、駒をただで取られる所へは動かさない", () => {
  const moves = ["2g2f", "8c8d", "2f2e"], pos = positionFrom(moves);
  for (let i = 0; i < 40; i++) {
    const usi = chooseMove(pos, [L("8d8e", { cp: 0 })], 1, sequence(0, i / 40));
    assert.deepEqual(takeable(positionFrom([...moves, usi]), 1), [], usi);
  }
});
test("取られる手しかなければ、損がいちばん小さい手を指す", () => {
  const moves = "7g7f 3c3d 8h2b+ 3a2b B*3c".split(" "), pos = positionFrom(moves);
  const usi = chooseMove(pos, [L("2b3c", { cp: 0 })], 1, () => 0);
  assert.ok(legalMoves(pos).includes(usi));
});
test("形勢を互角に近づけるためでも、駒をただで渡さない。いちばん良い手なら捨ててもよい", () => {
  const pos = positionFrom(["7g7f", "3c3d", "2g2f"]); // 2b7g+ は歩を取るが、角をただで取られる
  assert.equal(chooseMove(pos, [L("8c8d", { cp: 900 }), L("2b7g+", { cp: 0 })]), "8c8d");
  assert.equal(chooseMove(pos, [L("2b7g+", { cp: 0 }), L("8c8d", { cp: -900 })]), "2b7g+");
});
// 後手の4四の角が、4五の歩にねらわれている
const HANGING = "2g2f 3c3d 4g4f 2b4d 4f4e".split(" ");
test("前からねらわれていた駒も、弱い相手は放っておかない", () => {
  const pos = positionFrom(HANGING);
  assert.ok(takeable(positionFrom([...HANGING, "8c8d"])).includes("4d")); // 放っておくと取られる
  for (let i = 0; i < 60; i++) {
    const usi = chooseMove(pos, [L("8c8d", { cp: 0 })], 1, sequence(0, i / 60, (i * 7 % 60) / 60));
    assert.deepEqual(takeable(positionFrom([...HANGING, usi])), [], usi);
  }
});
test("いちばん良い手でも、ほかとほぼ同じなら、駒を渡さないほうを指す", () => {
  const pos = positionFrom(["7g7f", "3c3d", "2g2f"]);
  assert.equal(chooseMove(pos, [L("2b7g+", { cp: 0 }), L("8c8d", { cp: -200 })]), "8c8d");
});
