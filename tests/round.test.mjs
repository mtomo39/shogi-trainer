import test from "node:test";
import assert from "node:assert/strict";
import { newCourse } from "../js/course.mjs";
import { createRound, trend, trendText } from "../js/round.mjs";
import { parseImport } from "../js/store.mjs";
import { changes, nextUp, tsumeStep, understand } from "../js/understand.mjs";

const PASSED = { ...newCourse(), stage: 6, day: "2026-12-01", passed: "2026-12-02" };
const state = (quizzes, over) => ({ games: [], practices: [], quizzes, bogin: PASSED, migi: newCourse(), ...over });
const at = (i) => `2026-12-${String(i).padStart(2, "0")}T00:00:00.000Z`;
const run = (topic, right, over = {}) => ({ id: `${topic}${Math.random()}`, startedAt: at(1), topic, count: 5, right, ...over });
const get = (id, ...quizzes) => understand(state(quizzes)).find((x) => x.id === id);

test("1問ごとに残し、まちがえた問題は、正解に数えない", () => {
  const kept = [], round = createRound("save", (q) => kept.push(structuredClone(q)));
  round.pose({ moves: ["7g7f"] });
  assert.equal(kept.length, 0); // 答える前は残さない
  round.solved();
  round.pose({ moves: ["2g2f", "8c8d"] });
  round.miss({ usi: "2f2e", way: null, saves: false, seen: null });
  round.miss({ usi: "1g1f", way: null, saves: false, seen: null });
  assert.deepEqual([kept.at(-1).count, kept.at(-1).right], [2, 1]); // ここでやめても、まちがいは残る
  round.solved();
  const last = kept.at(-1);
  assert.deepEqual([last.topic, last.count, last.right], ["save", 2, 1]);
  assert.deepEqual(last.misses.map((m) => [m.q, m.moves, m.usi]), [[2, ["2g2f", "8c8d"], "2f2e"], [2, ["2g2f", "8c8d"], "1g1f"]]);
  assert.equal(new Set(kept.map((q) => q.id)).size, 1); // 同じ1回として上書きする
});
test("答えやヒントを見た問題は、正解に数えない", () => {
  const round = createRound("tsume", () => {}, { level: 2 });
  round.pose({});
  round.helped();
  round.solved();
  round.solved(); // 二度押しても、二度数えない
  assert.deepEqual([round.result().count, round.result().right, round.result().level, round.result().misses], [1, 0, 2, []]);
});
test("6つの練習の結果は、書き出して読み込める", () => {
  for (const topic of ["save", "threat", "reply", "middle", "race", "tsume"]) {
    const round = createRound(topic, () => {});
    round.pose({ moves: ["7g7f"] });
    round.miss({ step: "side" });
    round.solved();
    const quizzes = [round.result()];
    assert.deepEqual(parseImport(JSON.stringify({ version: 1, games: [], drills: [], quizzes })).quizzes, JSON.parse(JSON.stringify(quizzes)), topic);
  }
});
test("練習は、新しい5問で判定する", () => {
  assert.equal(get("threat").status, "unsure");
  assert.equal(get("threat", run("threat", 4)).status, "known");
  assert.equal(get("threat", run("threat", 5), run("threat", 2)).status, "yet");
  assert.equal(get("middle", run("middle", 3, { count: 3 })).status, "unsure"); // 1回3問なので、2回で決まる
});
test("5手詰は、できたむずかしさの次をすすめ、3つともできたら、わかった", () => {
  const t = (level, right) => run("tsume", right, { level });
  assert.equal(tsumeStep([]), 1);
  assert.equal(tsumeStep([t(1, 3)]), 1);
  assert.equal(tsumeStep([t(1, 5)]), 2);
  assert.equal(tsumeStep([t(2, 4)]), 3); // 2から始めた人を、1へ戻さない
  assert.equal(tsumeStep([t(3, 5), t(3, 1)]), 3); // できなくなったら、同じむずかしさをもう一度
  assert.equal(tsumeStep([t(1, 5), t(3, 1)]), 2);
  assert.equal(tsumeStep([{ ...t(1, 5), level: "toString" }]), 1);
  assert.equal(get("tsume", t(1, 5)).status, "yet");
  assert.equal(get("tsume", t(3, 5)).status, "known");
  assert.equal(get("tsume").status, "unsure");
  assert.deepEqual(changes(understand(state([])), understand(state([t(1, 5)]))), []); // 1つ目ができたのに「まだ」になったとは言わない
});
test("いちばん多いまちがいを、何回かの練習を通して数える。読めない記録は飛ばす", () => {
  const reply = (...misses) => run("reply", 3, { misses });
  const list = [reply({ kind: "mated", drop: true }, { kind: "material" }), reply({ kind: "mated", drop: true }), run("save", 1, { misses: [{ saves: false }] })];
  assert.deepEqual(trend(list, "reply"), { runs: 2, count: 10, right: 6, what: "相手が持ち駒を打って詰ませる受けを選んだ", n: 2 });
  assert.match(trendText(list, "reply"), /^これまで2回、10問のうち6問を1回で正解。\nいちばん多いまちがいは「相手が持ち駒を打って詰ませる受けを選んだ」で、2回です。$/);
  for (const misses of [undefined, null, "x", {}, [null, 3, {}, { kind: "constructor" }]]) assert.equal(trend([run("reply", 3, { misses })], "reply").what, null);
  assert.equal(trendText([], "reply"), "");
  assert.doesNotMatch(trendText([reply({ kind: "material" })], "reply"), /いちばん/); // 1回だけでは言わない
});
test("どの練習の、どのまちがいにも、言葉がある", () => {
  const all = { save: [{ saves: false }, { saves: true, way: "逃げる" }, { saves: true, way: null }], threat: [{ step: "judge", picked: true }, { step: "judge", picked: false }, { step: "see" }, { step: "defend" }],
    reply: [{ kind: "mated", drop: true }, { kind: "mated", drop: false }, { kind: "material" }, { kind: null }], middle: [{ step: "side" }, { step: "action" }, { step: "move" }],
    race: [{ step: "plan", plan: "mate" }, { step: "plan", plan: "guard" }, { step: "plan", plan: "attack" }, { step: "mate" }, { step: "guard" }, { step: "attack" }], tsume: [{ ply: 0 }, { ply: 2 }, { ply: 4 }] };
  for (const [topic, misses] of Object.entries(all)) {
    const said = misses.map((m) => trend([run(topic, 1, { misses: [m] })], topic).what);
    assert.ok(said.every((s) => typeof s === "string"), topic);
    assert.equal(new Set(said).size, said.length, topic);
  }
});
test("練習は、棒銀に合格したら次にすすめる。問題にできる対局がなければ、中盤はすすめない", () => {
  const game = (length) => ({ startedAt: at(1), moves: Array(length).fill("x"), drops: [], evals: [] });
  const list = (...left) => understand(state([])).map((x) => ({ ...x, status: left.includes(x.id) ? "unsure" : "known" }));
  const next = (games, l, over) => nextUp(state([], { games, ...over }), "2026-12-29", l)?.id;
  assert.equal(next([game(30)], list("save", "castle")), "save");
  assert.equal(next([game(30)], list("save", "castle"), { bogin: newCourse() }), "castle");
  assert.equal(next([game(30)], list("middle", "castle")), "middle");
  assert.equal(next([game(10)], list("middle", "castle")), "castle");
});
