import test from "node:test";
import assert from "node:assert/strict";
import { nextAim } from "../js/goal.mjs";
import { makeHint, purpose, sideText } from "../js/hint.mjs";
import { legalMoves, positionFrom } from "../js/rules.mjs";

const split = (text) => text.split(" ").filter(Boolean);
const line = (usi, cp = 0) => ({ score: { cp }, pv: [usi] });
const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0);

const hintOf = (moves, lines) => makeHint(moves, nextAim(moves, lines));

test("ヒントは、目標、動かす駒、指す手の3段。指す手は、最後の段まで言わない", () => {
  const steps = hintOf(split("7g7f 3c3d 2g2f 2b8h+"), [line("7i8h", 900), line("9g9f", -900)]);
  assert.equal(steps.length, 3);
  for (const { text } of steps) assert.match(text, /目標：駒を取る/);
  assert.match(steps[0].text, /見る所4/);
  assert.doesNotMatch(steps[0].text + steps[1].text, /8八に動か/);
  assert.deepEqual(steps[1].marks, { "8h": "goal", "7i": "asked" }); // 目標のマスは、盤に残す
  assert.match(steps[2].text, /7九の銀で、相手の8八の馬を取ります/);
  assert.deepEqual(steps[2].marks, { "7i": "asked", "8h": "hit" });
});
test("2段目の青は、動かす駒だけ。持ち駒を打つときも、目標のマスは残す", () => {
  const aim = (move) => ({ move, name: "x", why: "y", how: "z", marks: { "5i": "asked", "5e": "hit" } });
  assert.deepEqual(makeHint([], aim("7g7f"))[1].marks, { "5e": "goal", "7g": "asked" });
  assert.match(makeHint([], aim("7g7f"))[1].text, /点線は目標で/);
  assert.deepEqual(makeHint(split("7g7f 3c3d 8h2b+ 3a2b"), aim("B*5e"))[1].marks, { "5e": "goal" });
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
    if (i % 2 === 0) for (const { text } of hintOf(moves, [line(legal[Math.floor(random() * legal.length)])])) {
      assert.ok(rows(text) <= 5, text);
      assert.doesNotMatch(text, /undefined|null|NaN/);
    }
    moves.push(legal[Math.floor(random() * legal.length)]);
  }
});
