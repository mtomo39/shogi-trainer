import test from "node:test";
import assert from "node:assert/strict";
import { describe, explain, hint } from "../js/teach.mjs";
import { positionFrom } from "../js/rules.mjs";

const MATE_IN_1 = "2h4h 5c5d 2g2f 6a6b 4h1h 2c2d 5i5h 4c4d 7g7f 8b9b 8h4d 4a3b 6i7h 1c1d 4d6b+ 5a4a".split(" "); // G*5b で詰み
const LOSE_IN_1 = "5g5f 4a3b 7i7h 3c3d 6i5h 2b7g 5h6h 1a1b 5i5h 8b9b 4g4f 7g8h+ 6h5g 8h7h 2h4h B*2e".split(" "); // 5h5i だと 2e6i+ で詰み
const OPEN = ["7g7f", "3c3d"];
const drop = (o) => ({ ply: 2, move: "8h4d", drop: 800, kind: "material", best: ["2g2f"], line: ["2b4d", "2g2f"], ...o });

test("手を、どこの何の駒がどうしたかで言う", () => {
  assert.equal(describe(positionFrom(OPEN), "2g2f"), "あなた：2七の歩を2六に動かす。");
  assert.equal(describe(positionFrom([...OPEN, "8h4d"]), "2b4d"), "相手：2二の角で、あなたの4四の角を取る。");
  assert.equal(describe(positionFrom(OPEN), "8h2b+"), "あなた：8八の角で、相手の2二の角を取って成る。");
  assert.equal(describe(positionFrom([...OPEN, "8h2b+", "3a2b"]), "B*5e"), "あなた：持ち駒の角を5五に打つ。");
  assert.match(describe(positionFrom(["7g7f", "5c5d"]), "8h4d"), /動かす。$/);
  assert.match(describe(positionFrom(["7g7f", "4c4d"]), "8h4d"), /歩を取る。$/);
});
test("駒損: 何を取られたか、原因、かわりの手が出る", () => {
  const e = explain(OPEN, drop());
  assert.equal(e.title, "角をただで取られた");
  assert.deepEqual(e.steps.map((s) => s.moves.length), [3, 4, 2, 3]);
  assert.match(e.steps[0].text, /^3手目/);
  assert.match(e.steps[1].text, /2二の角で、あなたの4四の角を取る.*角をただで取られた/s);
  assert.match(e.steps[2].text, /動かした先/);
  assert.match(e.steps[3].text, /2七の歩を2六に/);
});
test("駒損: 取られそうな駒を放っておいたときは、そう言う", () => {
  const moves = [...OPEN, "8h4d", "9c9d"]; // 4四の角が取られそうなまま
  const e = explain(moves, drop({ ply: 4, move: "9g9f", best: ["4d8h"], line: ["2b4d"] }));
  assert.match(e.steps.map((s) => s.text).join(), /前から取られそうだった/);
});
test("駒損: 取り返せたぶんも言う", () => {
  const e = explain(["7g7f", "3c3d", "2g2f", "8c8d"], drop({ ply: 4, move: "8h4d", line: ["2b4d"], best: ["2f2e"] }));
  assert.equal(e.title, "角をただで取られた");
  const swap = explain([...OPEN, "2g2f", "4c4d"], drop({ ply: 4, move: "8h4d", line: ["2b4d"], best: ["2f2e"] }));
  assert.equal(swap.title, "角を取られた（代わりに取れたのは歩）");
});
test("読み筋に駒損が出てこなくても止まらない", () => {
  const e = explain(OPEN, drop({ move: "2g2f", line: ["8c8d"], best: [] }));
  assert.equal(e.title, "駒を損する手");
  assert.ok(e.steps.every((s) => s.text && positionFrom(s.moves)));
});
test("詰みの見逃しは、詰みの手順を見せる", () => {
  const e = explain(MATE_IN_1, { ply: 16, move: "9g9f", drop: 2000, kind: "missedMate", best: ["G*5b"], line: [] });
  assert.equal(e.title, "詰みを見逃した");
  assert.match(e.steps.map((s) => s.text).join(), /これで相手の玉は詰み/);
});
test("詰まされる手は、最後まで見せる", () => {
  const e = explain(LOSE_IN_1, { ply: 16, move: "5h5i", drop: 2000, kind: "mated", best: ["2g2f"], line: ["2e6i+"] });
  assert.equal(e.title, "玉が詰まされる手");
  assert.match(e.steps.map((s) => s.text).join(), /これであなたの玉は詰み/);
});
test("理由を一言で言えない手は、そう言って手順を見せる", () => {
  const e = explain(OPEN, drop({ kind: null, move: "9g9f", line: ["8c8d"] }));
  assert.equal(e.title, "もっと良い手があった");
  assert.equal(e.steps.length, 4);
});
test("ヒントはレベルが上がるほど減る", () => {
  const drill = { moves: OPEN, kind: "material" };
  assert.match(hint(1, drill, drop()), /角をただで取られた/);
  assert.match(hint(3, drill, drop()), /駒/);
  assert.doesNotMatch(hint(3, drill, drop()), /角/);
  assert.equal(hint(5, drill, drop()), "");
  assert.ok(hint(1, drill, undefined)); // 元の対局がなくても出る
});
