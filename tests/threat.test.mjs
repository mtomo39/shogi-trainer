import { test } from "node:test";
import assert from "node:assert/strict";
import { DANGER, SAFE } from "../js/king-boards.mjs";
import { legalMoves, mateIn1, mateIn3, passed, positionFrom } from "../js/rules.mjs";
import { foresee, makeThreats, nearest, ownThreats } from "../js/threat.mjs";

const at = (moves) => positionFrom(moves.split(" "));
const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0);
const LOST = "2g2f 3c3d 3i4h 8c8d 5i5h 8d8e 2h1h 8e8f 8g8f 8b8f 9g9f 8f8d 8i9g P*8g 1g1f 8g8h+ P*8e 8h7i 2i1g 7i6i 5h6i 2b7g+ 9i9h G*6h".split(" ");

test("詰めろの盤は、1手では詰まず、休むと3手で詰まされ、受ける手がある。もう一方は、休んでも3手では詰まない", () => {
  for (const { moves, line, save } of DANGER) {
    const pos = at(moves), foe = passed(pos);
    assert.ok(pos.color === "black" && !pos.checked);
    assert.equal(mateIn1(foe), null);
    for (const m of line.split(" ")) foe.doMove(foe.createMoveByUSI(m));
    assert.equal(legalMoves(foe).length, 0, moves);
    assert.ok(mateIn3(passed(pos)));
    assert.equal(mateIn3(at(`${moves} ${save}`)), null, save);
  }
  for (const { moves } of SAFE) { assert.equal(at(moves).checked, false); assert.equal(mateIn3(passed(at(moves))), null, moves); }
});
test("相手が続けて指す手順と、大丈夫な盤の王手を見せる。文は4行に収まる", () => {
  for (const { moves, line } of DANGER) {
    const steps = foresee(at(moves), line.split(" "));
    assert.equal(steps.length, 3);
    assert.match(steps[2].text, /詰みです/);
    for (const { text } of steps) assert.ok(rows(text) <= 4, text);
  }
  for (const { moves } of SAFE) {
    const { text } = nearest(at(moves));
    assert.ok(rows(text) <= 4, text);
    assert.doesNotMatch(text, /undefined|null|これは、。/);
  }
});
test("詰まされた自分の対局から、受けのあった詰めろの盤を1つ入れる", () => {
  const evals = Array(LOST.length + 1).fill({ score: { cp: -500 } }), game = { moves: LOST, evals, drops: [], result: "lose", by: "mate" };
  assert.deepEqual(ownThreats([game]).map((q) => [q.moves.length, q.line.length]), [[22, 1]]);
  assert.deepEqual(ownThreats([{ ...game, by: "resign" }, { ...game, result: "win" }, { ...game, drops: null },
    { ...game, evals: evals.map(() => ({ score: { mate: 3, win: false } })) }]), []);
  const list = makeThreats([game]);
  assert.deepEqual([list.length, list.filter((q) => q.own).length, list.filter((q) => q.line).length], [5, 1, 3]);
  assert.deepEqual([makeThreats([]).length, makeThreats([]).filter((q) => q.line).length], [5, 3]);
});
