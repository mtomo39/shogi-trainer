import test from "node:test";
import assert from "node:assert/strict";
import { judgeLevel, weakness } from "../js/level.mjs";

const g = (result, o = {}) => ({ moves: Array(60).fill("x"), result, by: "mate", level: 1, drops: [], ...o });
const drops = (...kinds) => kinds.map((kind) => ({ kind }));

test("最初はレベル2の相手から始め、3局までは仮の判定", () => {
  assert.deepEqual(judgeLevel([]), { level: 2, games: 0, lost: 0, cleared: false });
  assert.equal(judgeLevel([g("win"), g("lose")]).games, 2);
});
test("勝つと1つ上がり、続けて2回負けると1つ下がる", () => {
  assert.equal(judgeLevel([g("win")]).level, 3);
  assert.deepEqual([judgeLevel([g("lose")]).level, judgeLevel([g("lose")]).lost], [2, 1]);
  assert.equal(judgeLevel([g("lose"), g("lose")]).level, 1);
  assert.equal(judgeLevel([g("lose"), g("win"), g("lose")]).level, 3);
  assert.equal(judgeLevel([g("lose"), g("draw"), g("lose")]).level, 1);
});
test("1より下、5より上にはならない。5で勝ったら全部クリア", () => {
  assert.equal(judgeLevel(Array(8).fill(g("lose"))).level, 1);
  const top = judgeLevel(Array(4).fill(g("win")));
  assert.deepEqual([top.level, top.cleared], [5, true]);
  assert.equal(judgeLevel(Array(3).fill(g("win"))).cleared, false);
});
test("段階のない前の版の対局と、すぐ投了した対局は数えない", () => {
  assert.equal(judgeLevel([g("lose", { level: undefined }), g("lose", { moves: ["x"], by: "resign" })]).games, 0);
  assert.equal(judgeLevel([g("win", { moves: Array(11).fill("x") })]).games, 1);
});
test("いちばん多い失敗を、直近3局から選ぶ", () => {
  assert.equal(weakness([]), null);
  assert.equal(weakness([g("lose", { drops: drops(null) }), g("lose", { drops: null })]), null);
  const w = weakness([g("lose", { drops: drops("mated", "mated", "mated", "mated") }), g("lose", { drops: drops("material", "mated") }), g("lose"), g("lose", { drops: drops("material") })]);
  assert.deepEqual([w.kind, w.count, w.games], ["material", 2, 3]);
});
