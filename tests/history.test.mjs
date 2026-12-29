import { understand } from "../js/understand.mjs";
import { Store } from "../js/store.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { gameRow, practiceRow, practiceSteps } from "../js/history.mjs";

const at = (d, h = 12) => new Date(2026, 11, d, h).toISOString();
const game = (over) => ({ id: "g", startedAt: at(28), level: 2, result: "lose", moves: [], drops: [], ...over });
const drop = (ply, kind = "material") => ({ ply, move: "7g7f", drop: 400, kind });
const run = (over) => ({ id: "p", startedAt: at(28), stage: 3, foe: "solid", retry: false, moves: ["7g7f", "3c3d", "2g2f"], stops: [], result: "dragon", ...over });

test("対局の1行", () => {
  assert.deepEqual(gameRow(game({ drops: [drop(0), drop(2), drop(4)] })), { title: "12月28日　負け　レベル2", note: "悪かった手 3つ" });
  assert.deepEqual(gameRow(game({ result: "win", level: undefined })), { title: "12月28日　勝ち", note: "悪かった手はありません" });
  assert.deepEqual(gameRow(game({ result: "draw", drops: null })), { title: "12月28日　引き分け　レベル2", note: "解析がまだです" });
});
test("日付は端末の時間帯で出し、わからなければ出さない", () => {
  for (const h of [0, 23]) assert.match(gameRow(game({ startedAt: at(1, h) })).title, /^12月1日　/);
  assert.equal(gameRow(game({ startedAt: "" })).title, "負け　レベル2");
});
test("戦法の練習の1行", () => {
  assert.match(practiceRow(run({ tactic: "migi", result: "file4" })).title, /右四間飛車　段階3　成功$/);
  assert.deepEqual(practiceRow(run({ stops: [{ ply: 2, move: "8h3c+" }] })), { title: "12月28日　棒銀　段階3　成功", note: "止められた手 1つ" });
  for (const result of ["dragon", "gain", "file3", "mate"]) assert.match(practiceRow(run({ result })).title, /成功$/);
  for (const result of ["limit", "lose", "draw"]) assert.match(practiceRow(run({ result })).title, /まだ成功していない$/);
  assert.deepEqual(practiceRow(run({ stage: 7, result: null })), { title: "12月28日　棒銀　確認　途中でやめた", note: "止められた手はありません" });
});
test("練習を1手ずつ見せ、止められた手は指した場面に赤く挟む", () => {
  const steps = practiceSteps(run({ stops: [{ ply: 2, move: "8h3c+" }, { ply: 2, move: "8h7g" }] }));
  assert.deepEqual(steps.map((s) => s.moves), [["7g7f"], ["7g7f", "3c3d"], ["7g7f", "3c3d", "8h3c+"], ["7g7f", "3c3d", "8h7g"], ["7g7f", "3c3d", "2g2f"]]);
  assert.deepEqual(steps.map((s) => s.marks), [undefined, undefined, { "3c": "missed" }, { "7g": "missed" }, undefined]);
  assert.match(steps[2].text, /この手は止められました/);
  assert.match(steps[4].text, /指し直して、.*2七の歩を2六/);
  assert.doesNotMatch(steps[1].text, /指し直して/);
});
test("成功の続きは、始まりの盤から見せる", () => {
  const p = run({ tactic: "follow", stage: 2, from: 2, moves: ["2g2f", "8c8d", "2f2e", "8d8e"], stops: [{ ply: 2, move: "2h3h" }], result: "limit" });
  assert.match(practiceRow(p).title, /成功の続き　段階2　まだ勝ちきっていない$/);
  assert.match(practiceRow({ ...p, result: "mate" }).title, /勝ち$/);
  const steps = practiceSteps(p);
  assert.deepEqual(steps.map((s) => s.moves.length), [3, 3, 4]);
});
test("止められたままやめた回も、最後まで見られる", () => {
  const steps = practiceSteps(run({ moves: ["7g7f", "3c3d"], stops: [{ ply: 2, move: "8h3c+" }], result: null }));
  assert.equal(steps.length, 3);
  assert.deepEqual(steps[2].marks, { "3c": "missed" });
  assert.equal(practiceSteps(run({ moves: [], stops: [{ ply: 0, move: "2h3h" }], result: null })).length, 1);
});
test("どの文も4行以内（1行25字）", () => {
  for (const { text } of practiceSteps(run({ stops: [{ ply: 2, move: "8h3c+" }] }))) {
    assert.ok(text.split("\n").reduce((n, l) => n + Math.ceil(l.length / 25), 0) <= 4, text);
  }
});

test("知らない戦法の回があっても、一覧と判定は止まらない（前の版に戻したとき）", () => {
  const run = { id: "p", tactic: "later", startedAt: "2026-12-29T00:00:00.000Z", stage: 1, foe: "open", retry: false, moves: ["7g7f"], stops: [], result: null };
  assert.doesNotMatch(JSON.stringify([practiceRow(run), practiceSteps(run)]), /undefined|null/);
  const state = new Store({ getItem: () => null, setItem() {} }).state;
  understand({ ...state, practices: [run], quizzes: [{ id: "q", startedAt: run.startedAt, topic: "later", count: 5, right: 5 }] });
});
