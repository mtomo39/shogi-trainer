import test from "node:test";
import assert from "node:assert/strict";
import { foeMove, judge, LIMIT, retryFrom, took } from "../js/file8.mjs";
import { createRound, trendText } from "../js/round.mjs";

// 自分の手を順に指し、相手は決まりどおりに返す。手が尽きたら、8筋に関係のない手を指す
function play(mine) {
  const rest = [...new Set([...mine.split(" "), ..."1g1f 9g9f 3g3f 4g4f 5g5f 3i3h 4i4h 5i5h 1f1e 9f9e".split(" ")])];
  const moves = [];
  while (!judge(moves)) moves.push(moves.length % 2 ? foeMove(moves) : rest.shift());
  return { moves, ...judge(moves) };
}

test("何も守らないと、8筋を破られて負け", () => {
  const { winner, kind, square, moves } = play("1g1f");
  assert.deepEqual([winner, kind, square, took(moves)], ["white", "broken", "8g", false]);
});
test("角を7七へ上がり、来た歩を取れば、守り切って勝ち", () => {
  const r = play("7g7f 8h7g 5g5f 8g8f");
  assert.deepEqual([r.winner, r.kind, r.moves.length], ["black", "held", LIMIT * 2]);
});
test("金を7八へ置き、取り合ったあと8七に歩を打っても勝ち。相手の飛車は下がる", () => {
  const r = play("6i7h 1g1f 9g9f 8g8f P*8g");
  assert.equal(r.winner, "black");
  assert.ok(r.moves.includes("8b8f") && r.moves.includes("8f8b"));
});
test("取っても守る駒がなければ負け", () => {
  const r = play("1g1f 9g9f 3g3f 8g8f");
  assert.deepEqual([r.winner, took(r.moves)], ["white", true]);
});
test("指し直しは、相手が8六へ突く前の盤から。そこから守れる", () => {
  const back = retryFrom(play("1g1f").moves);
  assert.equal(back.length % 2, 0);
  assert.equal(foeMove([...back, "6i7h"]), "8e8f");
  assert.deepEqual(retryFrom([]), []);
});
test("まちがいは、言葉になる", () => {
  const round = createRound("file8", () => {});
  for (let i = 0; i < 2; i++) { round.pose({}); round.miss({ kind: "broken", moves: [] }); }
  assert.match(trendText([round.result()], "file8"), /左側を破られた/);
});
