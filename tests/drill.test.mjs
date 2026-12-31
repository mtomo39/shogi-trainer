import test from "node:test";
import assert from "node:assert/strict";
import { addDays, assistFor, clue, gradeMove, isCorrect, localDate, makeDrills, recordAnswer, todaysDrills, wrongKind } from "../js/drill.mjs";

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

// 1手に絞った探索の最善手と、候補を並べた探索。top を省けば同じ手にする
const study = (a, top = a[0]) => { const f = ([move, score]) => ({ pv: [move], score }); return { top: f(top), lines: a.map(f) }; };
function engineSaying(score) {
  const e = { calls: [], async search(moves) { e.calls.push(moves); return { best: "x", lines: [{ score, pv: ["2b4d"] }] }; } };
  return e;
}
test("最善手は、保存した評価とずれていても正解", async () => {
  const e = engineSaying({ cp: 900 });
  const r = await gradeMove(e, d({ bestScore: { cp: 828 } }), study([["2g2f", { cp: 500 }]]), "2g2f");
  assert.equal(r.correct, true);
  assert.equal(e.calls.length, 0);
});
test("同じ探索の中で最善手との差が100点以内なら正解", async () => {
  const l = study([["2g2f", { cp: 500 }], ["9g9f", { cp: 400 }]]);
  assert.equal((await gradeMove(engineSaying({ cp: 900 }), d(), l, "9g9f")).correct, true);
});
test("差が大きければ、指したあとを調べ直して決める", async () => {
  const l = study([["2g2f", { cp: 500 }], ["9g9f", { cp: 200 }]]);
  const e = engineSaying({ cp: 700 });
  const r = await gradeMove(e, d({ moves: ["7g7f", "3c3d"] }), l, "9g9f");
  assert.equal(r.correct, false);
  assert.deepEqual(e.calls, [["7g7f", "3c3d", "9g9f"]]);
  assert.deepEqual(r.after.pv, ["2b4d"]);
  assert.equal((await gradeMove(engineSaying({ cp: -450 }), d(), l, "9g9f")).correct, true);
  assert.equal((await gradeMove(engineSaying({ cp: -450 }), d(), l, "1g1f")).correct, true);
});
test("詰みの見逃しは、別の3手詰でも正解。長い詰みは不正解", async () => {
  const x = d({ kind: "missedMate", bestScore: { mate: 1, win: true } });
  const l = study([["G*5b", { mate: 1, win: true }], ["G*4b", { mate: 3, win: true }], ["G*6b", { mate: 5, win: true }]]);
  const e = engineSaying({ mate: 4, win: false });
  assert.equal((await gradeMove(e, x, l, "G*4b")).correct, true);
  assert.equal((await gradeMove(e, x, l, "G*6b")).correct, false);
});
test("3手以内に詰まされる手は、差が小さくても不正解", async () => {
  const l = study([["2g2f", { cp: -1950 }], ["9g9f", { mate: 4, win: false }]]);
  assert.equal((await gradeMove(engineSaying({ mate: 3, win: true }), d(), l, "9g9f")).correct, false);
});
test("絞って読んだ最善手は、並べた候補になくても正解", async () => {
  const s = study([["2g2f", { cp: 500 }]], ["P*3b", { cp: 300 }]);
  const e = engineSaying({ cp: 900 });
  assert.equal((await gradeMove(e, d(), s, "P*3b")).correct, true);
  assert.equal(e.calls.length, 0);
});
test("2つの探索のどちらかと比べて差が小さければ正解", async () => {
  const s = study([["2g2f", { cp: 500 }]], ["P*3b", { cp: 300 }]);
  assert.equal((await gradeMove(engineSaying({ cp: -210 }), d(), s, "1g1f")).correct, true);
  assert.equal((await gradeMove(engineSaying({ cp: -190 }), d(), s, "1g1f")).correct, false);
});

test("間違えた後の手がかりは、見る順番のどれかを言い、答えの手は言わない", () => {
  const at = (moves, usi, score = { cp: 0 }) => clue(moves.split(" ").filter(Boolean), { score, pv: [usi] });
  const horse = "7g7f 3c3d 8h2b+ 5a6b"; // 2二の馬が、3一の銀にねらわれている
  const free = "7g7f 3c3d" + " 2h3h 8b7b 3h2h 7b8b".repeat(4) + " 2g2f 2b8h+"; // 8八の馬を7九の銀で取れる
  assert.match(at(free, "7i8h").text, /見る所4：得して取れる駒は？/);
  const save = at(horse, "2b3c");
  assert.match(save.text, /見る所3：取られそうな駒は？/);
  assert.equal(save.marks["2b"], "pick");
  // 駒を打って守る手も「取られそうな駒」
  assert.match(at("4i3h 3c3d 6i7h 2b7g 5i6i 3a2b 8h7g 4a3b 7g2b 3b3c", "S*3a").text, /見る所3/);
  // 王手ではない手から詰むときは「王手」と言わない
  assert.doesNotMatch(at("7g7f 3c3d", "1g1f", { mate: 7, win: true }).text, /王手/);
  assert.match(at("7g7f 3c3d", "8h2b+").text, /見る所5/); // 同じ点の交換は「得して取る」にしない
  assert.match(at("7g7f 3c3d", "1g1f").text, /当てはまらない.*歩/s);
  assert.match(at("7g7f 3c3d", "1g1f", { mate: 7, win: true }).text, /見る所1/);
  assert.match(at("5g5f 4a3b 7i7h 3c3d 6i5h 2b7g 5h6h 1a1b 5i5h 8b9b 4g4f 7g8h+ 6h5g 8h7h 2h4h B*2e", "5h6i").text, /見る所2：自分の玉は、危ない？/);
  assert.doesNotMatch(save.text, /3三/);
});
test("駒を取られない手順は、駒を損する手として説明しない", () => {
  const x = d({ moves: ["7g7f", "3c3d"] }), after = ev({ cp: 500 });
  assert.equal(wrongKind(x, ["1g1f", "8c8d"], after), null);
  assert.equal(wrongKind(x, ["8h4d", "2b4d"], after), "material");
  assert.equal(wrongKind(x, ["1g1f"], ev({ mate: 3, win: true })), "mated");
  assert.equal(wrongKind(d({ ...x, kind: "mated" }), ["1g1f"], after), null);
});
