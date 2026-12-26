import test from "node:test";
import assert from "node:assert/strict";
import { positionFrom } from "../js/rules.mjs";
import { flip, matesWithin, toCp } from "../js/score.mjs";
import { chooseMove } from "../js/opponent.mjs";

const L = (m, score) => ({ pv: [m], score });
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
