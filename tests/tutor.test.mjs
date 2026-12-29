import test from "node:test";
import assert from "node:assert/strict";
import { makeQuiz, makeReach } from "../js/coach.mjs";
import { causeName, check, conclude, pseudo, tally } from "../js/tutor.mjs";
import { legalMoves, passed, positionFrom, takeable } from "../js/rules.mjs";
import { Position } from "../vendor/tsshogi/position.mjs";

const HANG = "7g7f 3c3d 8h4d 9c9d 9g9f 9d9e 9f9e 1c1d 1g1f 1d1e".split(" "); // 4四の角が、2二の角と4三の歩に取られる
const [hang] = makeQuiz("target", [{ moves: HANG.slice(0, 8) }, { moves: HANG }], 1);
// 盤を直接作った「取られると損する自分の駒は？」
const target = (sfen) => {
  const pos = Position.newBySFEN(sfen), foe = passed(pos);
  return { pos, owner: "black", view: () => foe, answers: takeable(foe), also: takeable(foe, 1).filter((s) => !takeable(foe).includes(s)) };
};
const after = (quiz, picked, tapped) => { const r = check(quiz, picked); return r.cause ?? conclude(r.probe, tapped); };

test("全部合っていれば間違いなし", () => assert.equal(check(hang, ["4d"]), null));
test("聞き返すときは、聞く理由と、どの駒がどの駒を取るのかを言う", () => {
  const { ask, talk } = check(hang, []).probe;
  assert.equal(ask, "相手のどの駒が、この角を取れる？");
  assert.match(talk, /なぜまちがえたのか.*青いマスは、あなたの4四の角です。.*この角は取られる側です。取る側の駒をさがします。/s);
  const [king] = makeQuiz("king", [{ moves: "7g7f 3c3d 5i5h 5a5b 2g2f 8c8d 2f2e 8d8e 9g9f 9c9d".split(" ") }], 1);
  const moved = check(king, king.answers.slice(1)).probe;
  assert.equal(moved.ask, "相手のどの駒が、この玉を取れる？");
  assert.match(moved.talk, /あなたの玉を、青いマスへ動かしたと考えます。/);
});
test("遠くの駒を見落とした", () => {
  const c = after(hang, [], ["4c"]);
  assert.deepEqual([c.id, c.type, c.marks["3c"]], ["far", "bishop", "hit"]);
  assert.match(c.text, /2二の角.*ななめに、何マスでも/s);
});
test("近くの駒を見落とした。相手の前は下だと教える", () => {
  const c = after(hang, [], ["2b"]);
  assert.deepEqual([c.id, c.type], ["move", "pawn"]);
  assert.match(c.text, /「前」は、下/);
});
test("聞けば言えるのに見のがした", () => assert.equal(after(hang, [], ["2b", "4c"]).id, "scan"));
test("相手の駒や空のマスをさわった", () => {
  assert.equal(after(hang, ["2b"], []).id, "side");
  assert.equal(after(hang, ["5e"], []).id, "side");
});
test("歩に取られる高い駒は、守っていても損", () => {
  const q = target("4k4/9/9/4p4/4S4/4P4/9/9/4K4 b - 1");
  assert.deepEqual(q.answers, ["5e"]);
  const c = after(q, [], ["5d"]);
  assert.equal(c.id, "value");
  assert.match(c.text, /4点の損/);
});
test("取り返せる駒を、取られると損だと答えた", () => {
  const q = target("4k4/9/4r4/9/4S4/4P4/9/9/4K4 b - 1");
  assert.deepEqual(q.answers, []);
  assert.equal(after(q, ["5e"], ["5c"]).id, "recap");
});
test("取り合いが続いて損になる", () => {
  const q = target("4k4/9/4r4/4s4/4S4/4G4/9/9/4K4 b - 1");
  assert.equal(after(q, [], ["5d"]).id, "count");
});
test("あいだの駒、向き、動き方のまちがい", () => {
  const block = target("4k4/9/4r4/4P4/4S4/9/9/9/4K4 b - 1");
  assert.equal(after(block, ["5e", ...block.answers], ["5c"]).id, "block");
  const facing = target("4k4/9/9/9/4S4/4p4/9/9/3K5 b - 1");
  assert.equal(after(facing, ["5e"], ["5f"]).id, "facing");
  const move = target("4k4/9/9/9/3sS4/9/9/9/4K4 b - 1");
  assert.deepEqual([after(move, ["5e"], ["6e"]).id, after(move, ["5e"], ["6e"]).type], ["move", "silver"]);
  assert.equal(after(move, ["5e"], []).id, "guess");
});
test("ただで取られる歩をさわっても、まちがいにしない", () => {
  const q = target("4k4/9/4r4/9/4P4/9/9/9/3K5 b - 1");
  assert.deepEqual([q.answers, q.also], [[], ["5e"]]);
  assert.equal(check(q, ["5e"]), null);
});
test("玉の問題: 取られるマスを選んだ、動けるマスを見のがした", () => {
  const game = { moves: "7g7f 3c3d 5i5h 5a5b 2g2f 8c8d 2f2e 8d8e 9g9f 9c9d".split(" ") };
  const [q] = makeQuiz("king", [game], 1);
  assert.equal(after(q, q.answers.slice(1), []).id, "scan");
  assert.match(after(q, ["1a"], []).id, /move/);
});
test("駒の動きの問題", () => {
  const [q] = makeReach("bishop", [{ moves: HANG }], 1, () => 0);
  assert.equal(check(q, q.answers), null);
  assert.equal(check(q, q.answers.slice(0, -1)).cause.type, "bishop");
  assert.deepEqual(makeReach("king", [{ moves: HANG }], 1), []);
});
test("原因は、多い順に数える", () => {
  const [a, b] = tally([{ id: "scan" }, { id: "far", type: "bishop" }, { id: "far", type: "rook" }, { id: "far", type: "bishop" }]);
  assert.deepEqual([a.id, a.type, a.n, b.n], ["far", "bishop", 2, 1]);
  assert.equal(causeName(a), "角が、遠くまで届くこと");
});

// 思いちがいを1つだけ持つ生徒に解かせ、その思いちがいが、いちばん多い原因になるか
const rng = (seed) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const random = rng(7);
const games = Array.from({ length: 30 }, () => {
  const moves = [];
  while (moves.length < 60) {
    const legal = legalMoves(positionFrom(moves));
    if (legal.length === 0) break;
    moves.push(legal[Math.floor(random() * legal.length)]);
  }
  return { moves };
});
const SLIDERS = ["bishop", "rook", "lance", "horse", "dragon"];
const dist = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a.charCodeAt(1) - b.charCodeAt(1)));
const typeAt = (pos, q) => pos.board.listNonEmptySquares().filter((s) => s.usi === q).map((s) => pos.board.at(s).type)[0];
const STUDENTS = {
  far: { sees: (pos, s) => pseudo(pos, s).filter((q) => !SLIDERS.includes(typeAt(pos, q)) || dist(q, s) === 1), thinks: null },
  recap: { sees: pseudo, thinks: (seen) => seen.length > 0 },
  value: { sees: pseudo, thinks: (seen, guarded) => seen.length > 0 && !guarded },
};
for (const [id, { sees, thinks }] of Object.entries(STUDENTS)) {
  test(`思いちがいを当てる: ${id}`, () => {
    const causes = [];
    for (const quiz of makeQuiz("target", games, 60, random)) {
      const foe = quiz.view();
      const mine = foe.board.listSquaresByColor("black").map((s) => s.usi).filter((s) => typeAt(foe, s) !== "king");
      const picked = mine.filter((s) => {
        const seen = sees(foe, s);
        return thinks ? thinks(seen, pseudo(foe, s, "black").length > 0) : quiz.answers.includes(s) && seen.length > 0;
      });
      const r = check(quiz, picked);
      if (r) causes.push(r.cause ?? conclude(r.probe, sees(foe, r.probe.s)));
    }
    const top = tally(causes);
    assert.ok(causes.length >= 5, `間違い ${causes.length}`);
    const n = causes.filter((c) => c.id === id).length;
    console.log(id, `${n}/${causes.length}`, top.map((c) => `${c.id}${c.type ? `:${c.type}` : ""}=${c.n}`).join(" "));
    assert.ok(n / causes.length > 0.7);
  });
}
test("どの原因の文も、4行に収まる", () => {
  for (const id of ["target", "land", "take", "king", "mate"]) {
    for (const quiz of makeQuiz(id, games, 25, random)) {
      const squares = quiz.pos.board.listNonEmptySquares().map((s) => s.usi);
      const tries = [[], quiz.answers.slice(1), ...squares.slice(0, 20).map((s) => [...quiz.answers, s])];
      for (const picked of tries) {
        const r = check(quiz, picked);
        if (!r) continue;
        const causes = r.cause ? [r.cause] : [[], r.probe.answers, r.probe.answers.slice(1), squares.slice(0, 3)].map((t) => conclude(r.probe, t));
        for (const text of [r.probe?.talk ?? "", ...causes.map((c) => c.text)]) {
          assert.ok(!/undefined|null|NaN/.test(text), text);
          assert.ok(text.split("\n").reduce((n, l) => n + Math.ceil(l.length / 25), 0) <= 4, text);
        }
        for (const c of causes) assert.ok(causeName(c).length <= 24 && !/undefined/.test(causeName(c)));
      }
    }
  }
});
