import test from "node:test";
import assert from "node:assert/strict";
import { castleSlip, CONCEPTS, landQuiz, makeQuiz } from "../js/coach.mjs";
import { legalMoves, positionFrom, takeable } from "../js/rules.mjs";
import { Position } from "../vendor/tsshogi/position.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

const HANG = [..."7g7f 3c3d 8h4d 9c9d 9g9f 9d9e 9f9e 1c1d 1g1f 1d1e".split(" ")]; // 4四の角がずっと取られそう
const game = { moves: HANG };

test("どの弱点にも、説明と直し方がある", () => {
  for (const c of Object.values(CONCEPTS)) assert.ok(c.name && c.why && c.steps.length >= 2 && c.kind);
});
test("取られそうな駒の問題は、答えと理由が盤と合う", () => {
  const [q] = makeQuiz("target", [game], 1);
  assert.deepEqual(q.answers, ["4d"]);
  assert.match(q.why("4d"), /4四の角.*2二の角/);
});
test("行き先の問題は、動かす駒と、取られるマスを出す", () => {
  const [q] = makeQuiz("land", [game], 1);
  assert.ok(q.from && q.answers.length > 0);
  const dests = legalMoves(positionFrom(q.moves)).filter((m) => m.startsWith(q.from)).map((m) => m.slice(2, 4));
  assert.ok(q.answers.every((s) => dests.includes(s)));
  assert.ok(q.why(q.answers[0]));
});
test("行き先の問題は、必ず成るマスも正しく調べる", () => {
  // 1二の香を1一へ動かすと成るしかなく、2一の桂や2二の銀には取られないが、2一の金には取られる
  const pos = Position.newBySFEN("7g1/8L/4k4/9/9/9/9/9/4K4 b - 1");
  const q = landQuiz(pos, () => 0);
  assert.deepEqual([q.from, q.answers], ["1b", ["1a"]]);
  assert.match(q.why("1a"), /2一の金/);
});
test("玉の問題は、玉が動けるマスを出す", () => {
  for (const id of ["king", "mate"]) {
    const [q] = makeQuiz(id, [{ moves: "7g7f 3c3d 5i5h 5a5b 2g2f 8c8d 2f2e 8d8e 9g9f 9c9d".split(" ") }], 1);
    assert.ok(q.answers.length > 0, id);
    assert.ok(q.why(q.answers[0]), id);
  }
});
test("同じ局面は二度出さず、作れなければ空", () => {
  const qs = makeQuiz("target", [game, game], 5);
  assert.equal(new Set(qs.map((q) => q.moves.length)).size, qs.length);
  assert.deepEqual(makeQuiz("target", [{ moves: ["7g7f"] }], 5), []);
  assert.deepEqual(makeQuiz("castle", [game], 5), []);
});
test("玉を動かす手順は、全部指せて、途中で自分の駒を取られず、玉のとなりに金が来る", () => {
  const { moves, steps } = CONCEPTS.castle.demo;
  moves.forEach((usi, i) => assert.ok(legalMoves(positionFrom(moves.slice(0, i))).includes(usi), usi));
  for (let n = 1; n <= moves.length; n += 2) assert.deepEqual(takeable(positionFrom(moves.slice(0, n))), [], `${n}手目`);
  for (const s of steps) assert.deepEqual(s.moves, moves.slice(0, s.moves.length));
  assert.deepEqual(steps.at(-1).moves, moves);
  const end = positionFrom(moves);
  assert.deepEqual(["7h", "6h"].map((q) => end.board.at(Square.newByUSI(q))?.type), ["king", "gold"]);
});

test("玉の練習: 違う駒と、違う行き先を分けて言う", () => {
  const pos = positionFrom([]);
  assert.equal(castleSlip(pos, "7g7f", "2g2f"), "動かすのは、7筋の歩です。");
  assert.equal(castleSlip(pos, "7g7f", "5i6h"), "動かすのは歩です。今のは玉を動かしました。");
  assert.equal(castleSlip(pos, "5i6h", "5i5h"), "玉であっています。行き先がちがいます。");
  assert.equal(CONCEPTS.castle.demo.asks.length, Math.ceil(CONCEPTS.castle.demo.moves.length / 2));
});
