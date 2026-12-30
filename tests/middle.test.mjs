import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, facts, pickBoards, planMiddle, sideOf, tellAction, tellFacts } from "../js/middle.mjs";
import { fits } from "../js/follow.mjs";
import { legalMoves, mateIn1, mateNext, positionFrom } from "../js/rules.mjs";
import { Position } from "../vendor/tsshogi/position.mjs";

const split = (text) => text.split(" ").filter(Boolean);
const line = (usi, cp = 0) => ({ score: { cp }, pv: [usi] });
const seen = (lead, mine, theirs) => ({ lead, mine: Array(mine).fill("5e"), theirs: Array(theirs).fill("5e") });

test("有利か不利かは、評価と、盤で数えたことが同じ向きのときだけ決める", () => {
  assert.equal(sideOf({ cp: 900 }, seen(5, 1, 1)), "good");
  assert.equal(sideOf({ cp: 900 }, seen(0, 3, 1)), "good");
  assert.equal(sideOf({ cp: 900 }, seen(0, 1, 1)), null); // 盤で理由を言えない
  assert.equal(sideOf({ cp: 900 }, seen(-5, 4, 1)), null);
  assert.equal(sideOf({ cp: -900 }, seen(-5, 1, 1)), "bad");
  assert.equal(sideOf({ cp: 100 }, seen(0, 1, 1)), "even");
  assert.equal(sideOf({ cp: 100 }, seen(5, 1, 1)), null);
  assert.equal(sideOf({ cp: 400 }, seen(5, 1, 1)), null); // どちらとも言いにくい
  assert.equal(sideOf({ mate: 3, win: true }, seen(5, 1, 1)), null);
});
test("自分が1回休むと1手で詰む盤だけを、詰めろと言う", () => {
  const at = (sfen) => mateNext(Position.newBySFEN(sfen));
  assert.equal(at("4k4/9/9/9/9/9/4p4/9/4K4 b g 1"), "G*5h");
  assert.equal(at("4k4/9/9/9/9/9/9/9/4K4 b g 1"), null); // 金を支える駒がない
  assert.equal(mateNext(new Position()), null);
  assert.equal(at("4k4/9/9/9/9/9/4p4/4g4/4K4 b g 1"), null); // 王手されているときは、詰めろと言わない
});
const loose = split("2g2f 3c3d 7g7f 2b8h+"); // 8八に馬。7九の銀で取れる
test("取られそうな駒と取れる駒があり、1手で両方できるなら、どちらを選んでも正しい", () => {
  const plan = planMiddle(loose, [line("7i8h", 50), line("9g9f", -900)]);
  assert.deepEqual(plan.ways.map((w) => [w.action, w.move]), [["defend", "7i8h"], ["take", "7i8h"]]);
  for (const { action } of plan.ways) assert.doesNotMatch(tellAction(loose, plan, action), /急ぐ|undefined/);
});
test("必要なことができる良い手が候補になければ、問題にしない", () => {
  assert.equal(planMiddle(loose, [line("9g9f", 50)]), null);
  assert.equal(planMiddle([], [{ score: { mate: 3, win: true }, pv: ["2g2f"] }]), null);
});
test("攻める手は、いちばん良い手とほぼ同じ評価のものだけをすすめる", () => {
  const moves = split("7g7f 3c3d 2g2f 8c8d"), near = "2f2e"; // 2五の歩は、まだ玉へ向かわない
  assert.equal(planMiddle(moves, [line("6i7h", 50), line(near, 40)]), null);
  const open = split("7g7f 3c3d 8h2b+ 3a2b"), attack = legalMoves(positionFrom(open)).find((m) => fits(positionFrom(open), "near", m));
  assert.ok(attack);
  assert.equal(planMiddle(open, [line("6i7h", 50), line(attack, 0)]).ways[0].move, attack);
  assert.equal(planMiddle(open, [line("6i7h", 50), line(attack, -150)]), null);
});
test("詰めろの盤では、受けになっている手だけをすすめる", () => {
  const moves = split("2g2f 3c3d 3i4h 8c8d 5i5h 8d8e 2h1h 8e8f 8g8f 8b8f 9g9f 8f8d 8i9g P*8g 1g1f 8g8h+ P*8e 8h7i 2i1g 7i6i 5h6i 2b7g+");
  const pos = positionFrom(moves), saves = legalMoves(pos).filter((m) => fits(pos, "guard", m)), bad = legalMoves(pos).find((m) => !fits(pos, "guard", m));
  assert.equal(planMiddle(moves, [line(bad, 100)]), null);
  assert.deepEqual(planMiddle(moves, [line(bad, 100), line(saves[0], 90)]).ways[0], { action: "guard", move: saves[0], squares: ["6h"] });
});
const game = (moves, cps, drops = []) => ({ moves, drops, evals: [...moves, ""].map((_, i) => ({ score: { cp: cps(i) }, pv: [] })) });
const long = Array.from({ length: 40 }, (_, i) => ["2h3h", "8b7b", "3h2h", "7b8b"][i % 4]);
test("自分の番の、中盤の盤だけを、悪い手の盤から先に出す", () => {
  const boards = pickBoards([game(long, () => 0, [{ ply: 30 }]), { ...game(long, () => 0), drops: null }], () => 0.5);
  assert.equal(boards[0].moves.length, 30);
  assert.ok(boards.every((b) => b.moves.length >= 20 && b.moves.length < 40 && b.moves.length % 2 === 0 && b.side === "even"));
  assert.deepEqual(pickBoards([]), []);
});
test("有利な盤ばかり続けない", () => {
  const won = split("7g7f 3c3d 8h2b+ 1c1d"), g = game([...won, ...long], (i) => (i < 100 ? 900 : 0));
  const sides = pickBoards([g, game(long, () => 0)], () => 0.5).slice(0, 4).map((b) => b.side);
  assert.deepEqual([...sides].sort(), ["even", "even", "good", "good"]);
  assert.notEqual(sides[0], sides[1]);
});
test("文は4行に収まる", () => {
  const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0);
  const plan = planMiddle(loose, [line("7i8h", 50)]);
  const texts = [tellFacts(facts(positionFrom(loose))), ...Object.keys(ACTIONS).flatMap((a) => [tellAction(loose, plan, a), tellAction(loose, { ways: [], waits: [a] }, a)])];
  for (const text of texts) { assert.ok(rows(text) <= 4, text); assert.doesNotMatch(text, /null|undefined|NaN/); }
});
