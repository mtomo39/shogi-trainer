import test from "node:test";
import assert from "node:assert/strict";
import { spotSlip } from "../js/analyze.mjs";
import { explainStuck, noteSlip } from "../js/stuck.mjs";

const split = (text) => text.split(" ").filter(Boolean);
const line = (usi, cp = 0) => ({ score: { cp }, pv: [usi] });

test("自分の3手のうちに2回、評価落ちを指したら止める。1回や、離れた2回では止めない", () => {
  const one = noteSlip({}, 10);
  assert.equal(one.stop, null);
  assert.deepEqual(noteSlip(one, 12).stop, [10, 12]);
  assert.deepEqual(noteSlip(one, 14).stop, [10, 14]);
  assert.equal(noteSlip(one, 16).stop, null);
});
test("止めたあと、自分の5手のあいだは、続けて止めない", () => {
  let s = noteSlip(noteSlip({}, 10), 12);
  for (const ply of [14, 16, 18, 20]) { s = noteSlip(s, ply); assert.equal(s.stop, null); }
  s = noteSlip(s, 22);
  assert.equal(s.stop, null); // ここから数え直す
  assert.deepEqual(noteSlip(s, 24).stop, [22, 24]);
});

const slip = (moves, move, best = [], reply = []) => ({ ply: moves.length, move, kind: null, drop: 500, best, line: reply });
const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0);
test("取られそうな駒があれば、そこを赤で見せる。かわりの手は言わず、自分でさがしてもらう。どの画面も4行に収まる", () => {
  const moves = split("2g2f 3c3d 7g7f 2b8h+"); // 8八に馬。7九の銀で取れる
  const { goal, steps } = explainStuck(moves, slip(moves, "9g9f"), [line("9g9f", 50), line("7i8h", 0)], [2, 4]);
  assert.equal(goal, "defend");
  assert.match(steps[0].text, /^3手目と5手目は/);
  assert.ok(Object.values(steps[2].marks).length > 0 && Object.values(steps[2].marks).every((m) => m === "missed"));
  assert.deepEqual(steps.at(-1).moves, moves);
  assert.doesNotMatch(steps.map((s) => s.text).join(), /7九の銀/);
  for (const { text } of steps) { assert.ok(rows(text) <= 4, text); assert.doesNotMatch(text, /null|undefined/); }
});
test("自分の手も見る所に合っていたら、見落としたとは言わない", () => {
  const moves = split("2g2f 3c3d 7g7f 2b8h+"), last = (usi, best) => explainStuck(moves, slip(moves, usi), [line(best)], [2, 4]).steps.at(-1).text;
  assert.match(last("7i8h", "2h8h"), /^あなたの手も、これに合っています/);
  assert.match(last("9g9f", "7i8h"), /さがしてみましょう/);
});
test("見る所に当てはまらないときは、今の手がよくない理由を話す。かわりの手は言わない", () => {
  const { goal, steps } = explainStuck([], slip([], "9g9f", ["7g7f"], ["8c8d"]), [line("7g7f")], [0, 2]);
  assert.equal(goal, "other");
  assert.match(steps[2].text, /^見る所に、当てはまるものなし/);
  assert.ok(!steps.some((s) => /かわりに、こう指せました/.test(s.text)));
  assert.match(steps.at(-1).text, /レベルに数えません/);
  for (const { text } of steps) assert.ok(rows(text) <= 4, text);
});

test("駒を取られない手でも、指す前より300点以上下がったら調べ直す", async () => {
  const engine = (scores) => ({ n: 0, async search() { return { lines: [{ score: { cp: scores[this.n++] }, pv: [] }] }; } });
  const reply = { score: { cp: 200 }, pv: [] }, moves = ["7g7f"];
  const bad = engine([400, 200]);
  assert.equal((await spotSlip(moves, reply, bad, { score: { cp: 100 } })).drop, 600);
  const same = engine([400, 200]);
  assert.equal(await spotSlip(moves, reply, same, { score: { cp: 99 } }), null); // 299点なら調べ直さない
  assert.equal(same.n, 0);
  assert.equal(await spotSlip(moves, reply, engine([400, 200])), null); // 指す前がわからない
  assert.equal(await spotSlip(moves, reply, engine([0, 0]), { score: { cp: 400 } }), null); // 調べ直すと、下がっていなかった
});
