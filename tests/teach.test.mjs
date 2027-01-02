import test from "node:test";
import assert from "node:assert/strict";
import { describe, explain, hint, surelyGains } from "../js/teach.mjs";
import { positionFrom } from "../js/rules.mjs";

const MATE_IN_1 = "2h4h 5c5d 2g2f 6a6b 4h1h 2c2d 5i5h 4c4d 7g7f 8b9b 8h4d 4a3b 6i7h 1c1d 4d6b+ 5a4a".split(" "); // G*5b で詰み
const LOSE_IN_1 = "5g5f 4a3b 7i7h 3c3d 6i5h 2b7g 5h6h 1a1b 5i5h 8b9b 4g4f 7g8h+ 6h5g 8h7h 2h4h B*2e".split(" "); // 5h5i だと 2e6i+ で詰み
// 守っていた駒を動かす例と、通り道をふさいでいた駒を動かす例
const WALL = {"moves":["7i7h","2c2d","2h6h","5a5b","6h5h","6a5a","2g2f","3c3d"],"move":"7g7f","take":"2b8h"};
const GUARD = {"moves":["8g8f","8b7b","7g7f","3a4b","8h3c+","2a3c","5i5h","B*8h","4i4h","8h7i","8i7g","S*3d","6i6h","6c6d"],"move":"5h4i","take":"7i6h"};
const OPEN = ["7g7f", "3c3d"];
const drop = (o) => ({ ply: 2, move: "8h4d", drop: 800, kind: "material", best: ["2g2f"], line: ["2b4d", "2g2f"], ...o });

const all = (e) => e.steps.map((s) => s.text).join("\n");

test("手を、だれがどの駒をどうしたかの文で言う", () => {
  assert.equal(describe(positionFrom(OPEN), "2g2f"), "あなたは、2七の歩を2六に動かしました。");
  assert.equal(describe(positionFrom([...OPEN, "8h4d"]), "2b4d"), "相手は、2二の角で、あなたの4四の角を取りました。");
  assert.equal(describe(positionFrom(OPEN), "8h2b+"), "あなたは、8八の角で、相手の2二の角を取って、成りました。");
  assert.equal(describe(positionFrom([...OPEN, "8h2b+", "3a2b"]), "B*5e"), "あなたは、持ち駒の角を5五に打ちました。");
  assert.equal(describe(positionFrom(OPEN), "2g2f", false), "あなたは、2七の歩を2六に動かします。");
});
test("駒損: 来られる理由、取り返せない理由、点数、原因、かわりの手、合言葉を順に話す", () => {
  const e = explain(OPEN, drop());
  assert.equal(e.title, "角をただで取られた");
  const [did, look, taken, back, points, cause, best, tip] = e.steps;
  assert.equal(e.steps.length, 8);
  assert.match(did.text, /3手目.*8八の角を4四に動かしました/s);
  assert.match(look.text, /2二の角.*角は、ななめに、何マスでも進めます.*4四/s);
  assert.deepEqual(look.marks, { "2b": "missed", "4d": "pick" });
  assert.match(taken.text, /相手の持ち駒/);
  assert.match(back.text, /4四に行けるあなたの駒は、ひとつもありません/);
  assert.match(points.text, /取られた駒：角8点\n取った駒：なし\n.*8点の損/);
  assert.match(cause.text, /4四.*相手の2二の角が来られるマス/s);
  assert.match(best.text, /2七の歩を2六に動かします.*ただで取られる駒はありません/s);
  assert.match(tip.text, /動かす先に、相手は来られる？/);
});
test("駒損: 前からねらわれていた", () => {
  const e = explain([...OPEN, "8h4d", "9c9d"], drop({ ply: 4, move: "9g9f", best: ["4d8h"], line: ["2b4d"] }));
  assert.match(all(e), /もう、ねらわれていました.*ねらわれている駒は、ない？/s);
});
test("駒損: 守っていた駒を動かした、かべを動かした", () => {
  const guard = explain(GUARD.moves, drop({ ply: GUARD.moves.length, move: GUARD.move, best: [], line: [GUARD.take] }));
  assert.match(all(guard), /守っていました/);
  const wall = explain(WALL.moves, drop({ ply: WALL.moves.length, move: WALL.move, best: [], line: [WALL.take] }));
  assert.match(all(wall), /かべ/);
});
test("駒損: 取り返せたぶんも点数でくらべる", () => {
  const swap = explain([...OPEN, "2g2f", "4c4d"], drop({ ply: 4, move: "8h4d", line: ["2b4d"], best: ["2f2e"] }));
  assert.equal(swap.title, "角を取られた（代わりに取れたのは歩）");
  assert.match(all(swap), /取った駒：歩1点\n.*7点の損/);
});
test("読み筋に駒損が出てこなくても止まらない", () => {
  const e = explain(OPEN, drop({ move: "2g2f", line: ["8c8d"], best: [] }));
  assert.equal(e.title, "駒を損する手");
  assert.ok(e.steps.every((s) => s.text && positionFrom(s.moves)));
});
test("詰みの見逃しは、詰みの手順と、逃げられない理由を見せる", () => {
  const e = explain(MATE_IN_1, { ply: 16, move: "9g9f", drop: 2000, kind: "missedMate", best: ["G*5b"], line: [] });
  assert.equal(e.title, "詰みを見逃した");
  assert.match(all(e), /相手の玉は、どこへ逃げても取られます/);
});
test("詰まされる手は、最後まで見せて、負けの理由を言う", () => {
  const e = explain(LOSE_IN_1, { ply: 16, move: "5h5i", drop: 2000, kind: "mated", best: ["2g2f"], line: ["2e6i+"] });
  assert.equal(e.title, "玉が詰まされる手");
  assert.match(all(e), /王手.*あなたの玉は、どこへ逃げても取られます/s);
});
test("得して取れる駒を取らなかったときは、そう教える", () => {
  const moves = ["7g7f", "3c3d", "2g2f", "2b5e"];
  const e = explain(moves, drop({ ply: 4, kind: null, move: "9g9f", best: ["8h5e"], line: ["5e8h+"] }));
  assert.equal(e.title, "角を取れたのに、取らなかった");
  assert.match(all(e), /相手の5五の角.*8八の角/s);
});
test("かわりの手と見くらべて、理由の1つを言う", () => {
  const n = (moves, o) => explain(moves, drop({ ply: moves.length, kind: null, ...o }));
  // 相手に成りこまれる
  const enter = n(["7g7f", "3c3d", "8h7g", "9c9d"], { move: "7g6h", line: ["2b9i+"], best: ["2g2f"] });
  assert.equal(enter.title, "相手の角に成りこまれる手");
  assert.match(all(enter), /馬は、ななめに何マスでも/);
  // 自分が成るチャンス
  const own = n(["7g7f", "3c3d", "2g2f", "2b3c", "2f2e", "3c4b"], { move: "9g9f", line: ["8c8d"], best: ["8h3c+"] });
  assert.equal(own.title, "角が成るチャンスをのがした");
  // 王手される
  const check = n(["5g5f", "5c5d", "5i5h", "8b5b"], { move: "9g9f", line: ["5d5e", "5f5e", "5b5e"], best: ["5h6h"] });
  assert.equal(check.title, "玉が王手される手");
  for (const e of [enter, own, check]) assert.match(all(e), /理由の1つ/);
});
test("理由を盤から言えない手は、そう言う", () => {
  const e = explain(OPEN, drop({ kind: null, move: "9g9f", line: ["8c8d"] }));
  assert.equal(e.title, "もっと良い手があった");
  assert.match(all(e), /何手も先/);
  assert.equal(e.vague, true);
  assert.doesNotMatch(all(e), /相手は、/); // 読み筋を、理由なしで見せない
});
test("ヒントはレベルが上がるほど減る", () => {
  const drill = { moves: OPEN, kind: "material" };
  assert.match(hint(1, drill, drop()), /8八の角を4四に動かしました.*角をただで取られた/s);
  assert.match(hint(3, drill, drop()), /駒/);
  assert.doesNotMatch(hint(3, drill, drop()), /角/);
  assert.equal(hint(5, drill, drop()), "");
  assert.ok(hint(1, drill, undefined)); // 元の対局がなくても出る
});
test("どの画面の文も、4行に収まる長さ", () => {
  const cases = [explain(OPEN, drop()), explain(["7g7f", "3c3d", "8h7g", "9c9d"], drop({ ply: 4, kind: null, move: "7g6h", line: ["2b9i+"], best: ["2g2f"] })),
    explain(LOSE_IN_1, { ply: 16, move: "5h5i", drop: 2000, kind: "mated", best: ["2g2f"], line: ["2e6i+"] })];
  for (const { text } of cases.flatMap((e) => e.steps)) {
    assert.ok(text.split("\n").reduce((n, l) => n + Math.ceil(l.length / 25), 0) <= 4, text);
  }
});

test("駒のドリルは、いちばん良い手をさがすと言う", () =>
  assert.match(hint(3, { kind: "material", moves: OPEN }), /いちばん良い手/));

test("駒を得する手順は、相手がどう受けても得できるときだけ見せ、そのことを言う", () => {
  const moves = "8g8f 3c3d 3i4h 5a5b 3g3f 2a3c 5i5h 3c2e".split(" "); // 2五の桂は、2六の歩でねらうと逃げられない
  assert.equal(surelyGains(positionFrom(moves), "2g2f"), true);
  const e = explain(moves, drop({ ply: 8, kind: null, move: "9g9f", line: ["8c8d"], best: ["2g2f", "8c8d", "2f2e"] }));
  assert.equal(e.title, "桂を取るチャンスをのがした");
  assert.match(all(e), /相手の手を全部調べました。どう指しても/);
  for (const { text } of e.steps) assert.ok(text.split("\n").reduce((n, l) => n + Math.ceil(l.length / 25), 0) <= 4, text);
  assert.equal(surelyGains(positionFrom(OPEN), "2g2f"), false);
  // 相手がわざと角を渡すだけの手順は、チャンスとは言わない
  const gift = explain(OPEN, drop({ kind: null, move: "9g9f", line: ["8c8d"], best: ["2g2f", "2b5e", "8h5e"] }));
  assert.equal(gift.vague, true);
  assert.doesNotMatch(all(gift), /5五/);
});
test("読み筋の中で後から打った駒を取られても、今の手で取られたとは言わない", () => {
  const e = explain(OPEN, drop({ move: "9g9f", line: ["8c8d", "8h4d", "2b4d"], best: ["2g2f"] }));
  assert.doesNotMatch(e.title, /取られた/);
  assert.equal(e.vague, true);
});
test("取られそうな駒をそのままにした手は、その駒を見せる", () => {
  const moves = "2g2f 3c3d 7g7f 2b8h+ 9g9f 9c9d".split(" ").slice(0, 4); // 8八に馬。7九の銀などが、ねらわれている
  const e = explain(moves, drop({ ply: 4, kind: null, move: "9g9f", best: ["7i8h"], line: ["8h9i"] }));
  assert.equal(e.title, "角を取れたのに、取らなかった".replace("角", "馬"));
  const stuck = "7g7f 3c3d 2g2f 4c4d 8h4d 9c9d".split(" ");
  const f = explain(stuck, drop({ ply: 6, kind: null, move: "9g9f", best: ["4d8h"], line: ["8c8d"] }));
  assert.equal(f.title, "取られそうな角を、そのままにした");
  assert.match(all(f), /4四の角は、すぐには損をしません/);
});
test("成った駒をすぐ取られた手は、そう言う", () => {
  const moves = "2g2f 8c8d 2f2e 9c9d 2e2d 1c1d 2d2c+ 8d8e".split(" ");
  const e = explain(moves, drop({ ply: 8, kind: null, move: "2c3b", best: ["2c2b"], line: ["4a3b"] }));
  assert.doesNotMatch(all(e), /null|undefined/);
  const f = explain("2g2f 8c8d 2f2e 9c9d 2e2d 1c1d 2d2c+ 4a5b".split(" "), drop({ ply: 8, kind: null, move: "2c3c", best: [], line: ["2b3c"] }));
  assert.equal(f.title, "と金を取られた");
  assert.match(all(f), /動かす先に、相手は来られる？/);
});
test("解き直す問題の理由は言うが、答えの手は盤にも文にも出さない", () => {
  const cases = [
    [OPEN, { move: "8h4d" , kind: "material" }],
    [["7g7f", "3c3d", "2g2f", "2b5e"], { move: "9g9f", best: ["8h5e"], line: ["5e8h+"] }],
    [["7g7f", "3c3d", "2g2f", "2b3c", "2f2e", "3c4b"], { move: "9g9f", line: ["8c8d"], best: ["8h3c+"] }],
    ["8g8f 3c3d 3i4h 5a5b 3g3f 2a3c 5i5h 3c2e".split(" "), { move: "9g9f", line: ["8c8d"], best: ["2g2f", "8c8d", "2f2e"] }],
    ["7g7f 3c3d 2g2f 2b8h+".split(" "), { move: "9g9f", best: ["7i8h"], line: ["8h9i"] }],
    [MATE_IN_1, { move: "9g9f", kind: "missedMate", best: ["G*5b"], line: [] }],
    [OPEN, { move: "9g9f", line: ["8c8d"] }],
  ];
  for (const [moves, o] of cases) {
    const d = drop({ ply: moves.length, kind: null, ...o }), e = explain(moves, { ...d, hide: true });
    assert.ok(e.steps.length > 1);
    assert.ok(e.steps.every((s) => s.moves[moves.length] !== d.best[0]), e.title);
    assert.doesNotMatch(all(e), /かわりの手だけ|こうすれば|こう指せました|青い駒|だから、取りに行けました/);
  }
});
