import test from "node:test";
import assert from "node:assert/strict";
import { BOGIN } from "../js/bogin.mjs";
import { AIMS, askJudge, castle, gradeAim, judgeAttack, lane, nextAim, serves, tacticOn, tellJudge } from "../js/goal.mjs";
import { MIGI } from "../js/migi.mjs";
import { legalMoves, positionFrom } from "../js/rules.mjs";
import { SHAPES } from "../js/switch.mjs";

const split = (text) => text.split(" ").filter(Boolean);
const line = (usi, cp = 0) => ({ score: { cp }, pv: [usi] });
const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0);
const WEAK = split("2g2f 8c8d 2f2e 4a3b 6i7h 8d8e 3i3h 7a6b 3h2g 5c5d 2g2f 6a5b"); // 2筋の守りは、歩と金
const FIRM = split("2g2f 3c3d 2f2e 2b3c 6i7h 3a2b 3i3h 4a3b 3h2g 8c8d 2g2f 8d8e"); // 歩、角、銀、金

test("入口へ来られる駒を、両方数える。うしろの飛車も、進む途中の銀も数える", () => {
  const weak = lane(BOGIN, positionFrom(WEAK)), firm = lane(BOGIN, positionFrom(FIRM));
  assert.deepEqual(weak.mine.sort(), ["2e", "2f", "2h"]);
  assert.deepEqual(weak.foe.sort(), ["2c", "3b"]);
  assert.deepEqual(firm.foe.sort(), ["2b", "2c", "3b", "3c"]);
});
test("右四間は、4六の歩と、そのうしろの飛車も数える", () => {
  const pos = positionFrom(split("4g4f 8c8d 2h4h 4a3b 6i7h 8d8e 7g7f 7c7d 3i3h 9c9d 3h4g 7a6b 4g5f 1c1d"));
  assert.deepEqual(lane(MIGI, pos).mine.sort(), ["4f", "4h", "5f", "8h"]);
  assert.deepEqual(lane(MIGI, pos).foe.sort(), ["3b", "4c"]);
});
test("多ければ続ける、多くなければ変える", () => {
  const go = judgeAttack(BOGIN, positionFrom(WEAK), { goal: "file2", move: "2f1e" }, [line("2f1e", 280)]);
  assert.deepEqual([go.ask, go.go, go.quiz], [true, true, true]);
  assert.match(tellJudge(go).text, /青が3枚、相手の赤が2枚.*だから、続けます/s);
  const stop = judgeAttack(BOGIN, positionFrom(FIRM), { goal: "file3", move: "3g3f" }, [line("3g3f", -80)]);
  assert.deepEqual([stop.ask, stop.go, stop.quiz], [true, false, true]);
  assert.match(tellJudge(stop).text, /だから、攻め方を変えます/);
  for (const v of [go, stop]) for (const { text } of [askJudge(v), tellJudge(v)]) assert.ok(rows(text) <= 4, text);
});
test("数の答えと読みが合わないときは、問題にせず、そのとおりに言う", () => {
  const v = judgeAttack(BOGIN, positionFrom(WEAK), { goal: "defend", move: "7g7f" }, [line("7g7f", 0)]);
  assert.deepEqual([v.more, v.go, v.quiz], [true, false, false]);
  assert.match(tellJudge(v).text, /数は足りています。でも、今すぐ攻めると損/);
});
test("攻める前は、まだ見分けない", () => {
  const moves = split("2g2f 8c8d 2f2e 4a3b");
  assert.equal(judgeAttack(BOGIN, positionFrom(moves), { goal: "gold", move: "6i7h" }, [line("6i7h")]).ask, false);
});
test("練習で「変える」と教えた形は、ここでも続けない", () => {
  for (const text of SHAPES.change) {
    const pos = positionFrom(split(text));
    assert.equal(judgeAttack(BOGIN, pos, { goal: "file3", move: "3g3f" }, [line("3g3f")])?.go ?? false, false);
  }
});
test("今の戦法は、飛車の筋と進めた歩でわかる。駒を得したら終わり", () => {
  assert.equal(tacticOn(positionFrom(WEAK)), BOGIN);
  assert.equal(tacticOn(positionFrom(split("4g4f 8c8d 2h4h 7c7d"))), MIGI);
  assert.equal(tacticOn(positionFrom([])), null);
  assert.equal(tacticOn(positionFrom([]), MIGI), MIGI);
  assert.equal(tacticOn(positionFrom(split("2g2f 3c3d 7g7f 1c1d 8h2b+ 1d1e")), BOGIN), null);
});
test("急ぐことがなければ、玉を守りの中へ入れるのを目標にする", () => {
  const aim = nextAim(split("7g7f 3c3d"), [line("5i6h", 20), line("9g9f", 0)]);
  assert.deepEqual([aim.id, aim.move, aim.name], ["king", "5i6h", "玉を、守りの中へ入れる"]);
  assert.equal(castle(positionFrom([])).far, 1);
});
test("目標に近づく手でも、大きく劣る手はすすめない", () => {
  assert.notEqual(nextAim(split("7g7f 3c3d"), [line("2g2f", 200), line("5i6h", 0)]).move, "5i6h");
});
test("戦法の途中なら、その目標を使う", () => {
  const aim = nextAim([], [line("7g7f"), line("2g2f")], BOGIN, { goal: "pawn", move: "2g2f" });
  assert.deepEqual([aim.name, aim.move, aim.id], ["歩を2五へ", "2g2f", "attack"]);
});
test("ねらいと手が合うかを、盤で確かめる", () => {
  const moves = split("7g7f 3c3d");
  assert.equal(serves(moves, "8h2b+", "take").ok, true);
  assert.equal(serves(moves, "9g9f", "take").ok, false);
  assert.equal(serves(moves, "9g9f", "king").ok, false);
  assert.equal(serves(moves, "5i6h", "king").ok, true);
  assert.match(serves(moves, "9g9f", "save").text, /取られて損する駒は、ありませんでした/);
  assert.equal(serves(split("7g7f 3c3d 2g2f 2b8h+"), "7i8h", "save").ok, true); // 馬を取れば、ほかの駒も助かる
});
test("ねらいの評価は、ねらいが盤に合うか、手がねらいに合うかを分けて言う", () => {
  const best = { id: "king", name: "玉を守る形", why: "理由です。", urgent: false };
  assert.match(gradeAim("king", { ok: true, text: "よくなりました。" }, best, false).title, /ねらいに合った手です/);
  assert.match(gradeAim("king", { ok: false, text: "近づいていません。" }, best, true).title, /手が合っていません/);
  assert.match(gradeAim("king", { ok: true, text: "よくなりました。" }, best, true).title, /手に問題があります/);
  assert.match(gradeAim("take", { ok: false, text: "ありません。" }, best, false).title, /見直しましょう/);
  assert.match(gradeAim("take", { ok: true, text: "取れます。" }, { ...best, urgent: true }, false).title, /先にすること/);
  assert.match(gradeAim("none", { ok: false, text: "" }, best, false).text, /この盤の目標は「玉を守る形」でした/);
});
test("どんな盤でも止まらず、おかしな文を出さない", () => {
  let seed = 9;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const moves = [];
  for (let i = 0; i < 90; i++) {
    const legal = legalMoves(positionFrom(moves));
    if (legal.length === 0) break;
    const usi = legal[Math.floor(random() * legal.length)];
    if (i % 2 === 0) {
      const best = nextAim(moves, [line(usi), ...legal.slice(0, 4).map((m) => line(m))]);
      for (const aim of Object.keys(AIMS)) {
        const served = serves(moves, usi, aim), { title, text } = gradeAim(aim, served, best, false);
        assert.doesNotMatch(title + text, /undefined|null|NaN|false|true/);
        assert.ok(rows(text) <= 6, text);
      }
    }
    moves.push(usi);
  }
});
