import { test } from "node:test";
import assert from "node:assert/strict";
import { legalMoves, mateIn1, mateIn3 } from "../js/rules.mjs";
import { TSUME } from "../js/tsume-boards.mjs";
import { after, boardOf, canCheck, createDeck, judge, tsumeVerdict } from "../js/tsume.mjs";

const mated = (pos) => pos.checked && legalMoves(pos).length === 0;

test("答えの手順は5手で、最後は詰みになり、持ち駒が余らない", () => {
  assert.ok(TSUME.length >= 120);
  assert.equal(new Set(TSUME.map((q) => q.sfen)).size, TSUME.length);
  for (const q of TSUME) {
    const line = q.line.split(" ");
    let pos = boardOf(q);
    assert.ok(pos.color === "black" && !pos.checked, q.sfen);
    line.forEach((usi, i) => {
      assert.ok(legalMoves(pos).includes(usi), `${q.sfen} ${usi}`);
      if (i % 2 === 0) assert.equal(judge(pos, usi, { q, ply: i }).ok, true, `${q.sfen} ${usi}`);
      pos = after(pos, usi);
    });
    assert.equal(line.length, 5);
    assert.ok(mated(pos) && !line[4].startsWith("P*"));
    assert.equal(pos.blackHand.counts.reduce((sum, { count }) => sum + count, 0), 0, q.sfen);
  }
});
test("1手目の王手は、答えのほかは全部、助かる受けを持っている", () => {
  for (const q of TSUME) {
    const pos = boardOf(q), wrong = new Map(q.wrong.split(",").filter(Boolean).map((w) => w.split(" ")));
    for (const usi of legalMoves(pos)) {
      const next = after(pos, usi);
      if (!next.checked || usi === q.line.split(" ")[0]) continue;
      if (legalMoves(next).length === 0) { assert.ok(usi.startsWith("P*")); continue; }
      assert.ok(legalMoves(next).includes(wrong.get(usi)), `${q.sfen} ${usi}`);
    }
  }
});
// 道具とは別の調べ方（アプリの規則）で確かめる。時間がかかるので、段階ごとに1問ずつ
test("相手がどう受けても、残りは3手で詰む。だめな王手は、受けのあと3手では詰まない", () => {
  for (const level of [1, 2, 3]) {
    const q = TSUME.find((x) => x.level === level), pos = boardOf(q), [first] = q.line.split(" ");
    const next = after(pos, first);
    for (const reply of legalMoves(next)) assert.ok(mateIn3(after(next, reply)), `${q.sfen} ${reply}`);
    const [usi, save] = q.wrong.split(",")[0].split(" ");
    assert.equal(mateIn3(after(after(pos, usi), save)), null);
  }
});
test("手の判定は、王手でない手、助かる受けがある王手、詰む手を分ける", () => {
  const q = TSUME[0], pos = boardOf(q), line = q.line.split(" ");
  const quiet = legalMoves(pos).find((m) => !after(pos, m).checked);
  assert.deepEqual(judge(pos, quiet, { q, ply: 0 }), { ok: false, why: "quiet" });
  const [usi, save] = q.wrong.split(",")[0].split(" ");
  assert.deepEqual(judge(pos, usi, { q, ply: 0 }), { ok: false, why: "saved", save });
  const third = after(after(pos, line[0]), line[1]), bad = legalMoves(third).find((m) => { const n = after(third, m); return n.checked && legalMoves(n).some((r) => !mateIn1(after(n, r))); });
  if (bad) assert.equal(judge(third, bad, { q, ply: 2 }).why, "saved");
});
test("王手できる手があるかを調べる", () => {
  assert.equal(canCheck(boardOf(TSUME[0])), true);
  assert.equal(canCheck(boardOf({ sfen: "8k/9/9/9/9/9/9/9/4P4 b 2r2b4g4s4n4l17p 1" })), false);
});
test("問題は、同じ段階を一巡するまで、くり返さない", () => {
  const draw = createDeck(), all = TSUME.filter((q) => q.level === 1), seen = new Set();
  for (let i = 0; i < Math.floor(all.length / 5); i++) for (const q of draw(1)) { assert.equal(q.level, 1); assert.ok(!seen.has(q)); seen.add(q); }
  assert.equal(draw(1).length, 5);
});
test("終わりの見立ては、まちがえた手数ごとに言う", () => {
  assert.match(tsumeVerdict([])[0], /全部/);
  assert.match(tsumeVerdict([], true)[0], /ヒントを見ずに/);
  assert.equal(tsumeVerdict([0, 0, 2]).length, 2);
  assert.match(tsumeVerdict([0, 0, 2])[0], /1手目で、2回/);
});
