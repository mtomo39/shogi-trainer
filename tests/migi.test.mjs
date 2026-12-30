import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Engine } from "../js/engine.mjs";
import { MIGI } from "../js/migi.mjs";
import { achieved, foeMove, guide, makePlan, nextGoal, SEARCH, tell, WORDS, wordsIn } from "../js/tactic.mjs";
import { positionFrom } from "../js/rules.mjs";
import { describe } from "../js/teach.mjs";

const split = (text) => text.split(" ").filter(Boolean);
const goal = (text) => nextGoal(MIGI, positionFrom(split(text)));
const line = (usi, cp) => ({ score: { cp }, pv: usi ? [usi] : [] });
const GOLD = "4g4f 8c8d 2h4h 4a3b 6i7h 8d8e 7g7f 7a6b 3i3h 5c5d 3h4g 9c9d 4g5f 7c7d";
const SOLID = "4g4f 3c3d 2h4h 4c4d 6i7h 3a4b 7g7f 4b4c 3i3h 4a3b 3h4g 8c8d 4g5f 7c7d";
const OPENED = `${SOLID} 4f4e 6a5b 4e4d 4c5d`;

test("目標は、盤だけから上の順に決まる", () => {
  assert.equal(goal(""), "pawn");
  assert.equal(goal("4g4f 8c8d"), "rook");
  assert.equal(goal("4g4f 8c8d 2h4h 5c5d"), "enter");
  assert.equal(goal(GOLD.slice(0, 19)), "gold");
  assert.equal(goal("4g4f 8c8d 2h4h 4a3b 6i7h 8d8e"), "bishop");
  assert.equal(goal("4g4f 8c8d 2h4h 4a3b 6i7h 8d8e 7g7f 7a6b"), "silver");
  assert.equal(goal(GOLD), "attack");
  assert.equal(goal(`${SOLID} 9g9f 6a5b`), "knight");
  assert.equal(goal("4g4f 8c8d 9g9f 8d8e 9f9e 8e8f"), "defend");
});
test("4筋の攻めは、しっかり守る相手のときだけ成功にする", () => {
  assert.equal(achieved(MIGI, split(OPENED), "solid"), "file4");
  assert.equal(achieved(MIGI, split(OPENED), "gold"), null);
  assert.equal(achieved(MIGI, split(SOLID), "solid"), null);
});
test("しっかり守る相手は、最善手より大きく悪くても、決めた手を指す", () => {
  assert.equal(foeMove(MIGI, split("4g4f 3c3d 2h4h"), "solid", makePlan(MIGI, "solid"), [line("8c8d", 900)]), "4c4d");
  assert.equal(foeMove(MIGI, split("7g7f 3c3d 8h2b+"), "solid", makePlan(MIGI, "solid"), [line("3a2b", 0)]), "3a2b");
});
test("守らない相手は、4筋を守る手を指さない", () => {
  const m = split("4g4f 8c8d 2h4h 5c5d 4f4e 9c9d 4e4d");
  for (const no of ["4c4d", "3a4b", "4a3b", "2b3c", "6a5b"]) assert.equal(foeMove(MIGI, m, "open", [], [line(no, 90), line("1c1d", 0)]), "1c1d", no);
});
test("守らない相手は、飛車を1段前に出して横から4筋を守る手を指さない", () => {
  const m = split("4g4f 8c8d 2h4h 6c6d 4f4e 7c7d 4e4d 1c1d 4d4c+");
  assert.equal(foeMove(MIGI, m, "open", [], [line("8b8c", 90), line("9c9d", 0)]), "9c9d");
});
test("案内する手は、目標に合う手の先頭", async () => {
  const calm = { search: async () => ({ lines: [line("", 0)] }) };
  assert.deepEqual(await guide(MIGI, split("4g4f 8c8d"), [line("7g7f", 0)], calm), { goal: "rook", move: "2h4h" });
  assert.deepEqual(await guide(MIGI, split(GOLD), [line("7g7f", 0)], calm), { goal: "attack", move: "4f4e" });
});
test("と金が飛車の道をふさいだら、どけてから飛車で入る", async () => {
  const calm = { search: async () => ({ lines: [line("", 0)] }) }, m = split("4g4f 8c8d 2h4h 5c5d 4f4e 9c9d 4e4d 1c1d 4d4c+ 7c7d");
  assert.deepEqual(await guide(MIGI, m, [line("7g7f", 0)], calm), { goal: "enter", move: "4c5c" });
  assert.deepEqual(await guide(MIGI, [...m, "4c5c", "7a6b"], [line("7g7f", 0)], calm), { goal: "enter", move: "4h4c+" });
  assert.equal(achieved(MIGI, [...m, "4c5c", "7a6b", "4h4c+", "1d1e"], "open"), "dragon");
});
const real = new Engine(createRequire(import.meta.url)("../engine/yaneuraou.k-p.js"));
after(() => real.dispose());
test("本物のエンジンでも、飛車を4八へ動かす案内が止める手にならない", async () => {
  const m = split("4g4f 8c8d");
  assert.deepEqual(await guide(MIGI, m, (await real.search(m, SEARCH)).lines, real), { goal: "rook", move: "2h4h" });
});

const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0);
const readable = (steps) => {
  assert.ok(steps.length > 0);
  for (const { text } of steps) {
    assert.ok(rows(text) <= 4, text);
    assert.doesNotMatch(text, /[a-z]|null|undefined|NaN/i);
  }
};
test("戦法、段階の始め、目標、手の説明は、1画面4行に収まる", () => {
  readable(MIGI.INTRO);
  readable(Object.values(MIGI.OPENING).map((text) => ({ text })));
  for (const id of Object.keys(MIGI.goals).filter((g) => g !== "defend")) {
    for (const m of ["", GOLD, SOLID]) readable(MIGI.lesson(positionFrom(split(m)), id));
    const { name, why, moves } = MIGI.goals[id];
    const longest = describe(positionFrom(split("4g4f 8c8d 2h4h 5c5d 4f4e 9c9d 4e4d 4c4d 4h4d 1c1d")), "4d4c+", false);
    readable([why, ...Object.values(moves)].map((text) => ({ text: `${text}\n${longest}` })));
    assert.equal(tell(MIGI, positionFrom([]), id).name, name);
  }
});
test("4筋の成功は、前の守り、今の盤、良くなったこと、成功の理由を話す", () => {
  const steps = MIGI.review(split(OPENED), "file4");
  readable(steps);
  assert.equal(steps.length, 4);
  assert.deepEqual(steps[0].moves, split(SOLID));
  assert.deepEqual(steps[1].marks, { "4d": "hit" });
  assert.match(steps[2].text, /駒の点数は、あなたが1点の得です/);
  assert.match(MIGI.review(split("4g4f 8c8d 2h4h 5c5d 4f4e 9c9d 4e4d 4c4d 4h4d 1c1d 4d4c+ 1d1e"), "dragon").at(-1).text, /右四間飛車でやりたかったこと/);
});
test("使う言葉は、メニューからも見られる", () => {
  const text = [...MIGI.INTRO.map((s) => s.text), ...Object.values(MIGI.goals).flatMap((g) => [g.name, g.why, ...Object.values(g.moves)])].join("");
  for (const id of wordsIn(text)) assert.ok(MIGI.words.includes(id), WORDS[id].title);
  assert.deepEqual(wordsIn("角の道をあけて、4筋へ"), ["file4", "diagonal"]);
});
