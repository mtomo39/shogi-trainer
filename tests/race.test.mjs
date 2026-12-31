import { test } from "node:test";
import assert from "node:assert/strict";
import { ATTACK, GUARD, MATE } from "../js/race-boards.mjs";
import { compare, makeRaces, ownRaces, raceVerdict, threatens, winsBy } from "../js/race.mjs";
import { legalMoves, mateIn3, positionFrom } from "../js/rules.mjs";

const at = ({ moves }) => positionFrom(moves.split(" "));

test("用意した盤は、することの答えがはっきりしている", () => {
  for (const [plan, list] of [["mate", MATE], ["guard", GUARD], ["attack", ATTACK]]) {
    assert.ok(list.length >= 6, plan);
    for (const q of list) {
      const pos = at(q);
      assert.ok(pos.color === "black" && !pos.checked);
      assert.equal(compare(pos).plan, plan, q.moves);
    }
  }
  assert.ok(MATE.filter((q) => compare(at(q)).danger).length >= 3); // 先に詰まされそうでも、詰ませば勝ちの盤
});
test("詰ます手だけを認める。答えの手順は、相手のどの受けでも詰む", () => {
  for (const q of MATE) {
    const pos = at(q), { win } = compare(pos);
    assert.equal(win.length, 3);
    assert.ok(winsBy(pos, win[0]));
    assert.ok(legalMoves(pos).some((m) => !winsBy(pos, m)));
  }
});
test("攻める盤の答えは詰めろをかけ、受ける盤の答えは詰まされない", () => {
  for (const q of ATTACK) assert.ok(threatens(at(q), q.move), q.move);
  for (const q of GUARD) assert.equal(mateIn3(positionFrom([...q.moves.split(" "), q.save])), null);
});
test("自分の盤は、詰みをのがした手と、詰めろを受けなかった手から選ぶ", () => {
  const game = (q, move, kind) => { const moves = q.moves.split(" "); return { moves, drops: [{ ply: moves.length, move, kind }] }; };
  const quiet = (q) => legalMoves(at(q)).find((m) => !winsBy(at(q), m));
  assert.equal(ownRaces([game(MATE[0], quiet(MATE[0]), "missedMate")])[0].plan, "mate");
  assert.equal(ownRaces([game(GUARD[0], quiet(GUARD[0]), "mated")])[0].plan, "guard");
  assert.deepEqual(ownRaces([game(MATE[0], quiet(MATE[0]), "material"), game(ATTACK[0], quiet(ATTACK[0]), "mated"), { moves: [], drops: null }]), []);
  const list = makeRaces([game(GUARD[0], quiet(GUARD[0]), "mated")]);
  assert.deepEqual([list.length, list.filter((q) => q.own).length, list.filter((q) => q.plan === "guard").length], [5, 1, 2]);
  assert.deepEqual(["mate", "guard", "attack"].map((p) => makeRaces([]).filter((q) => q.plan === p).length), [2, 2, 1]);
});
test("終わりの見立ては、選びまちがえた種類ごとに言う", () => {
  assert.match(raceVerdict([])[0], /5つとも/);
  const said = raceVerdict([{ plan: "guard", picked: "attack" }, { plan: "guard", picked: "mate" }, { plan: "mate", picked: "guard" }]);
  assert.equal(said.length, 2);
  assert.match(said[1], /2回、受けずに/);
});
