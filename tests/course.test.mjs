import test from "node:test";
import assert from "node:assert/strict";
import { CHECK, finish, newCourse, pickFoe, status } from "../js/course.mjs";

const D = "2026-12-27";
const run = (c, stage, foe, over = {}, day = D) => finish(c, { stage, foe, won: true, stopped: false, ...over }, day);
const at = (over) => ({ ...newCourse(), ...over });
test("段階1から3は、止められても決まれば進む", () => {
  let c = run(newCourse(), 1, "open", { stopped: true });
  c = run(c, 2, "gold"); c = run(c, 3, "solid");
  assert.equal(c.stage, 4);
  assert.equal(run(newCourse(), 1, "open", { won: false }).stage, 1);
});
test("段階4は、3種類とも成功すると進む", () => {
  let c = at({ stage: 4 });
  c = run(c, 4, "gold"); c = run(c, 4, "gold"); c = run(c, 4, "open", { won: false });
  assert.deepEqual(c.done, ["gold"]);
  c = run(c, 4, "open"); c = run(c, 4, "solid", { stopped: true });
  assert.deepEqual([c.stage, c.done], [5, []]);
});
test("段階5は、止められるか負けると0に戻り、3回続くと終わる", () => {
  const two = at({ stage: 5, done: ["open", "gold"] });
  assert.deepEqual(run(two, 5, "solid", { stopped: true }).done, []);
  assert.deepEqual(run(two, 5, "solid", { won: false }).done, []);
  const c = run(two, 5, "solid");
  assert.deepEqual([c.stage, c.done, c.day], [6, [], D]);
});
test("段階6は別の日に1回成功で合格。失敗しても段階5に戻らない", () => {
  const c = at({ stage: 6, day: D });
  assert.equal(status(c, D), "wait");
  assert.equal(status(c, "2026-12-28"), "learn");
  assert.equal(run(c, 6, "open").passed, null);
  assert.equal(run(c, 6, "open", { won: false }, "2026-12-28").stage, 6);
  assert.equal(run(c, 6, "open", {}, "2026-12-28").passed, "2026-12-28");
});
test("合格の7日後に確認が出る。成功で終わり、失敗で段階4", () => {
  const c = at({ stage: 6, day: "2026-12-19", passed: "2026-12-20", words: ["file2"] });
  assert.equal(status(c, "2026-12-26"), "passed");
  assert.equal(status(c, D), "check");
  assert.equal(status(run(c, CHECK, "open"), "2027-02-01"), "passed");
  assert.deepEqual(run(c, CHECK, "open", { stopped: true }), at({ stage: 4, words: ["file2"] }));
});
test("前の段階のやり直しでは、進み具合を変えない", () => {
  const c = at({ stage: 5, done: ["open"] });
  assert.deepEqual(run(c, 2, "gold", { won: false }), c);
  const p = at({ stage: 6, day: "2026-12-19", passed: "2026-12-20" });
  assert.deepEqual(run(p, 6, "gold"), p);
});
test("相手は、段階1から3で決まり、4と5ではまだ成功していない種類", () => {
  assert.deepEqual([1, 2, 3].map((s) => pickFoe(s, [])), ["open", "gold", "solid"]);
  for (const r of [0, 0.5, 0.99]) assert.equal(pickFoe(5, ["open", "solid"], () => r), "gold");
});
test("元の値を書きかえない", () => {
  const c = Object.freeze(at({ stage: 5, done: Object.freeze(["open"]) }));
  run(c, 5, "gold");
  run(c, 5, "gold", { won: false });
});
