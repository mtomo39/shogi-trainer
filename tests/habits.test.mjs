import test from "node:test";
import assert from "node:assert/strict";
import { habits, stopTrend } from "../js/habits.mjs";

// 詰みの見逃しが n 回ある対局
const WIN = { mate: 1, win: true };
const game = (n) => {
  const moves = Array.from({ length: 3 }, () => ["2h3h", "8b7b", "3h2h", "7b8b"]).flat().slice(0, Math.max(1, 2 * n - 1));
  return { moves, drops: [], evals: Array.from({ length: moves.length + 1 }, (_, i) => ({ score: i % 2 === 0 && n > 0 ? WIN : { cp: 0 }, pv: [] })) };
};
const games = (...counts) => counts.map(game);
const times = (n, value) => Array(n).fill(value);

test("解析の終わった対局が6局になるまでは、あと何局かだけを返す", () => {
  assert.deepEqual(habits(games(1, 1, 1, 1, 1)), { need: 1 });
  assert.deepEqual(habits([...games(1, 1, 1, 1, 1), { ...game(1), drops: null }]), { need: 1 });
  assert.equal(habits(games(1, 1, 1, 1, 1, 1)).recent, 6);
});
test("最近の対局の半分以上で出た失敗が、癖", () => {
  assert.deepEqual(habits(games(...times(5, 1), ...times(5, 0))), { recent: 10, before: 0, list: [{ id: "mate", games: 5, count: 5 }], better: [] });
  assert.deepEqual(habits(games(...times(4, 2), ...times(6, 0))).list, []);
});
test("前の10局とくらべて、半分以下にへった失敗", () => {
  const before = [2, 2, ...times(8, 1)]; // 12回
  const less = habits(games(...before, ...times(5, 1), ...times(5, 0)));
  assert.deepEqual(less.better, [{ id: "mate", before: 12, count: 5 }]);
  assert.deepEqual(less.list, [], "へった失敗を、癖にも入れている");
  const same = habits(games(...before, 2, 2, 1, 1, 1, ...times(5, 0)));
  assert.deepEqual([same.better, same.list], [[], [{ id: "mate", games: 5, count: 7 }]]);
  assert.deepEqual(habits(games(...before, ...times(10, 0))).better, [{ id: "mate", before: 12, count: 0 }]);
});
test("前の対局が少なければくらべず、局数が違えば1局あたりでくらべる", () => {
  assert.deepEqual(habits(games(...times(4, 2), ...times(10, 0))).better, []);
  assert.deepEqual(habits(games(...times(6, 1), ...times(5, 1), ...times(5, 0))), { recent: 10, before: 6, list: [], better: [{ id: "mate", before: 6, count: 5 }] });
  assert.deepEqual(habits(games(1, 1, 0, 0, 0, 0, ...times(10, 0))).better, [], "前に2回しか出ていない");
});
test("棒銀の合格までは、居玉を数えない", () => {
  const moves = Array.from({ length: 11 }, () => ["2h3h", "8b7b", "3h2h", "7b8b"]).flat();
  const still = times(6, { moves, drops: [], evals: times(45, { score: { cp: 0 }, pv: [] }) });
  assert.deepEqual(habits(still).list.map((x) => x.id), ["castle"]);
  assert.deepEqual(habits(still, { castle: false }).list, []);
});
test("棒銀練習は、10回たまったら、5回ずつ止められた数をくらべる", () => {
  const runs = (...counts) => counts.map((n) => ({ stops: times(n, {}) }));
  assert.equal(stopTrend(runs(...times(9, 1))), null);
  assert.deepEqual(stopTrend(runs(9, 3, 2, 2, 1, 1, 1, 0, 0, 1, 0)), { before: 9, count: 2 });
});
