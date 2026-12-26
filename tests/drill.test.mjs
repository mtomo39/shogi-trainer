import test from "node:test";
import assert from "node:assert/strict";
import { addDays, assistFor, isCorrect, localDate, makeDrills, recordAnswer, todaysDrills } from "../js/drill.mjs";

const d = (o) => ({ id: "a", moves: [], key: "k", kind: "material", bestScore: { cp: 0 }, stage: 0, due: "2026-01-31", graduated: false, history: [], ...o });
const ev = (score) => ({ score, pv: [] });

test("正解で1,3,7,14日後に進み、最後に卒業", () => {
  let x = d();
  const days = [];
  for (let i = 0; i < 4; i++) { x = recordAnswer(x, true, x.due); days.push(x.due); }
  assert.deepEqual(days, ["2026-02-01", "2026-02-04", "2026-02-11", "2026-02-25"]);
  assert.equal(x.graduated, false);
  assert.equal(recordAnswer(x, true, x.due).graduated, true);
});
test("遅れて解いたら、解いた日から数える", () =>
  assert.equal(recordAnswer(d(), true, "2026-03-10").due, "2026-03-11"));
test("不正解なら1日後の回に戻る", () => {
  const x = recordAnswer(d({ stage: 3 }), false, "2026-12-31");
  assert.equal(x.stage, 1);
  assert.equal(x.due, "2027-01-01");
  assert.deepEqual(x.history, [{ date: "2026-12-31", correct: false }]);
});
test("1日5問、古い順、答えた分を引く", () => {
  const all = [1, 2, 3, 4, 5, 6, 7].map((i) => d({ id: String(i), due: `2026-01-0${8 - i}` }));
  assert.deepEqual(todaysDrills(all, "2026-01-10").map((x) => x.id), ["7", "6", "5", "4", "3"]);
  const done = d({ id: "z", due: "2026-01-11", history: [{ date: "2026-01-10", correct: false }] });
  assert.equal(todaysDrills([...all, done], "2026-01-10").length, 4);
});
test("明日の分と卒業した分は出さない", () => assert.equal(
  todaysDrills([d({ due: "2026-01-11" }), d({ due: "2026-01-01", graduated: true })], "2026-01-10").length, 0));
test("差100点までは正解", () => {
  assert.equal(isCorrect(d(), ev({ cp: 100 })), true);
  assert.equal(isCorrect(d(), ev({ cp: 101 })), false);
});
test("差が小さくても、3手以内に詰まされる手は不正解", () => assert.equal(
  isCorrect(d({ kind: "mated", bestScore: { cp: -1950 } }), ev({ mate: 3, win: true })), false));
test("詰みの見逃しは、詰ませる手だけ正解", () => {
  const x = d({ kind: "missedMate", bestScore: { mate: 3, win: true } });
  assert.equal(isCorrect(x, ev({ mate: 2, win: false })), true);
  assert.equal(isCorrect(x, ev({ mate: 4, win: false })), false);
  assert.equal(isCorrect(x, ev({ cp: -3000 })), false);
});
test("補助表示の段階", () => assert.deepEqual([0, 1, 2, 3, 4].map(assistFor), [
  { attacks: true, threatened: true }, { attacks: true, threatened: true }, { attacks: false, threatened: true },
  { attacks: false, threatened: false }, { attacks: false, threatened: false }]));
test("深夜0時すぎは新しい日", () => assert.equal(localDate(new Date(2026, 0, 2, 0, 5)), "2026-01-02"));
test("月と年をまたぐ", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
});

const drop = (ply, kind = "material") => ({ ply, move: "x", drop: 500, kind });
const game = (o) => ({ id: "g", moves: ["7g7f", "3c3d", "8h4d", "2b4d"], evals: [0, 1, 2, 3, 4].map((cp) => ev({ cp })), drops: [drop(2)], ...o });
test("悪手を指す直前の局面をドリルにする", () => {
  const [x] = makeDrills(game(), [], "2026-01-01");
  assert.deepEqual(x.moves, ["7g7f", "3c3d"]);
  assert.deepEqual(x.bestScore, { cp: 2 });
  assert.equal(x.due, "2026-01-01");
  assert.equal(x.stage, 0);
  assert.equal(x.kind, "material");
});
test("同じ局面のドリルは増やさない", () => {
  const [x] = makeDrills(game(), [], "2026-01-01");
  assert.deepEqual(makeDrills(game({ id: "h" }), [{ ...x, graduated: true }], "2026-01-02"), []);
  const loop = ["2h3h", "8b7b", "3h2h", "7b8b", "2h3h"];
  const twice = game({ moves: loop, evals: Array(6).fill(ev({ cp: 0 })), drops: [drop(0), drop(4)] });
  assert.equal(makeDrills(twice, [], "2026-01-01").length, 1);
});
