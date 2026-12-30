import { test } from "node:test";
import assert from "node:assert/strict";
import { mateIn1, mateNext, positionFrom } from "../js/rules.mjs";
import { DANGER, foresee, makeThreats, ownThreats, SAFE, savers } from "../js/threat.mjs";
import { Position } from "../vendor/tsshogi/position.mjs";

const at = (sfen) => Position.newBySFEN(sfen);
const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0);
const LOST = "2g2f 3c3d 3i4h 8c8d 5i5h 8d8e 2h1h 8e8f 8g8f 8b8f 9g9f 8f8d 8i9g P*8g 1g1f 8g8h+ P*8e 8h7i 2i1g 7i6i 5h6i 2b7g+ 9i9h G*6h".split(" ");

test("詰めろの盤は、次に詰まされ、受ける手がある。もう一方は、次の1手では詰まない", () => {
  for (const sfen of DANGER) {
    const pos = at(sfen);
    assert.equal(pos.color, "black");
    assert.ok(mateNext(pos), sfen);
    assert.ok(savers(pos).length >= 2, sfen);
  }
  for (const sfen of SAFE) { assert.equal(at(sfen).checked, false); assert.equal(mateNext(at(sfen)), null, sfen); }
});
test("相手が続けて指した盤を見せる。文は4行に収まる", () => {
  for (const [list, mated] of [[DANGER, true], [SAFE, false]]) for (const sfen of list) {
    const seen = foresee(at(sfen));
    assert.equal(seen.mated, mated);
    assert.ok(rows(seen.text) <= 4, seen.text);
    assert.doesNotMatch(seen.text, /undefined|null|これは、。/);
  }
});
test("受けの答えは、指しても次に詰まされない", () => {
  for (const sfen of DANGER) {
    const pos = at(sfen);
    pos.doMove(pos.createMoveByUSI(savers(pos)[0]));
    assert.equal(mateIn1(pos), null);
  }
});
test("詰まされた自分の対局から、詰めろだった盤を1つ入れる", () => {
  const game = { moves: LOST, result: "lose", by: "mate" };
  assert.deepEqual(ownThreats([game]).map((q) => q.sfen), [positionFrom(LOST.slice(0, 22)).getSFEN(1)]);
  assert.deepEqual(ownThreats([{ ...game, by: "resign" }, { ...game, result: "win" }]), []);
  const list = makeThreats([game]);
  assert.deepEqual([list.length, list.filter((q) => q.own).length, list.filter((q) => mateNext(q.pos)).length], [5, 1, 3]);
  assert.deepEqual([makeThreats([]).length, makeThreats([]).filter((q) => mateNext(q.pos)).length], [5, 3]);
});
