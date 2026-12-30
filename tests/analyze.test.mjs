import test from "node:test";
import assert from "node:assert/strict";
import { analyzeGame, fillLines, reviewMove, spotBlunder } from "../js/analyze.mjs";

const game = (o) => ({ id: "g", startedAt: "", moves: [], assist: false, result: "lose", by: "resign", evals: [], drops: null, ...o });
function fakeEngine(failAt = Infinity) {
  const seen = [];
  return {
    seen,
    async search(moves) {
      if (seen.length >= failAt) throw new Error("止まった");
      seen.push(moves.length);
      return { best: "x", lines: [{ score: { cp: 0 }, pv: Array(20).fill("7g7f") }] };
    },
  };
}
const three = ["7g7f", "3c3d", "2g2f"];

test("途中から再開する", async () => {
  const e = fakeEngine(), steps = [];
  const done = { score: { cp: 0 }, pv: [] };
  const g = game({ moves: three, evals: [done, done] });
  await analyzeGame(g, e, (...s) => steps.push(s));
  assert.deepEqual(e.seen, [2, 3]);
  assert.deepEqual(steps, [[3, 4], [4, 4]]);
  assert.deepEqual(g.drops, []);
  assert.ok(g.evals.every((x) => x.pv.length === 0));
});
test("0手の投了でも終わる", async () => {
  const g = game();
  await analyzeGame(g, fakeEngine(), () => {});
  assert.deepEqual(g.drops, []);
});
test("途中で例外が出ても、そこまでの evals は残る", async () => {
  const g = game({ moves: three });
  await assert.rejects(analyzeGame(g, fakeEngine(2), () => {}));
  assert.equal(g.evals.length, 2);
  assert.equal(g.drops, null);
});
test("詰んで終わった局面は探索しない", async () => {
  const win = "8g8f 3c3d 4i5h 2b7g 8i7g 7a6b B*2d 2c2d 5i4i B*3h 2h3h 8b9b B*4b 5a5b 4b5a+ 6a5a 1i1h B*9h 5h5i 1c1d 7i6h 4a3b 8f8e 9h7f 2g2f 2d2e 3h4h 7f6g 6h6g 3a4b B*6a 5a6a 5i5h B*1f 1g1f 8c8d B*4a 5b4a 4h2h 1d1e 8h7i B*3h 2h3h 7c7d B*5b 4a5a 7i6h 6a7b 5b4a+ 5a6a 4a5b 6a7a 7g6e 2a1c 5b6b 7a8b S*7a 8b8c 6b8d".split(" ");
  const done = { score: { cp: 0 }, pv: [] }, e = fakeEngine();
  const g = game({ moves: win, evals: Array(win.length).fill(done) });
  await analyzeGame(g, e, () => {});
  assert.deepEqual(e.seen, []);
  assert.deepEqual(g.evals.at(-1), { score: { mate: 0, win: false }, pv: [] });
});
test("評価落ちに、代わりの手と、指したあとの手順が残る", async () => {
  const moves = ["7g7f", "3c3d", "8h4d", "2b4d"];
  const e = (cp, ...pv) => ({ score: { cp }, pv });
  const g = game({ moves, evals: [e(0), e(0), e(0, "2g2f", "8c8d"), e(900, "2b4d", "2g2f", "resign"), e(-900)] });
  await analyzeGame(g, fakeEngine(), () => {});
  assert.deepEqual(g.drops.map((d) => [d.best, d.line]), [[["2g2f", "8c8d"], ["2b4d", "2g2f"]]]);
});
test("手順のない前の版の評価落ちは、調べ直して埋める", async () => {
  const engine = { search: async (m) => ({ lines: [{ pv: m.length === 2 ? ["2g2f"] : ["2b4d", "win"] }] }) };
  const d = await fillLines({ moves: ["7g7f", "3c3d", "8h4d"] }, { ply: 2, move: "8h4d", kind: "material" }, engine);
  assert.deepEqual([d.best, d.line], [["2g2f"], ["2b4d"]]);
});

// 局面の手数ごとに答えを決めた相手
const scripted = (byPly) => ({ asked: [], async search(m) { this.asked.push(m.length); return { lines: [byPly[m.length]] }; } });
const blunder = ["7g7f", "3c3d", "8h4d"];
const taken = { score: { cp: 900 }, pv: ["2b4d", "2g2f"] };
test("対局中: 駒をただで取られる手を見つける", async () => {
  const e = scripted({ 2: { score: { cp: 50 }, pv: ["2g2f"] }, 3: taken });
  const d = await spotBlunder(blunder, taken, e);
  assert.deepEqual([d.ply, d.kind, d.best, d.line], [2, "material", ["2g2f"], ["2b4d", "2g2f"]]);
});
test("対局中: あやしくなければ、調べ直さず相手を待たせない", async () => {
  const e = scripted({});
  assert.equal(await spotBlunder(blunder, { score: { cp: 0 }, pv: ["8c8d"] }, e), null);
  assert.deepEqual(e.asked, []);
});
test("対局中: 調べ直して損がなければ何も言わない", async () => {
  const e = scripted({ 2: { score: { cp: 50 }, pv: ["2g2f"] }, 3: { score: { cp: 0 }, pv: ["8c8d"] } });
  assert.equal(await spotBlunder(blunder, taken, e), null);
});
test("今の手の解説: 悪手でなくても、かわりの手と、指したあとの手順を返す", async () => {
  const bad = await reviewMove(blunder, scripted({ 2: { score: { cp: 50 }, pv: ["2g2f"] }, 3: taken }));
  assert.deepEqual([bad.bad, bad.kind, bad.best, bad.line], [true, "material", ["2g2f"], ["2b4d", "2g2f"]]);
  const good = await reviewMove(three, scripted({ 2: { score: { cp: 50 }, pv: ["2g2f"] }, 3: { score: { cp: -40 }, pv: ["8c8d"] } }));
  assert.deepEqual([good.bad, good.ply, good.move, good.best], [false, 2, "2g2f", ["2g2f"]]);
});
