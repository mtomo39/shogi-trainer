import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { BOGIN } from "../js/bogin.mjs";
import { achieved, findStop, foeMove, goalsMet, guide, makePlan, nextGoal, SEARCH, tell, threats, WORDS, wordsIn } from "../js/tactic.mjs";
import { Engine } from "../js/engine.mjs";
import { describe } from "../js/teach.mjs";
import { balance, positionFrom } from "../js/rules.mjs";

const real = new Engine(createRequire(import.meta.url)("../engine/yaneuraou.k-p.js"));
after(() => real.dispose());
const { goals: GOALS, INTRO, lesson, OPENING, review } = BOGIN;
const split = (text) => text.split(" ").filter(Boolean);
const goal = (text) => nextGoal(BOGIN, positionFrom(split(text)));

test("目標は、盤だけから上の順に決まる", () => {
  assert.equal(goal(""), "pawn");
  assert.equal(goal("2g2f 8c8d"), "pawn");
  assert.equal(goal("2g2f 8c8d 2f2e 7c7d"), "rook");
  assert.equal(goal("2g2f 8c8d 2f2e 4a3b"), "gold");
  assert.equal(goal("2g2f 8c8d 2f2e 4a3b 6i7h 8d8e"), "silver");
  assert.equal(goal("2g2f 8c8d 2f2e 4a3b 6i7h 8d8e 3i3h 7a6b 3h2g 5c5d 2g2f 6a5b"), "file2");
  assert.equal(goal("2g2f 3c3d 2f2e 2b3c 6i7h 3a2b 3i3h 4a3b 3h2g 8c8d 2g2f 5c5d"), "file3");
});
test("手の順番が違っても、同じ盤なら同じ目標", () => {
  assert.equal(goal("6i7h 4a3b 2g2f 8c8d 2f2e 8d8e"), "silver");
});
test("8六に相手の歩が来たら、先に守る", () => {
  assert.equal(goal("2g2f 8c8d 2f2e 8d8e 3i3h 8e8f"), "defend");
});
test("王手されたら先に受け、玉のマスを示す", () => {
  const checked = split("7g7f 3c3d 5g5f 2b8h+ 7i8h B*7g");
  assert.equal(goal(checked.join(" ")), "defend");
  assert.deepEqual(threats(positionFrom(checked)), ["5i"]);
});
test("飛車が成って残れば成功", () => {
  const m = split("2g2f 8c8d 2f2e 7c7d 2e2d 2c2d 2h2d 1c1d 2d2c+ 8d8e");
  assert.equal(achieved(BOGIN, m, "open"), "dragon");
  assert.equal(achieved(BOGIN, m.slice(0, 8), "open"), null);
});
test("駒を3点以上得したら成功。取り返される形なら、まだ決めない", () => {
  const m = split("7g7f 3c3d 2g2f 4a3b 8h2b+");
  assert.equal(achieved(BOGIN, [...m, "8c8d", "2b8h", "8d8e"], "gold"), "gain"); // 角を取って、馬を引いた
  assert.equal(achieved(BOGIN, [...m, "3a2b"], "gold"), null);
});
test("3筋の攻めは、正しく守る相手のときだけ成功にする", () => {
  const m = split("2g2f 3c3d 2f2e 2b3c 6i7h 3a2b 3i3h 4a3b 3h2g 8c8d 2g2f 5c5d 3g3f 7a6b 3f3e 7c7d 3e3d 3c4b");
  assert.equal(achieved(BOGIN, m, "solid"), "file3");
  assert.equal(achieved(BOGIN, m, "gold"), null);
  assert.equal(achieved(BOGIN, m.slice(0, 14), "solid"), null);
});
test("駒の点数の差は、初期局面で0、取った駒は2倍で動く", () => {
  assert.equal(balance(positionFrom([])), 0);
  assert.equal(balance(positionFrom(split("2g2f 8c8d 2f2e 7c7d 2e2d 1c1d 2d2c+"))), 2);
});
test("目標の名前と説明に、英字や空の値が出ない", () => {
  for (const [id, { name, why, moves }] of Object.entries(GOALS)) {
    assert.ok(name, id);
    assert.doesNotMatch(name + why + Object.values(moves).join(""), /[a-z]|null|undefined/i, id);
  }
});

const line = (usi, cp) => ({ score: { cp }, pv: usi ? [usi] : [] });
test("金だけの相手は、2手目に3二金を指す", () => {
  assert.equal(foeMove(BOGIN, split("2g2f 8c8d 2f2e"), "gold", makePlan(BOGIN, "gold"), [line("3c3d", 50)]), "4a3b");
});
test("駒を取られた直後は、決めた手より最善手", () => {
  const m = split("2g2f 8c8d 2f2e 4a3b 2e2d 2c2d 2h2d");
  assert.equal(foeMove(BOGIN, m, "gold", makePlan(BOGIN, "gold"), [line("P*2c", 80)]), "P*2c");
});
test("王手された時と、駒が四段目に来た時も、決めた手を使わない", () => {
  assert.equal(foeMove(BOGIN, split("7g7f 3c3d 8h4d"), "gold", makePlan(BOGIN, "gold"), [line("2b4d", 800)]), "2b4d");
  assert.equal(foeMove(BOGIN, split("2g2f 8c8d 2f2e 4a3b 2e2d"), "gold", makePlan(BOGIN, "gold"), [line("2c2d", 80)]), "2c2d");
});
test("指さない手は避ける。それしか候補になければ、最善手を指す", () => {
  const m = split("2g2f 8c8d 2f2e 7c7d 2e2d 2c2d 2h2d");
  assert.equal(foeMove(BOGIN, m, "open", makePlan(BOGIN, "open"), [line("P*2c", 90), line("4a3b", 10)]), "P*2c");
  assert.equal(foeMove(BOGIN, m, "open", makePlan(BOGIN, "open"), [line("P*2c", 90), line("8d8e", -200)]), "8d8e");
});
test("正しく守る相手は、決めた手が250点以上悪ければ最善手", () => {
  const at = (gap) => foeMove(BOGIN, ["2g2f"], "solid", makePlan(BOGIN, "solid"), [line("8c8d", 0), line("3c3d", -gap)]);
  assert.equal(at(249), "3c3d");
  assert.equal(at(250), "8c8d");
});
test("決めた手の順番は、遅らせてはいけない手を動かさずに入れ替える", () => {
  const low = () => 0;
  const falling = () => { let n = 1; return () => (n -= 0.05); };
  assert.deepEqual(makePlan(BOGIN, "gold", low), makePlan(BOGIN, "gold", falling()));
  assert.equal(makePlan(BOGIN, "open", falling())[0], "8c8d");
  assert.notDeepEqual(makePlan(BOGIN, "open", low), makePlan(BOGIN, "open", falling()));
  assert.deepEqual(makePlan(BOGIN, "solid", low).slice(0, 5), split("3c3d 2b3c 3a2b 4a3b 8c8d"));
  assert.equal(new Set(makePlan(BOGIN, "solid", low)).size, 10);
});

test("角をただで捨てると止まり、答えは3三", async () => {
  const m = split("7g7f 8c8d 8h3c+");
  const { lines } = await real.search(m, SEARCH);
  const { quiz } = await findStop(m, lines[0], real);
  assert.deepEqual(quiz.answers, ["3c"]);
  assert.equal(quiz.owner, "black");
});
test("損のない手は止めない", async () => {
  for (const m of [["2g2f"], ["9g9f"]]) assert.equal(await findStop(m, (await real.search(m, SEARCH)).lines[0], real), null);
});
test("8七に成りこまれる手は、手順を見せる", async () => {
  const m = split("2g2f 8c8d 2f2e 8d8e 2e2d 8e8f 3i3h");
  const engine = (cp) => ({ search: async (moves) => ({ lines: [line("", moves.length === m.length ? cp : 0)] }) });
  const stop = await findStop(m, line("", 400), engine(400));
  assert.equal(stop.title, "8筋を破られる手");
  assert.ok(stop.steps.some((s) => s.moves.at(-1) === "8f8g+" && s.marks["8g"] === "missed"));
  assert.equal(await findStop(m, line("", 299), engine(299)), null);
});
test("案内する手が止める手なら、最善手に替えて先に守る", async () => {
  const m = split("2g2f 3c3d 2f2e 2b3c 6i7h 3a2b 3i3h 4a3b 3h2g 8c8d 2g2f 5c5d");
  const calm = { search: async () => ({ lines: [line("", 0)] }) };
  const mate = { search: async (moves) => ({ lines: [moves.at(-1) === "3g3f" ? { score: { mate: 1, win: true }, pv: [] } : line("", 0)] }) };
  assert.deepEqual(await guide(BOGIN, m, [line("5i6h", 20)], calm), { goal: "file3", move: "3g3f" });
  assert.deepEqual(await guide(BOGIN, m, [line("5i6h", 20)], mate), { goal: "defend", move: "5i6h" });
});
test("先に守るときは、エンジンの最善手を案内する", async () => {
  const m = split("2g2f 8c8d 2f2e 8d8e 3i3h 8e8f");
  assert.deepEqual(await guide(BOGIN, m, [line("8g8f", 0)], null), { goal: "defend", move: "8g8f" });
});
test("大きく悪くなる手は、駒損が見えなくても案内しない", async () => {
  const m = split("2g2f 3c3d 2f2e 2b3c 6i7h 3a2b 3i3h 4a3b 3h2g 8c8d 2g2f 5c5d");
  const after = (cp) => ({ search: async (moves) => ({ lines: [line("", moves.at(-1) === "3g3f" ? cp : 0)] }) });
  assert.equal((await guide(BOGIN, m, [line("5i6h", 100)], after(199))).move, "3g3f");
  assert.equal((await guide(BOGIN, m, [line("5i6h", 100)], after(200))).move, "5i6h");
});
test("最善手より大きく下がっても、はっきり有利なままで駒も損しない手なら、案内する", async () => {
  const m = split("2g2f 8c8d 2f2e 7c7d");
  const after = (cp) => ({ search: async () => ({ lines: [line("", cp)] }) });
  assert.equal((await guide(BOGIN, m, [line("7g7f", 1200)], after(-300))).move, "2e2d");
  assert.equal((await guide(BOGIN, m, [line("7g7f", 1200)], after(-299))).move, "7g7f");
});
test("どの相手も、飛車を横へ動かさない", () => {
  for (const foe of ["open", "gold", "solid"]) {
    assert.equal(foeMove(BOGIN, split("2g2f 8c8d 2f2e 8d8e 2e2d"), foe, [], [line("8b2b", 50), line("8b8d", 10)]), "8b8d", foe);
  }
});

const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0); // 1行に25字
test("言葉は、文の中から見つける", () => {
  assert.deepEqual(wordsIn("歩を2五へ"), ["square"]);
  assert.deepEqual(wordsIn("3筋を攻める"), ["file3"]);
  assert.deepEqual(wordsIn("2筋で成ります"), ["file2", "promote"]);
  assert.deepEqual(wordsIn("次の目標"), []);
});
test("言葉の説明も、目標の説明と指す手も、4行に収まる", () => {
  for (const { title, text, marks } of Object.values(WORDS)) {
    assert.ok(rows(text) <= 4, title);
    assert.ok(marks.length > 0, title);
  }
  const m = split("2g2f 8c8d 2f2e 7c7d 2e2d 2c2d 2h2d 1c1d");
  const longest = describe(positionFrom(m), "2d2c+", false);
  for (const [id, { why, moves }] of Object.entries(GOALS)) {
    for (const reason of [why, ...Object.values(moves)]) assert.ok(rows(`${reason}\n${longest}`) <= 4, `${id}: ${reason}`);
  }
  assert.equal(WORDS.file2.marks.length, 9);
  assert.equal(WORDS.promote.marks.length, 27);
});
test("守るより得な手をすすめるときは、守ると言わない", () => {
  const m = positionFrom(split("2g2f 8c8d 2f2e 4a3b 6i7h 8d8e 3i3h 7a6b 3h2g 5c5d 2g2f 6a5b 2e2d 2c2d 2f1e 5a4b 1e2d 8e8f 8g8f P*8e P*2c 8e8f P*8d 6b5c"));
  assert.deepEqual(tell(BOGIN, m, "defend", "2c2b+"), { name: "駒を取る", why: "相手の角を取れます。守るより、こちらが得です。", squares: ["2b"] });
  const risky = positionFrom(split("2g2f 3c3d 7g7f 2b8h+"));
  assert.match(tell(BOGIN, risky, "defend", "9g9f").why, /今は、もっとよい手があります/);
});
test("先に守る理由を、盤に合わせて言う", () => {
  const say = (text, goal = "defend") => tell(BOGIN, positionFrom(split(text)), goal);
  assert.deepEqual(say("7g7f 3c3d 5g5f 2b8h+ 7i8h B*7g"), { name: "先に守る", why: "王手されています。玉を助けます。", squares: ["5i"] });
  assert.match(say("2g2f 8c8d 2f2e 8d8e 3i3h 8e8f").why, /8筋に、相手の歩が来ています/);
  assert.match(say("2g2f 3c3d 7g7f 2b8h+").why, /取られそうです/);
  assert.equal(say("2g2f 8c8d").name, "今は攻めない");
  assert.deepEqual(say("", "pawn"), { name: "歩を2五へ", why: GOALS.pawn.why, squares: ["2e"] });
});

const SOLID = split("2g2f 3c3d 2f2e 2b3c 6i7h 3a2b 3i3h 4a3b 3h2g 8c8d 2g2f 5c5d 3g3f 7a6b 3f3e 7c7d 3e3d 3c4b");
const readable = (steps) => {
  assert.ok(steps.length > 0);
  for (const { text } of steps) {
    assert.ok(rows(text) <= 4, text);
    assert.doesNotMatch(text, /[a-z]|null|undefined|NaN/i);
  }
};
test("棒銀とは何か、段階の始め、目標の説明は、1画面4行に収まる", () => {
  readable(INTRO);
  readable(Object.values(OPENING).map((text) => ({ text })));
  for (const goal of Object.keys(GOALS).filter((g) => g !== "defend")) {
    for (const m of [[], SOLID.slice(0, 12)]) readable(lesson(positionFrom(m), goal));
  }
});
test("3筋を攻める理由は、2筋を守る駒を盤で数えて言う", () => {
  const [first] = lesson(positionFrom(SOLID.slice(0, 12)), "file3");
  assert.match(first.text, /4枚が、飛車の前を守っています/);
  assert.deepEqual(Object.keys(first.marks).sort(), ["2b", "2c", "3b", "3c"]);
});
test("3筋の成功は、前の守り、進んだ駒、良くなったこと、成功の理由を順に話す", () => {
  const steps = review(SOLID, "file3");
  readable(steps);
  assert.equal(steps.length, 4);
  assert.deepEqual(steps[0].moves, SOLID.slice(0, 12));
  assert.deepEqual(steps[1].marks, { "3d": "hit" });
  assert.match(steps[2].text, /角は、3三から逃げました。\n駒の点数は、あなたが1点の得です/);
  assert.match(steps[3].text, /なぜ成功？/);
});
test("飛車が成った成功と、駒を得した成功も、理由を話す", () => {
  const dragon = review(split("2g2f 8c8d 2f2e 7c7d 2e2d 2c2d 2h2d 1c1d 2d2c+ 8d8e"), "dragon");
  readable(dragon);
  assert.deepEqual(dragon[0].marks, { "2c": "hit" });
  const gain = review(split("2g2f 8c8d 2f2e 4a3b 6i7h 8d8e 3i3h 7a6b 3h2g 5c5d 2g2f 6a5b 2e2d 2c2d 2f1e 5a4b 1e2d 8e8f 8g8f P*2g 2h2g 7c7d P*2c 8b8f 2c2b+ P*2f 2b3b 3a3b 2g2h 9c9d"), "gain");
  readable(gain);
  assert.match(gain[0].text, /取った駒：角8点/);
  assert.match(gain.at(-1).text, /なぜ成功？/);
  assert.deepEqual(review([], "limit"), []);
});
test("前の回で自分が指した番の目標だけを、説明ずみとする", () => {
  const run = (o) => ({ tactic: "bogin", stage: 1, moves: split("2g2f 8c8d 2f2e 4a3b"), ...o });
  assert.deepEqual([...goalsMet(BOGIN, [run()], 3)], ["pawn"]); // 5手目の gold は、まだ指していない
  assert.deepEqual([...goalsMet(BOGIN, [run({ stage: 4 }), run({ tactic: "migi" })], 3)], []);
});
