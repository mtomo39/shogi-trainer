import test from "node:test";
import assert from "node:assert/strict";
import { moments } from "../js/diagnose.mjs";
import { makeDrills } from "../js/drill.mjs";
import { helped, judged, note, undone } from "../js/log.mjs";
import { parseImport } from "../js/store.mjs";
import { understand } from "../js/understand.mjs";

const EV = { score: { cp: 0 }, pv: [] };
const drop = { move: "8h4d", kind: "material", drop: 800, best: ["2g2f"], line: ["2b4d"] };
const UNDO = { t: "undo", ply: 2, moves: ["7g7f", "3c3d", "8h4d"], drop, before: { cp: 0 }, after: { cp: 800 } };
const game = (log) => ({ id: "g", startedAt: "2027-01-01T00:00:00.000Z", assist: true, result: "win", by: "mate", moves: ["7g7f", "3c3d", "2g2f"], evals: [EV, EV, EV, EV], drops: [], log });
const state = (g) => ({ games: [g], quizzes: [], practices: [], bogin: { passed: null, stage: 1 }, migi: { passed: null, stage: 1 } });

test("もどした悪い手は、失敗として数え、その手の盤が付く", () => {
  const { fails, scenes } = moments(game([UNDO]));
  assert.deepEqual(fails.map((f) => [f.id, f.ply, f.game.moves.at(-1)]), [["land", 2, "8h4d"]]);
  assert.equal(scenes.filter((s) => !s.ok).length, 1);
  assert.deepEqual(moments(game([])).fails, []);
});
test("もどした悪い手も、ドリルになる", () => {
  const [d] = makeDrills(game([UNDO]), [], "2027-01-01");
  assert.deepEqual([d.id, d.moves, d.bestScore], ["g-u0-2", ["7g7f", "3c3d"], { cp: 0 }]);
});
test("補助やもどす手を使った対局も、失敗は数える", () => {
  const topic = (g) => understand(state(g)).find((t) => t.id === "safe");
  assert.equal(topic(game([UNDO])).fails.length, 1);
  assert.equal(topic({ ...game([UNDO]), log: undefined }).fails.length, 0); // 前の版の補助つきの対局
});
test("助けを見た手と、見分けの結果を取り出せる", () => {
  const g = {};
  note(g, { t: "hint", ply: 4, step: 1 });
  note(g, { t: "hint", ply: 4, step: 2 });
  note(g, { t: "help", ply: 6 });
  note(g, { t: "help", ply: 6 });
  note(g, { t: "judge", ply: 8, right: true });
  assert.equal(g.log.length, 3);
  assert.deepEqual([...helped(g)], [4, 6]);
  assert.deepEqual(judged(g), [true]);
});
test("読めない記録は飛ばし、対局は止めない", () => {
  const bad = [null, 3, { t: "undo" }, { ...UNDO, moves: ["7g7f"] }, { ...UNDO, before: null }, { ...UNDO, drop: { ...drop, best: ["9z9z"] } }, { ...UNDO, drop: { ...drop, kind: "x" } }, { ...UNDO, drop: { ...drop, line: null } }];
  assert.deepEqual(undone(game(bad)), []);
  assert.deepEqual(undone(game("x")), []);
});
test("書き出して読み込んでも、記録は残る", () => {
  const g = game([UNDO]);
  assert.deepEqual(parseImport(JSON.stringify({ version: 1, games: [g], drills: [] })).games[0].log, [UNDO]);
});
