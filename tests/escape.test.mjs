import { test } from "node:test";
import assert from "node:assert/strict";
import { checkers, ESCAPES, safe, wayOf } from "../js/escape.mjs";
import { legalMoves } from "../js/rules.mjs";
import { Position } from "../vendor/tsshogi/position.mjs";

const ways = (sfen) => { const pos = Position.newBySFEN(sfen); return new Set(legalMoves(pos).map((m) => wayOf(pos, m))); };

test("王手の受け方: どの問題も王手がかかっていて、言われた受け方で指せる", () => {
  assert.deepEqual(ESCAPES.map((q) => q.way), ["take", "block", "flee"]);
  for (const q of ESCAPES) {
    assert.equal(checkers(Position.newBySFEN(q.sfen)).length, 1, q.way);
    assert.ok(ways(q.sfen).has(q.way), q.way);
  }
});

test("王手の受け方: 手を、取る・間に置く・逃げるに分ける", () => {
  const [take, block, flee] = ESCAPES.map((q) => Position.newBySFEN(q.sfen));
  assert.equal(wayOf(take, "7g3g"), "take");
  assert.equal(wayOf(take, "4i4h"), "block");
  assert.equal(wayOf(take, "5i5h"), "flee");
  assert.equal(wayOf(block, "P*5h"), "block");
  assert.equal(wayOf(flee, "5i5h"), "flee");
  assert.deepEqual([...ways(ESCAPES[2].sfen)], ["flee"]); // 桂の王手は、間に置けない。この盤では取れもしない
});

test("王手の受け方: 答えの手は正解で、ただで取られる歩は正解にしない", () => {
  for (const q of ESCAPES) {
    const pos = Position.newBySFEN(q.sfen);
    assert.ok(legalMoves(pos).includes(q.answer), q.answer);
    assert.equal(wayOf(pos, q.answer), q.way);
    assert.ok(safe(q, q.answer), q.answer);
  }
  const block = ESCAPES[1];
  for (const m of ["P*5c", "P*5d", "P*5g"]) assert.ok(!safe(block, m), m);
  assert.ok(safe(block, "6i5h"));
});
