import test from "node:test";
import assert from "node:assert/strict";
import { BOGIN } from "../js/bogin.mjs";
import { makeHint, purpose, sideText } from "../js/hint.mjs";
import { legalMoves, positionFrom } from "../js/rules.mjs";

const split = (text) => text.split(" ").filter(Boolean);
const line = (usi, cp = 0) => ({ score: { cp }, pv: [usi] });
const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0);

test("ヒントは3段。指す手は、最後の段まで言わない", () => {
  const { steps, move } = makeHint(split("7g7f 3c3d 2g2f 2b8h+"), [line("7i8h", 900), line("9g9f", -900)]);
  assert.equal(move, "7i8h");
  assert.equal(steps.length, 3);
  assert.match(steps[0].text, /今は、あなたが有利です/);
  assert.doesNotMatch(steps[0].text + steps[1].text, /8八に動か/);
  assert.deepEqual(steps[1].marks, { "7i": "asked" });
  assert.match(steps[2].text, /7九の銀で、相手の8八の馬を取ります.*レベルに数えません/s);
  assert.deepEqual(steps[2].marks, { "7i": "asked", "8h": "hit" });
});
test("急ぐことがないときも、何のための手かを言う", () => {
  const { goal, steps } = makeHint([], [line("7g7f"), line("2g2f")]);
  assert.equal(goal, "other");
  assert.match(steps[0].text, /急いで取る駒も、守る駒もありません.*飛車や角が動ける場所を、広げます/s);
});
test("序盤の戦法の案内があれば、その目標に合わせる", () => {
  const { steps, move } = makeHint([], [line("7g7f"), line("2g2f")], { tactic: BOGIN, goal: BOGIN.nextGoal(positionFrom([])), move: "2g2f" });
  assert.equal(move, "2g2f");
  assert.match(steps[0].text, /次の目標：/);
});
test("攻める手は、いちばん良い手とほぼ同じ評価のときだけすすめる", () => {
  const moves = split("2g2f 8c8d 2f2e 4a3b 6i7h 8d8e 3i3h 7a6b"), attack = "2e2d";
  assert.equal(makeHint(moves, [line("3h2g", 200), line(attack, 0)]).move, "3h2g");
});
test("手の目的は、盤で確かめられることを言う", () => {
  assert.equal(purpose(positionFrom([]), "7g7f"), "飛車や角が動ける場所を、広げます。");
  assert.equal(purpose(positionFrom(split("7g7f 3c3d")), "8h2b+"), "相手の角を取ります。");
  assert.equal(purpose(positionFrom([]), "5i6h"), "玉の場所を変えて、守りを整えます。");
});
test("形勢を一言で言う", () => {
  assert.match(sideText({ cp: 3000 }), /あなたが大きく有利/);
  assert.match(sideText({ cp: 0 }), /大きな差はありません/);
  assert.match(sideText({ mate: 3, win: false }), /相手が大きく有利/);
});
test("どんな盤でも止まらず、4行ほどに収まる", () => {
  let seed = 5;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const moves = [];
  for (let i = 0; i < 100; i++) {
    const legal = legalMoves(positionFrom(moves));
    if (legal.length === 0) break;
    if (i % 2 === 0) for (const { text } of makeHint(moves, [line(legal[Math.floor(random() * legal.length)])]).steps) {
      assert.ok(rows(text) <= 5, text);
      assert.doesNotMatch(text, /undefined|null|NaN/);
    }
    moves.push(legal[Math.floor(random() * legal.length)]);
  }
});
