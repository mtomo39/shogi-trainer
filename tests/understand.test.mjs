import test from "node:test";
import assert from "node:assert/strict";
import { newCourse } from "../js/course.mjs";
import { moments } from "../js/diagnose.mjs";
import { changes, nextUp, settle, understand } from "../js/understand.mjs";

const many = (ok, bad = 0) => [...Array(ok).fill(true), ...Array(bad).fill(false)];
const status = (...a) => settle(...a).status;
const cp = (...a) => a.map((x) => ({ score: typeof x === "number" ? { cp: x } : x, pv: [] }));
let n = 0;
const at = (i) => `2026-12-${String(i).padStart(2, "0")}T00:00:00.000Z`;
const game = (moves, evals, over = {}) => ({ id: `g${++n}`, startedAt: at(n % 28 + 1), moves, evals: cp(...evals), drops: [], assist: false, ...over });
const landed = (over) => game(["7g7f", "3c3d", "8h4d"], [0, 0, 0, 800], over); // 角をただで取られる
const state = (over) => ({ games: [], practices: [], quizzes: [], bogin: newCourse(), migi: newCourse(), ...over });
const get = (s, id) => understand(s).find((x) => x.id === id);
const quiz = (topic, right, day = 1) => ({ id: `q${++n}`, startedAt: at(day), topic, count: 5, right });
const passed = { ...newCourse(), stage: 6, day: "2026-12-01", passed: "2026-12-02" };

test("5場面から判定し、割合の境目はわかったに入れる", () => {
  assert.equal(status([many(4)]), "unsure");
  assert.equal(status([many(4, 1)]), "known");
  assert.equal(status([many(3, 2)]), "yet");
});
test("新しい20場面だけを見る", () => {
  assert.deepEqual(settle([many(0, 10), many(20)]), { status: "known", ok: 20, count: 20 });
});
test("戻るのは、わかったあと、割合が下がり、3局のうち2局で失敗したときだけ", () => {
  assert.equal(status([many(20), many(5, 5)]), "known"); // 失敗は1局だけ
  assert.equal(status([many(20), many(5, 3), many(5, 3)]), "back");
  assert.equal(status([many(20), many(5, 1), many(5, 1)]), "known"); // 割合は足りている
  assert.equal(status([many(0, 5), many(0, 5)]), "yet"); // まだわかったことがない
  assert.equal(status([many(20), many(5, 3), many(5, 3), many(20)]), "known");
});
test("場面が足りないときだけ、問題の結果を足す", () => {
  assert.deepEqual(settle([many(2)], [{ right: 5, count: 5 }]), { status: "known", ok: 7, count: 7 });
  assert.equal(status([], [{ right: 5, count: 5 }, { right: 2, count: 5 }]), "yet"); // 新しい結果で決める
  assert.equal(status([many(1, 4)], [{ right: 5, count: 5 }]), "yet"); // 対局で足りていれば問題は見ない
});
test("場面を、できたかどうかと一緒に数える", () => {
  const scenes = (g) => moments(g).scenes.map((s) => [s.id, s.ply, s.ok]);
  assert.deepEqual(scenes(landed()), [["safe", 2, false]]);
  assert.deepEqual(scenes(game(["7g7f", "3c3d", "8h4d", "9c9d", "4d8h"], [0, 0, 0, 0, 0, 0])), [["safe", 2, true], ["safe", 4, true]]);
  assert.deepEqual(scenes(game(["7g7f", "3c3d", "2g2f", "2b5e", "9g9f"], [0, 0, 0, 0, 800, 0])), [["take", 4, false]]);
  assert.deepEqual(scenes(game(["7g7f", "3c3d", "2g2f", "4c4d", "8h4d"], [0, 0, 0, 0, 0, 700])), [["trade", 4, false]]);
  assert.deepEqual(scenes(game(["7g7f"], [{ mate: 1, win: true }, 0])), [["mate", 0, false]]);
});
test("補助を使った対局と、解析前の対局は数えない", () => {
  assert.equal(get(state({ games: Array.from({ length: 5 }, () => landed()) }), "safe").status, "yet");
  assert.equal(get(state({ games: Array.from({ length: 5 }, () => landed({ assist: true })) }), "safe").count, 0);
  assert.equal(get(state({ games: Array.from({ length: 5 }, () => landed({ drops: null })) }), "safe").count, 0);
});
test("失敗した手を、証拠として返す", () => {
  const g = landed();
  assert.deepEqual(get(state({ games: [g] }), "safe").fails.map((f) => [f.game === g, f.ply, f.id]), [[true, 2, "land"]]);
});
test("玉の危険は、2局で見落とせばまだ。なければ問題で決める", () => {
  const lost = () => game(["7g7f"], [0, { mate: 1, win: true }]), fine = () => game(["7g7f"], [0, 0]);
  const king = (games, quizzes = []) => get(state({ games, quizzes }), "king").status;
  assert.equal(king([fine()]), "unsure");
  assert.equal(king([fine()], [quiz("king", 5)]), "known");
  assert.equal(king([fine()], [quiz("king", 3)]), "yet");
  assert.equal(king([lost(), lost()]), "yet");
  assert.equal(king([lost(), lost()], [quiz("king", 5)]), "back");
  assert.equal(king([lost(), fine(), fine(), fine()], [quiz("king", 5)]), "known");
});
test("戦法は、練習の進み具合で決める", () => {
  const run = (over) => ({ id: "p", startedAt: at(1), stage: 1, stops: [], ...over });
  assert.equal(get(state(), "bogin").status, "unsure");
  assert.equal(get(state({ practices: [run()] }), "bogin").status, "yet");
  assert.equal(get(state({ practices: [run()] }), "migi").status, "unsure");
  assert.equal(get(state({ bogin: passed }), "bogin").status, "known");
  assert.equal(get(state({ bogin: { ...newCourse(), stage: 4 }, practices: [run({ stage: 7 })] }), "bogin").status, "back");
});
test("見分けは、新しい5問で決める", () => {
  const get5 = (...rights) => get(state({ quizzes: rights.map((r, i) => quiz("switch", r, i + 1)) }), "switch");
  assert.equal(get5().status, "unsure");
  assert.deepEqual([get5(4).status, get5(3).status], ["known", "yet"]);
  assert.deepEqual([get5(0, 4).status, get5(5, 3).status], ["known", "yet"]); // 新しいほうだけ見る
  assert.equal(get5(3).count, 5);
});
test("続きは、段階3に勝ったら、わかった", () => {
  const runs = (...list) => get(state({ practices: list.map(([stage, result], i) => ({ id: `f${i}`, tactic: "follow", startedAt: at(1), stage, result, stops: [] })) }), "follow").status;
  assert.equal(runs(), "unsure");
  assert.equal(runs([1, "mate"], [2, null]), "yet");
  assert.equal(runs([1, "mate"], [2, "mate"], [3, "mate"]), "known");
  assert.equal(get(state({ practices: [{ id: "f", tactic: "follow", startedAt: at(1), stage: 1, result: "mate", stops: [] }] }), "bogin").status, "unsure"); // 棒銀には数えない
});
test("見分けと続きは、棒銀に合格するまで「次はこれ」に出さず、合格したら棒銀のすぐあとに出す", () => {
  const list = understand(state()).map((x) => ({ ...x, status: ["switch", "follow", "castle"].includes(x.id) ? "unsure" : "known" }));
  const next = (bogin, l = list) => nextUp(state({ games: [landed()], bogin }), "2026-12-29", l)?.id;
  assert.equal(next(newCourse()), "castle");
  assert.equal(next(passed), "switch");
  assert.equal(next(passed, list.map((x) => (x.id === "switch" ? { ...x, status: "known" } : x))), "follow");
});
test("次にやることは、戻る、順番の前、の順に選ぶ", () => {
  const list = (over) => ["safe", "take", "trade", "king", "mate", "bogin", "castle", "migi"].map((id) => ({ id, status: "known", ...over[id] }));
  const pick = (over, more) => nextUp(state({ games: [landed()], ...more }), "2026-12-29", list(over))?.id;
  assert.equal(pick({ take: { status: "yet" }, mate: { status: "back" } }), "mate");
  assert.equal(pick({ king: { status: "unsure" }, castle: { status: "yet" } }), "king");
  assert.equal(pick({}), undefined);
  const twice = [quiz("take", 2, 27), quiz("take", 2, 28)], old = [landed({ startedAt: at(1) })];
  assert.equal(pick({ take: { status: "yet" }, castle: { status: "yet" } }, { games: old, quizzes: twice }), "castle");
  assert.equal(pick({ take: { status: "yet" } }, { games: old, quizzes: twice }), "take"); // ほかになければ同じもの
  assert.equal(pick({ take: { status: "yet" }, castle: { status: "yet" } }, { games: [landed({ startedAt: at(29) })], quizzes: twice }), "take");
  const waiting = { ...newCourse(), stage: 6, day: "2026-12-29" };
  assert.equal(pick({ bogin: { status: "yet" }, castle: { status: "yet" } }, { bogin: waiting }), "castle"); // 続きは明日
});
test("対局がなければ、棒銀から始め、始めていれば1局指す", () => {
  assert.equal(nextUp(state(), "2026-12-29").id, "bogin");
  assert.equal(nextUp(state({ practices: [{ id: "p", startedAt: at(1), stage: 1 }] }), "2026-12-29"), null);
});
test("判定が変わったものだけを返す。判断できないへの変化は言わない", () => {
  const before = [{ id: "safe", status: "unsure" }, { id: "take", status: "yet" }, { id: "mate", status: "known" }];
  const after = [{ id: "safe", status: "known" }, { id: "take", status: "yet" }, { id: "mate", status: "unsure" }];
  assert.deepEqual(changes(before, after).map((x) => x.id), ["safe"]);
});
