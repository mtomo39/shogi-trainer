import test from "node:test";
import assert from "node:assert/strict";
import { foeMove, judge, openings, pinned, retryFrom } from "../js/nari.mjs";
import { createRound } from "../js/round.mjs";
import { positionFrom } from "../js/rules.mjs";
import { parseImport } from "../js/store.mjs";
import { newCourse } from "../js/course.mjs";

const m = (s) => s.split(" ");
const LINE = (usi) => ({ pv: [usi], score: { cp: 0 } });

test("取られない成り駒を作ったら、その場で勝ち", () => {
  // 角が3三に成る。相手は桂でも金でも取れるので、まだ勝ちではない
  assert.equal(judge(m("7g7f 3c3d 8h3c+")), null);
  assert.equal(judge(m("7g7f 3c3d 8h2b+")), null);
});
test("成った駒を取らなければ、作った側の勝ち。取れば続く", () => {
  assert.deepEqual(judge(m("7g7f 3c3d 8h2b+ 9c9d")), { winner: "black", square: "2b", kind: "ignored" });
  assert.equal(judge(m("7g7f 3c3d 8h2b+ 3a2b")), null);
});
test("相手が取れない所で成ると、その手で勝ち。openings はその手を返す", () => {
  const before = m("2g2f 5a6b 2f2e 6b5b 2e2d 5b6b");
  assert.deepEqual(judge([...before, "2d2c+"]), { winner: "black", square: "2c", kind: "safe" });
  assert.ok(openings(positionFrom(before)).includes("2d2c+"));
  assert.deepEqual(openings(positionFrom([])), []);
});
test("取ると玉が取られる成り駒は、そう分かる", () => {
  const moves = m("5g5f 5a5b 5f5e 9c9d 5e5d 9d9e 2h5h 1c1d 5d5c+");
  assert.equal(pinned(positionFrom(moves), "5c"), true);
  assert.equal(pinned(positionFrom(m("2g2f 5a6b 2f2e 6b5b 2e2d 5b6b 2d2c+")), "2c"), false);
});
test("もう防げない盤には、もどさない", () => {
  const moves = m("6g6f 5a4b 2h4h 6c6d 6f6e 4b5b 3i3h 7a7b 1g1f 6a7a 4g4f 1a1b 6e6d 7b6a 6d6c 4a4b 6c6b+ 7a6b P*6h 5b6c 9i9h 9a9b 8g8f 4b3b 7g7f P*6e 8h3c+ 2a3c 9g9f B*5e 4h5h 5e9i+");
  assert.ok(retryFrom(moves.slice(0, -2)).length < moves.length - 2);
  assert.deepEqual(retryFrom([]), []);
});
test("相手は、取れる成り駒を必ず取る", () => {
  const pos = positionFrom(m("7g7f 3c3d 8h3c+"));
  assert.match(foeMove(pos, [LINE("9c9d")], 1, () => 0), /3c$/);
  assert.equal(foeMove(pos, [LINE("9c9d"), LINE("2b3c")], 5), "2b3c");
});
test("1局の結果は、記録に残せる", () => {
  let kept;
  const round = createRound("nari", (q) => (kept = q));
  round.pose({});
  round.miss({ kind: "ignored", moves: m("7g7f") });
  const state = { version: 1, rev: 0, current: null, games: [], drills: [], causes: [], bogin: newCourse(), migi: newCourse(), practices: [], quizzes: [kept] };
  assert.equal(parseImport(JSON.stringify(state)).quizzes[0].topic, "nari");
});
