import test from "node:test";
import assert from "node:assert/strict";
import { BOGIN } from "../js/bogin.mjs";
import { legalMoves, positionFrom } from "../js/rules.mjs";
import { INTRO, isRight, makeSwitch, pathSteps, SHAPES, why } from "../js/switch.mjs";
import { silverPaths } from "../js/bogin.mjs";
import { guards, nextGoal } from "../js/tactic.mjs";

const split = (text) => text.split(" ");
const paths = (text) => silverPaths(positionFrom(split(text)));
const BOTH = "2g2f 5c5d 2f2e 3a4b 6i7h 6a5b 3i3h 4a3b 3h2g 9c9d 2g2f 7a6b", ONE = "2g2f 3c3d 2f2e 4c4d 6i7h 4a3b 3i3h 5c5d 3h2g 3a4b 2g2f 4b4c";
const NONE = "2g2f 4a3b 2f2e 1c1d 6i7h 5c5d 3i3h 3a4b 3h2g 3c3d 2g2f 9c9d";

test("銀が次に行っても取られないマスを、盤から決める", () => {
  assert.deepEqual([BOTH, ONE, NONE].map(paths), [["1e", "3e"], ["1e"], []]);
});
test("銀が2六にいるとき、どちらも取られるなら3筋、どちらかへ行けるなら2筋", () => {
  const goal = (text) => nextGoal(BOGIN, positionFrom(split(text)));
  assert.deepEqual([BOTH, ONE, NONE].map(goal), ["file2", "file2", "file3"]);
  assert.equal(goal(`${NONE} 3g3f 8c8d`), "file3"); // 変えたあとも、3筋のまま
  assert.equal(goal(`${NONE} 3g3f 8c8d 3f3e 8d8e`), "file3");
});
test("用意した形は、全部の決まりに合い、自分の番で、重ならない", () => {
  assert.ok(SHAPES.keep.length >= 10 && SHAPES.change.length >= 10);
  const all = [...SHAPES.keep, ...SHAPES.change], boards = new Set();
  for (const text of all) {
    const pos = positionFrom(split(text));
    boards.add(pos.getSFEN(1));
    assert.ok(["2f1e", "2f3e", "3g3f"].every((m) => legalMoves(pos).includes(m)), text);
    assert.ok(guards(pos, "2c").length > 0, text); // 飛車だけで入れる形は、銀の話ではない
  }
  assert.equal(boards.size, all.length);
  for (const text of SHAPES.keep) for (const s of paths(text)) assert.deepEqual(guards(positionFrom(split(text)), s), [], text); // 「来られる駒はない」と言える
  assert.ok(SHAPES.keep.every((t) => paths(t).length > 0));
  assert.ok(SHAPES.change.every((t) => paths(t).length === 0));
  assert.ok(SHAPES.keep.filter((t) => paths(t).length === 1).length >= 6, "片方だけ行ける形が少ない");
});
test("5問で、続けると変えるがどちらも2問以上。同じ形は出ない", () => {
  for (let i = 0; i < 50; i++) {
    const list = makeSwitch(), change = list.filter((q) => q.safe.length === 0).length;
    assert.equal(list.length, 5);
    assert.ok(change === 2 || change === 3);
    assert.equal(new Set(list.map((q) => q.moves.join())).size, 5);
  }
});
test("両方行ける形ではどちらも正解。どちらも取られる形では「どちらも取られる」だけが正解", () => {
  const right = (text) => ["1e", "3e", null].map((s) => isRight({ safe: paths(text) }, s));
  assert.deepEqual([BOTH, ONE, NONE].map(right), [[true, true, false], [true, false, false], [false, false, true]]);
});

const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0);
const readable = (steps) => {
  assert.ok(steps.length > 0);
  for (const { moves, text } of steps) {
    positionFrom(moves);
    assert.ok(rows(text) <= 4, text);
    assert.doesNotMatch(text, /[a-z]|null|undefined|NaN/i);
  }
};
test("間違えたときと正解のあとの説明は、指せる手だけで、1画面4行に収まる", () => {
  for (const text of [...SHAPES.keep, ...SHAPES.change]) {
    const moves = split(text), safe = paths(text), q = { moves, safe };
    for (const s of ["1e", "3e"]) {
      const steps = pathSteps(moves, s);
      readable(steps);
      assert.equal(steps.some((x) => x.moves.length === moves.length + 2), !safe.includes(s), "取られるときだけ、取る手を見せる");
    }
    readable(why(q, safe[0] ?? null));
  }
  readable(INTRO);
});
test("取られる理由は、取りに来る駒の名前と動き方で言う", () => {
  const steps = pathSteps(split(NONE), "3e");
  assert.match(steps[0].text, /3四の歩/);
  assert.equal(steps[0].marks["3d"], "missed");
  assert.equal(steps[1].moves.at(-1), "3d3e");
});
test("正解のあとは、続けるか変えるかと、次の1手を見せる", () => {
  assert.equal(why({ moves: split(ONE), safe: ["1e"] }, "1e").at(-1).moves.at(-1), "2f1e");
  const change = why({ moves: split(NONE), safe: [] }, null);
  assert.equal(change.at(-1).moves.at(-1), "3g3f");
  assert.match(change.at(-1).text, /変えます/);
});
