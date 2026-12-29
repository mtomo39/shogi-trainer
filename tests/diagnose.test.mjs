import test from "node:test";
import assert from "node:assert/strict";
import { diagnose, moments } from "../js/diagnose.mjs";
import { exchangeGain, positionFrom, takeable } from "../js/rules.mjs";

const cp = (...a) => a.map((x) => ({ score: typeof x === "number" ? { cp: x } : x, pv: [] }));
const game = (moves, evals) => ({ id: "g", moves, evals: cp(...evals), drops: [] });
const ids = (g) => moments(g).fails.map((f) => [f.id, f.ply]);

test("駒の取り合いで、手番の側が最後に得する点", () => {
  assert.equal(exchangeGain(positionFrom(["7g7f", "3c3d", "8h4d"]), "4d"), 8); // 守りのない角
  assert.equal(exchangeGain(positionFrom(["7g7f", "3c3d"]), "2b"), 0); // 角を取っても銀に取り返されて五分
  assert.equal(exchangeGain(positionFrom([]), "3c"), 0); // 届く駒がない
  assert.deepEqual(takeable(positionFrom(["7g7f", "3c3d", "8h4d"])), ["4d"]);
});
test("動かした先で駒を取られる", () => {
  assert.deepEqual(ids(game(["7g7f", "3c3d", "8h4d"], [0, 0, 0, 800])), [["land", 2]]);
});
test("悪くなっていなければ失敗に数えない", () => {
  assert.deepEqual(ids(game(["7g7f", "3c3d", "8h4d"], [0, 0, 0, 0])), []);
});
test("ねらわれた駒を放っておいた。場面の数も数える", () => {
  const m = moments(game(["7g7f", "3c3d", "8h4d", "9c9d", "9g9f"], [0, 0, 0, 0, 0, 800]));
  assert.deepEqual(m.fails.map((f) => [f.id, f.ply]), [["target", 4]]);
  assert.equal(m.scenes.filter((s) => s.id === "safe").length, 2); // 角を4四へ動かしたときと、放っておいたとき
});
test("ただで取れる駒を取らなかった", () => {
  const m = moments(game(["7g7f", "3c3d", "2g2f", "2b5e", "9g9f"], [0, 0, 0, 0, 800, 0]));
  assert.deepEqual(m.fails.map((f) => [f.id, f.ply]), [["take", 4]]);
});
test("高い駒で安い駒を取り、取り返された", () => {
  assert.deepEqual(ids(game(["7g7f", "3c3d", "2g2f", "4c4d", "8h4d"], [0, 0, 0, 0, 0, 700])), [["trade", 4]]);
});
test("詰みの見逃しと、詰まされる手", () => {
  assert.deepEqual(ids(game(["7g7f"], [{ mate: 1, win: true }, 0])), [["mate", 0]]);
  assert.deepEqual(ids(game(["7g7f"], [0, { mate: 1, win: true }])), [["king", 0]]);
});
test("40手まで玉を動かさなければ居玉", () => {
  const still = Array.from({ length: 11 }, () => ["2h3h", "8b7b", "3h2h", "7b8b"]).flat();
  assert.deepEqual(ids(game(still, Array(45).fill(0))), [["castle", 40]]);
  const moved = ["5i6h", "9c9d", ...still.slice(0, 42)];
  assert.deepEqual(ids(game(moved, Array(45).fill(0))), []);
});
test("直近3局から、損の大きい順に並べる", () => {
  const land = game(["7g7f", "3c3d", "8h4d"], [0, 0, 0, 800]);
  const mate = game(["7g7f"], [{ mate: 1, win: true }, 0]);
  assert.deepEqual(diagnose([mate, land, land, land]).map((c) => [c.id, c.fails.length]), [["land", 3]]);
  assert.deepEqual(diagnose([{ ...land, drops: null }]), []);
});
test("棒銀の合格までは、居玉を弱点に入れない", () => {
  const still = Array.from({ length: 11 }, () => ["2h3h", "8b7b", "3h2h", "7b8b"]).flat();
  const g = game(still, Array(45).fill(0));
  assert.deepEqual(diagnose([g]).map((c) => c.id), ["castle"]);
  assert.deepEqual(diagnose([g], { castle: false }), []);
});
