import test from "node:test";
import assert from "node:assert/strict";
import { findDrops, judgeMove, pickForDrill, pickForReview } from "../js/blunder.mjs";

const m = ["7g7f", "3c3d", "8h4d"];
const ok = { score: { cp: 30 }, pv: ["2g2f", "8c8d", "2f2e"] };
const ev = (score, pv = []) => ({ score, pv });

test("角をタダで取られる手は駒損", () => assert.deepEqual(
  judgeMove(m, 2, ok, ev({ cp: 1500 }, ["2b4d", "2h8h", "3a3b"])),
  { ply: 2, move: "8h4d", drop: 1530, kind: "material" }));
test("299点は評価落ちではない", () => assert.equal(judgeMove(m, 2, ok, ev({ cp: 269 }, ["2b4d"])), null));
test("300点は評価落ち", () => assert.equal(judgeMove(m, 2, ok, ev({ cp: 270 }, ["2b4d"])).drop, 300));
test("駒を損しない評価落ちは記録だけ", () => assert.equal(
  judgeMove(["7g7f", "3c3d", "8h2b+"], 2, ok, ev({ cp: 400 }, ["3a2b"])).kind, null));
test("最善でも同じだけ損するなら駒損にしない", () => assert.equal(
  judgeMove(m, 2, ev({ cp: 0 }, ["8h4d", "2b4d"]), ev({ cp: 500 }, ["2b4d"])).kind, null));
test("詰まされる手", () => assert.deepEqual(
  judgeMove(m, 2, ok, ev({ mate: 3, win: true }, ["2b4d"])),
  { ply: 2, move: "8h4d", drop: 2030, kind: "mated" }));
test("大差で負けていても、詰まされる手は拾う", () => assert.equal(
  judgeMove(m, 2, ev({ cp: -1950 }), ev({ mate: 1, win: true })).kind, "mated"));
test("指す前から詰まされていたら数えない", () => assert.equal(
  judgeMove(m, 2, ev({ mate: 4, win: false }), ev({ mate: 3, win: true })), null));
test("大差でも詰みの見逃しは拾う", () => assert.equal(
  judgeMove(m, 2, ev({ mate: 3, win: true }), ev({ cp: -2500 })).kind, "missedMate"));
test("5手の詰みを逃しても見逃しに数えない", () => assert.equal(
  judgeMove(m, 2, ev({ mate: 5, win: true }), ev({ cp: -2500 })), null));
test("遠回りでも詰みが残れば見逃しではない", () => assert.equal(
  judgeMove(m, 2, ev({ mate: 3, win: true }), ev({ mate: 6, win: false })), null));
test("大差がついたあとの差は数えない", () => assert.equal(
  judgeMove(m, 2, ev({ cp: 3500 }), ev({ cp: -2100 })), null));
test("先手の手だけを見る", () => {
  const evals = [ok, ev({ cp: 900 }, ["3c3d"]), ev({ cp: 900 }, ["2g2f"]), ev({ cp: 1500 }, ["2b4d"])];
  assert.deepEqual(findDrops(m, evals).map((d) => d.ply), [0, 2]);
});
test("0手の対局", () => assert.deepEqual(findDrops([], [ok]), []));
test("詰みを先に、あとは大きい順に3つ", () => assert.deepEqual(
  pickForDrill([{ ply: 0, drop: 900, kind: "material" }, { ply: 2, drop: 10, kind: "missedMate" }, { ply: 4, drop: 5000, kind: null },
    { ply: 6, drop: 400, kind: "material" }, { ply: 8, drop: 500, kind: "material" }]).map((d) => d.ply), [2, 0, 8]));
test("今のレベルの課題を先にドリルにする", () => {
  const ds = [["material", 900], ["mated", 800], ["missedMate", 700], ["mated", 600]].map(([kind, drop], ply) => ({ ply, kind, drop }));
  assert.deepEqual(pickForDrill(ds, "material").map((d) => d.ply), [0, 1, 2]);
  assert.deepEqual(pickForDrill(ds, "missedMate").map((d) => d.ply), [2, 1, 3]);
});
test("振り返りは理由を言えるものを先に3つ選び、指した順に並べる", () => {
  const ds = [[null, 900], ["material", 400], [null, 1000], ["mated", 300]].map(([kind, drop], ply) => ({ ply, kind, drop }));
  assert.deepEqual(pickForReview(ds).map((d) => d.ply), [1, 2, 3]);
});
