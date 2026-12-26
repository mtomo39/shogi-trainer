import test from "node:test";
import assert from "node:assert/strict";
import { achieved, GOALS, nextGoal, threats } from "../js/bogin.mjs";
import { balance, positionFrom } from "../js/rules.mjs";

const split = (text) => text.split(" ").filter(Boolean);
const goal = (text) => nextGoal(positionFrom(split(text)));

test("目標は、盤だけから上の順に決まる", () => {
  assert.equal(goal(""), "pawn");
  assert.equal(goal("2g2f 8c8d"), "pawn");
  assert.equal(goal("2g2f 8c8d 2f2e 7c7d"), "rook");
  assert.equal(goal("2g2f 8c8d 2f2e 4a3b"), "gold");
  assert.equal(goal("2g2f 8c8d 2f2e 4a3b 6i7h 8d8e"), "silver");
  assert.equal(goal("2g2f 8c8d 2f2e 4a3b 6i7h 8d8e 3i3h 7a6b 3h2g 5c5d 2g2f 6a5b"), "file2");
  assert.equal(goal("2g2f 3c3d 2f2e 2b3c 6i7h 3a2b 3i3h 4a3b 3h2g 8c8d 2g2f 5c5d"), "file3");
});
test("手の順番が違っても、同じ盤なら同じ目標", () => {
  assert.equal(goal("6i7h 4a3b 2g2f 8c8d 2f2e 8d8e"), "silver");
});
test("8六に相手の歩が来たら、先に受ける", () => {
  assert.equal(goal("2g2f 8c8d 2f2e 8d8e 3i3h 8e8f"), "defend");
});
test("王手されたら先に受け、玉のマスを示す", () => {
  const checked = split("7g7f 3c3d 5g5f 2b8h+ 7i8h B*7g");
  assert.equal(goal(checked.join(" ")), "defend");
  assert.deepEqual(threats(positionFrom(checked)), ["5i"]);
});
test("飛車が成って残れば成功", () => {
  const m = split("2g2f 8c8d 2f2e 7c7d 2e2d 2c2d 2h2d 1c1d 2d2c+ 8d8e");
  assert.equal(achieved(m, "open"), "dragon");
  assert.equal(achieved(m.slice(0, 8), "open"), null);
});
test("駒を3点以上得したら成功。取り返される形なら、まだ決めない", () => {
  const m = split("7g7f 3c3d 2g2f 4a3b 8h2b+");
  assert.equal(achieved([...m, "8c8d", "2b8h", "8d8e"], "gold"), "gain"); // 角を取って、馬を引いた
  assert.equal(achieved([...m, "3a2b"], "gold"), null);
});
test("3筋の攻めは、正しく守る相手のときだけ成功にする", () => {
  const m = split("2g2f 3c3d 2f2e 2b3c 6i7h 3a2b 3i3h 4a3b 3h2g 8c8d 2g2f 5c5d 3g3f 7a6b 3f3e 7c7d 3e3d 3c4b");
  assert.equal(achieved(m, "solid"), "file3");
  assert.equal(achieved(m, "gold"), null);
  assert.equal(achieved(m.slice(0, 14), "solid"), null);
});
test("駒の点数の差は、初期局面で0、取った駒は2倍で動く", () => {
  assert.equal(balance(positionFrom([])), 0);
  assert.equal(balance(positionFrom(split("2g2f 8c8d 2f2e 7c7d 2e2d 1c1d 2d2c+"))), 2);
});
test("目標の名前と説明に、英字や空の値が出ない", () => {
  for (const [id, { name, why }] of Object.entries(GOALS)) {
    assert.ok(name, id);
    assert.doesNotMatch(name + why, /[a-z]|null|undefined/i, id);
  }
});
