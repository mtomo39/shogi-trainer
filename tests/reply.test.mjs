import { test } from "node:test";
import assert from "node:assert/strict";
import { REPLIES } from "../js/king-boards.mjs";
import { gradeReplies, levelOf, ownReplies, unpack, verdict, whyBad } from "../js/reply.mjs";
import { legalMoves, mateIn3, positionFrom } from "../js/rules.mjs";

const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0);
const BOARDS = REPLIES.map(unpack);

test("用意した盤は王手されていて、全部の受けに、助かるかだめかの答えがある", () => {
  for (const { moves, ok, bad, level } of BOARDS) {
    const pos = positionFrom(moves);
    assert.ok(pos.checked && pos.color === "black", moves.join(" "));
    assert.deepEqual([...ok, ...Object.keys(bad)].sort(), legalMoves(pos).sort());
    assert.ok(ok.length > 0 && Object.keys(bad).length >= ok.length);
    assert.equal(levelOf({ bad }), level);
  }
  for (const n of [1, 2, 3]) assert.ok(BOARDS.filter((b) => b.level === n).length >= 5, `むずかしさ${n}`);
});
test("詰まされる受けは本当に3手以内で詰み、良い受けは詰まない", () => {
  for (const { moves, ok, bad } of BOARDS) {
    for (const [m, b] of Object.entries(bad)) if (b.kind === "mated") {
      assert.ok(mateIn3(positionFrom([...moves, m])), m);
      assert.equal(legalMoves(positionFrom([...moves, m, ...b.line])).length, 0, m);
    }
    for (const m of ok) assert.equal(mateIn3(positionFrom([...moves, m])), null, m);
  }
});
test("だめな理由は、4行に収まる文で、最後まで見せる。かわりの手は言わない", () => {
  for (const { moves, bad } of BOARDS) for (const [m, b] of Object.entries(bad)) {
    const steps = whyBad(moves, m, b);
    assert.ok(steps.length > 0);
    for (const { text } of steps) { assert.ok(rows(text) <= 5, text); assert.doesNotMatch(text, /undefined|null|かわりに/); }
    if (b.kind === "mated") assert.match(steps.at(-1).text, /「詰み」/);
    else assert.ok(steps.some((s) => /点の損/.test(s.text)), m);
  }
});
test("受けの判定: 詰まされる手、駒の損、理由を言えない手を分ける", () => {
  const line = (cp, pv) => ({ score: { cp }, pv: pv.split(" ") });
  const moves = "7g7f 3c3d 1g1f 2b8h+ 7i8h".split(" ");
  const g = gradeReplies(moves, [line(100, "3a2b"), line(50, "8b4b"), { score: { mate: 2, win: false }, pv: ["4a3b", "B*5e"] }, { score: { mate: 8, win: false }, pv: ["5a5b", "B*5e"] }, line(-900, "7c7d 1i1h")]);
  assert.deepEqual(g.ok, ["3a2b", "8b4b"]);
  assert.deepEqual(g.bad, { "4a3b": { kind: "mated", line: ["B*5e"] } });
  assert.deepEqual(Object.keys(g.weak), ["5a5b", "7c7d"]);
  assert.equal(gradeReplies(moves, [{ score: { mate: 2, win: false }, pv: ["4a3b", "B*5e"] }]), null);
});
test("自分の盤は、王手の受けをまちがえた手から選ぶ", () => {
  const { moves, bad } = BOARDS[0], [move] = Object.keys(bad);
  const game = (kind, ply = moves.length) => ({ moves: [...moves, move], drops: [{ ply, move, kind }] });
  assert.deepEqual(ownReplies([game("mated"), game(null), game("missedMate")]).map((q) => q.kind), ["mated", null]);
  assert.deepEqual(ownReplies([game("mated", 0), { ...game("mated"), drops: null }]), []); // 王手でない盤と、解析の前の対局
});
test("終わりの見立ては、いちばん多い間違いと、相手の手を見つけられたかを言う", () => {
  const miss = (kind, drop, seen) => ({ kind, drop, seen });
  assert.match(verdict([])[0], /5つとも/);
  assert.match(verdict([miss("mated", true, true)]).join(), /持ち駒を見ましょう.*1回のうち1回、自分で/);
  assert.match(verdict([miss("mated", false, false)]).join(), /玉のそばへ.*0回しか/);
  assert.equal(verdict([miss("material", false, false)]).length, 1);
});

test("読み筋の末尾に指せない印があっても、理由を出せる", () => {
  assert.ok(whyBad(["7g7f", "3c3d"], "2g2f", { kind: null, line: ["8c8d", "rep_inf"] }).length > 0);
});
