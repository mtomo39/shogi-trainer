import test from "node:test";
import assert from "node:assert/strict";
import { BOGIN } from "../js/bogin.mjs";
import { MIGI } from "../js/migi.mjs";
import { followStage } from "../js/course.mjs";
import { fits, guideFollow, OPENING, opening, pickStart, reach, startsOf, STARTS, tellFollow, verdict } from "../js/follow.mjs";
import { legalMoves, mateNext, positionFrom } from "../js/rules.mjs";
import { achieved } from "../js/tactic.mjs";
import { describe } from "../js/teach.mjs";

const split = (text) => text.split(" ").filter(Boolean);
const line = (usi, cp = 0, rest = []) => ({ score: typeof cp === "number" ? { cp } : cp, pv: [usi, ...rest] });
const DRAGON = split("2g2f 8c8d 2f2e 9c9d 2e2d 2c2d 2h2d 3c3d 2d2c+ 8d8e"); // 2三に龍
const pick = (text, ...lines) => guideFollow(Array.isArray(text) ? text : split(text), lines);
const run = (stage, result, over) => ({ tactic: "follow", stage, result, ...over });

test("3手以内の詰みがあれば、ほかの何より先に詰ます", () => {
  assert.deepEqual(pick("7g7f 3c3d 5g5f 2b8h+", line("7i8h", { mate: 3, win: true })), { goal: "mate", move: "7i8h" });
  assert.notEqual(pick("7g7f 3c3d 5g5f 2b8h+", line("7i8h", { mate: 5, win: true })).goal, "mate");
});
test("駒が取られそうなら、攻めずに守る。手はエンジンの最善手", () => {
  assert.deepEqual(pick("2g2f 3c3d 7g7f 2b8h+", line("7i8h", 0), line("9g9f", -100)), { goal: "defend", move: "7i8h" });
});
test("得して取れる駒は、300点以上悪くならないときだけ取る", () => {
  const m = "7g7f 3c3d 2g2f 2b5e"; // 5五の角は、8八の角でただで取れる
  assert.deepEqual(pick(m, line("9g9f", 500), line("8h5e", 201)), { goal: "take", move: "8h5e" });
  assert.notEqual(pick(m, line("9g9f", 500), line("8h5e", 200)).goal, "take");
  assert.equal(pick(m, line("9g9f", 1900), line("8h5e", 1000)).goal, "take"); // はっきり勝っている
});
test("取る駒がなければ、飛車か角を裏返す", () => {
  const open = "2g2f 8c8d 2f2e 9c9d 2e2d 2c2d 2h2d 1c1d";
  assert.deepEqual(pick(open, line("7g7f", 300), line("2d2c+", 200)), { goal: "promote", move: "2d2c+" });
});
test("玉のまわりへ行ける駒の数は、盤で数える。自分の玉は数えない", () => {
  assert.deepEqual(reach(positionFrom([])), []);
  assert.deepEqual(reach(positionFrom(split("7g7f 3c3d 2g2f 8c8d 5i5h 8d8e"))), []);
  assert.deepEqual(reach(positionFrom(split("7g7f 5c5d 8h4d 8c8d"))).length, 1); // 4四の角が6二へ届く
});
test("行ける駒が増える手のうち、いちばん増える手をすすめる", () => {
  assert.deepEqual(pick("7g7f 5c5d 2g2f 8c8d", line("9g9f", 50), line("8h4d", -100)), { goal: "near", move: "8h4d" });
});
test("攻めの手でも、駒を損する読み筋なら、すすめない", () => {
  // 4四の角は、4三の歩に取られる
  assert.deepEqual(pick("7g7f 5c5d 2g2f 8c8d", line("9g9f", 1500), line("8h4d", 1100, ["4c4d"])), { goal: "other", move: "9g9f" });
});
test("どれもなければ、エンジンの最善手", () => {
  assert.deepEqual(pick("", line("7g7f", 50), line("2g2f", 40)), { goal: "other", move: "7g7f" });
});
// 6九の玉が、6八への金打ちで詰まされそうな盤。取られそうな駒もある
const THREAT = "2g2f 3c3d 3i4h 8c8d 5i5h 8d8e 2h1h 8e8f 8g8f 8b8f 9g9f 8f8d 8i9g P*8g 1g1f 8g8h+ P*8e 8h7i 2i1g 7i6i 5h6i 2b7g+".split(" ");
test("自分の玉が詰めろなら、取られそうな駒より先に、玉を守る手をすすめる", () => {
  const pos = positionFrom(THREAT), saves = legalMoves(pos).filter((m) => fits(pos, "guard", m)), bad = legalMoves(pos).find((m) => !fits(pos, "guard", m));
  assert.ok(mateNext(pos) && saves.length > 0 && bad);
  assert.deepEqual(guideFollow(THREAT, [line(bad, 100), line(saves[0], 50)]), { goal: "guard", move: saves[0] });
  const { ask, why, squares } = tellFollow(pos, "guard", saves[0]);
  assert.match(ask, /^見る所2：/);
  assert.match(why, /詰めろ/);
  assert.deepEqual(squares, [mateNext(pos).slice(2, 4)]);
});
test("すすめた手と違っても、同じ見る所の手なら、合っていると数える", () => {
  const pos = positionFrom(split("7g7f 3c3d 2g2f 2b5e"));
  assert.ok(fits(pos, "take", "8h5e"));
  assert.ok(!fits(pos, "take", "9g9f"));
  assert.ok(fits(positionFrom(split("2g2f 8c8d 2f2e 9c9d 2e2d 2c2d 2h2d 1c1d")), "promote", "2d2c+"));
});

const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0);
const readable = (text) => { assert.ok(rows(text) <= 4, text); assert.doesNotMatch(text, /[a-z]|null|undefined|NaN/i); };
test("どの見る所も、手の説明を足して4行に収まる", () => {
  const cases = [["mate", DRAGON, "2c3b"], ["take", split("7g7f 3c3d 2g2f 2b5e"), "8h5e"], ["promote", split("2g2f 8c8d 2f2e 9c9d 2e2d 2c2d 2h2d 1c1d"), "2d2c+"],
    ["near", split("7g7f 5c5d 2g2f 8c8d"), "8h4d"], ["other", [], "7g7f"], ["defend", split("2g2f 3c3d 7g7f 2b8h+"), "7i8h"]];
  for (const [goal, moves, move] of cases) {
    const pos = positionFrom(moves), told = tellFollow(pos, goal, move);
    assert.ok(told.name && told.ask, goal);
    readable(`${told.why}\n${describe(pos, move, false)}`);
    readable(tellFollow(pos, goal).why); // 段階2は、手を言わない
  }
  for (const steps of Object.values(OPENING)) for (const s of steps) readable(s);
});
test("用意した盤は、どれも棒銀が成功した形で、自分の番", () => {
  assert.ok(STARTS.length >= 3);
  for (const text of STARTS) assert.ok(["dragon", "gain"].includes(achieved(BOGIN, split(text), "gold")), text);
});
test("自分が飛車を入れたか駒を得した回から始める。なければ用意した盤", () => {
  const mine = { tactic: "bogin", result: "dragon", moves: DRAGON }, old = { result: "gain", moves: ["7g7f", "3c3d"] };
  const others = [{ tactic: "bogin", result: "file3", moves: ["2g2f", "3c3d"] }, { tactic: "migi", result: "gain", moves: ["2g2f", "3c3d"] }, run(1, "mate", { moves: DRAGON }), { result: null, moves: [] }];
  assert.deepEqual(pickStart([mine, ...others], () => 0.99), DRAGON);
  assert.deepEqual(pickStart([mine, old], () => 0.99), ["7g7f", "3c3d"]);
  assert.ok(STARTS.includes(pickStart(others, () => 0).join(" ")));
});
test("段階は、続きの練習の記録だけから決まる", () => {
  assert.equal(followStage([]), 1);
  assert.equal(followStage([{ stage: 1, result: "mate" }, run(1, "limit"), run(1, null), run(1, "lose")]), 1);
  assert.equal(followStage([run(1, "mate")]), 2);
  assert.equal(followStage([run(1, "mate"), run(1, "mate"), run(3, "mate")]), 2); // 前の段階のやり直しや、飛ばした段階では進まない
  assert.equal(followStage([run(1, "mate"), run(2, "mate"), run(3, "limit")]), 3);
  assert.equal(followStage([run(1, "mate"), run(2, "mate"), run(3, "mate"), run(3, "lose")]), 4); // 合格
});
test("終わりの文は、結果ごとに出る", () => {
  for (const result of ["mate", "lose", "draw", "limit"]) for (const [from, to] of [[1, 1], [1, 2], [3, 4], [4, 4]]) {
    const { title, text } = verdict(result, from, to);
    assert.ok(title);
    readable(text);
  }
  assert.match(verdict("mate", 3, 4).text, /合格/);
  assert.match(verdict("mate", 1, 2).text, /段階2/);
});

test("右四間の続きは、右四間の盤から始まり、段階も言葉も棒銀と別", () => {
  for (const text of startsOf("migi")) {
    assert.ok(["dragon", "gain"].includes(achieved(MIGI, split(text), "gold")), text);
    assert.equal(split(text).length % 2, 0, text);
  }
  const mine = { tactic: "migi", result: "dragon", moves: ["7g7f", "3c3d"] };
  assert.deepEqual(pickStart([mine], () => 0.99, "migi"), mine.moves);
  assert.ok(STARTS.includes(pickStart([mine], () => 0).join(" ")));
  const won = { tactic: "follow", base: "migi", stage: 1, result: "mate" };
  assert.deepEqual([followStage([won]), followStage([won], "migi")], [1, 2]);
  assert.match(opening(1, "migi")[0], /^右四間飛車が成功した盤/);
  assert.match(verdict("mate", 1, 2, "migi").text, /右四間飛車の成功を/);
});

test("当てはまるものがない番で手を言わないときは、どれでもよいとは言わず、相手が何をできるかを考えさせる", () => {
  const { why } = tellFollow(positionFrom([]), "other");
  assert.doesNotMatch(why, /どれでも/);
  assert.match(why, /相手が何をできるか/);
});
