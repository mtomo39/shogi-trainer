import test from "node:test";
import assert from "node:assert/strict";
import { newCourse } from "../js/course.mjs";
import { checkItem, needsExport, newId, parseImport, SaveError, Store } from "../js/store.mjs";

class FakeStorage {
  data = new Map(); full = false;
  getItem(k) { return this.data.get(k) ?? null; }
  setItem(k, v) { if (this.full) throw new DOMException("x", "QuotaExceededError"); this.data.set(k, v); }
}
const KEY = "shogi-trainer";
const ev = (cp) => ({ score: { cp }, pv: [] });
const game = () => ({ id: "g", startedAt: "2026-01-01T00:00:00.000Z", moves: ["7g7f", "3c3d"], assist: false, result: "lose", by: "resign",
  evals: [ev(0), ev(0), ev(0)], drops: [{ ply: 0, move: "7g7f", drop: 400, kind: null }] });
const drill = () => ({ id: "g-0", moves: ["7g7f", "3c3d"], key: "k", kind: "missedMate", bestScore: { mate: 3, win: true }, stage: 1,
  due: "2026-01-02", graduated: false, history: [{ date: "2026-01-01", correct: true }] });
function filled() {
  const storage = new FakeStorage(), store = new Store(storage);
  store.state.games.push(game());
  store.state.drills.push(drill());
  store.save();
  return { storage, store };
}
const code = (c) => (e) => e instanceof SaveError && e.code === c;

test("保存して読み直すと同じ", () => {
  const { storage, store } = filled();
  assert.deepEqual(new Store(storage).state, store.state);
});
test("続けて何度でも保存できる", () => { const { store } = filled(); store.save(); store.save(); });
test("容量不足は SaveError full。前のデータは残る", () => {
  const { storage, store } = filled();
  const before = storage.getItem(KEY);
  storage.full = true;
  store.state.games.push(game());
  assert.throws(() => store.save(), code("full"));
  assert.equal(storage.getItem(KEY), before);
  storage.full = false;
  store.save(); // 空きができれば続けられる
});
test("別のタブが先に保存していたら SaveError stale", () => {
  const { storage, store } = filled();
  const other = new Store(storage);
  store.save();
  const before = storage.getItem(KEY);
  assert.throws(() => other.save(), code("stale"));
  assert.equal(storage.getItem(KEY), before);
});
test("壊れた保存データを黙って消さない", () => {
  const storage = new FakeStorage();
  storage.setItem(KEY, "{こわれた");
  const store = new Store(storage);
  assert.equal(store.recovered, true);
  assert.equal(storage.getItem("shogi-trainer-broken"), "{こわれた");
  assert.deepEqual(store.state.games, []);
  store.save();
  assert.equal(new Store(storage).recovered, false);
});
test("書き出して読み込むと同じ", () => {
  const { store } = filled();
  const back = parseImport(store.exportText("2026-02-01"));
  assert.deepEqual(back.games, store.state.games);
  assert.deepEqual(back.drills, store.state.drills);
  assert.equal(store.state.lastExport, "2026-02-01");
});
test("容量不足でも書き出せる", () => {
  const { storage, store } = filled();
  storage.full = true;
  assert.equal(parseImport(store.exportText("2026-02-01")).games.length, 1);
});
test("読み込んだ内容で置き換えて保存する。失敗したら元のまま", () => {
  const { storage, store } = filled();
  const next = parseImport(new Store(new FakeStorage()).exportText("2026-02-01"));
  storage.full = true;
  assert.throws(() => store.replaceWith(next), code("full"));
  assert.equal(store.state.games.length, 1);
  storage.full = false;
  store.replaceWith(next);
  assert.equal(new Store(storage).state.games.length, 0);
});
test("おかしなファイルを断る", () => {
  const base = JSON.parse(filled().store.exportText("2026-02-01"));
  const bad = (change) => { const s = structuredClone(base); change(s); return JSON.stringify(s); };
  const cases = {
    "JSONでない": "hello",
    "null": "null",
    "版が違う": bad((s) => { s.version = 2; }),
    "gamesが配列でない": bad((s) => { s.games = {}; }),
    "非合法手": bad((s) => { s.games[0].moves = ["7g7e"]; }),
    "日付でない": bad((s) => { s.drills[0].due = "あした"; }),
    "ない日付": bad((s) => { s.drills[0].due = "2026-02-31"; }),
    "回が範囲外": bad((s) => { s.drills[0].stage = 9; }),
    "評価がない": bad((s) => { s.drills[0].bestScore = {}; }),
    "評価の数が合わない": bad((s) => { s.games[0].evals = []; }),
    "中断中の対局が不正": bad((s) => { s.current = { moves: 1 }; }),
  };
  for (const [name, text] of Object.entries(cases)) assert.throws(() => parseImport(text), /[ぁ-ん]/, name);
});
test("書き出しの催促", () => {
  const s = (o) => ({ firstUsed: null, lastExport: null, ...o });
  assert.equal(needsExport(s({ lastExport: "2026-01-01" }), "2026-01-08"), true);
  assert.equal(needsExport(s({ lastExport: "2026-01-02" }), "2026-01-08"), false);
  assert.equal(needsExport(s({ firstUsed: "2026-01-01" }), "2026-01-08"), true);
  assert.equal(needsExport(s({ firstUsed: "2026-01-01", lastExport: "2026-01-07" }), "2026-01-08"), false);
  assert.equal(needsExport(s(), "2026-01-08"), false);
});
test("保存できていない間は full。書き出しただけでは戻らない", () => {
  const { storage, store } = filled();
  assert.equal(store.full, false);
  storage.full = true;
  assert.throws(() => store.save());
  store.exportText("2026-02-01");
  assert.equal(store.full, true);
  storage.full = false;
  store.save();
  assert.equal(store.full, false);
});
test("評価落ちの手順は、指せる手だけ読み込める", () => {
  const { store } = filled();
  const [d] = store.state.games[0].drops;
  Object.assign(d, { best: ["2g2f"], line: ["8c8d"] });
  assert.ok(parseImport(JSON.stringify(store.state)));
  d.line = ["7g7f"];
  assert.throws(() => parseImport(JSON.stringify(store.state)), /評価落ち/);
  d.line = "x";
  assert.throws(() => parseImport(JSON.stringify(store.state)), /評価落ち/);
});
test("対局のレベルは1から5だけ読み込める", () => {
  const { store } = filled();
  store.state.games[0].level = 5;
  assert.equal(parseImport(JSON.stringify(store.state)).games[0].level, 5);
  for (const bad of [0, 6, "1.5", null]) {
    store.state.games[0].level = bad;
    assert.throws(() => parseImport(JSON.stringify(store.state)), /レベル/);
  }
});
test("練習の間違いの原因は、知っているものだけ読み込める", () => {
  const { store } = filled();
  const load = (causes) => parseImport(JSON.stringify({ ...store.state, causes })).causes;
  assert.deepEqual(load(undefined), []);
  const ok = [{ date: "2026-12-26", id: "far", type: "bishop" }, { date: "2026-12-26", id: "scan" }];
  assert.deepEqual(load(ok).map(({ key, ...c }) => c), ok); // key は前の版の記録にはないので、読み込むときに付ける
  assert.equal(new Set(load(ok).map((c) => c.key)).size, 2);
  for (const bad of [[{ date: "2026-12-26", id: "nazo" }], [{ date: "x", id: "scan" }], [{ date: "2026-12-26", id: "far" }], [{ date: "2026-12-26", id: "far", type: "x" }], "x"]) {
    assert.throws(() => load(bad), /練習の記録/);
  }
});
test("棒銀の記録がない前の版のデータは、段階1から始まる", () => {
  const { storage, store } = filled();
  const { bogin, ...old } = store.state;
  storage.setItem(KEY, JSON.stringify(old));
  assert.deepEqual(new Store(storage).state.bogin, newCourse());
  assert.deepEqual(parseImport(JSON.stringify(old)).bogin, newCourse());
});
test("棒銀の記録を書き出して読み込むと同じ。おかしいものは断る", () => {
  const { store } = filled();
  const load = (over) => parseImport(JSON.stringify({ ...store.state, bogin: { ...newCourse(), ...over } })).bogin;
  const day = "2026-12-27", passed = { stage: 6, day: "2026-12-19", passed: "2026-12-20" };
  for (const ok of [{}, { stage: 4, done: ["gold", "open"] }, { stage: 6, day }, passed, { ...passed, checked: true }, { words: ["file2"] }]) {
    assert.deepEqual(load(ok), { ...newCourse(), ...ok });
  }
  const bad = [{ stage: 0 }, { stage: 7 }, { stage: 1.5 }, { stage: 4, done: ["x"] }, { stage: 4, done: ["gold", "gold"] },
    { stage: 5, done: ["open", "gold", "solid"] }, { stage: 2, done: ["gold"] }, { stage: 6 }, { stage: 5, day }, { stage: 5, passed: day },
    { ...passed, passed: "2026-02-30" }, { ...passed, checked: "yes" }, { stage: 6, day, checked: true }, { words: "file2" }, { words: [1] }];
  for (const over of bad) assert.throws(() => load(over), /戦法の練習/, JSON.stringify(over));
  assert.throws(() => parseImport(JSON.stringify({ ...store.state, bogin: null })), /戦法の練習/);
});
const run = (over = {}) => ({ id: "p", startedAt: "2026-12-28T03:00:00.000Z", stage: 1, foe: "open", retry: false, moves: ["7g7f", "3c3d", "2g2f"],
  stops: [{ ply: 2, move: "8h3c+", cause: { id: "scan" } }, { ply: 3, move: "8c8d" }], result: null, ...over });
test("練習の回がない前の版のデータは、空で始まる", () => {
  const { storage, store } = filled();
  const { practices, ...old } = store.state;
  storage.setItem(KEY, JSON.stringify(old));
  assert.deepEqual(new Store(storage).state.practices, []);
  assert.deepEqual(parseImport(JSON.stringify(old)).practices, []);
});
test("練習の回を書き出して読み込むと同じ。おかしいものは断る", () => {
  const { store } = filled();
  const load = (practices) => parseImport(JSON.stringify({ ...store.state, practices })).practices;
  const ok = [run(), run({ stage: 7, foe: "solid", retry: true, stops: [], result: "file3" })];
  assert.deepEqual(load(ok), ok);
  const bad = [{ id: 1 }, { startedAt: "x" }, { stage: 0 }, { stage: 8 }, { foe: "x" }, { retry: 1 }, { moves: ["7g7e"] }, { result: "resign" }, { stops: null },
    { stops: [{ ply: 4, move: "2h2f" }] }, { stops: [{ ply: 2, move: "7g7e" }] }, { stops: [{ ply: 2, move: "2g2f", cause: { id: "nazo" } }] }];
  for (const over of bad) assert.throws(() => load([run(over)]), /戦法の練習/, JSON.stringify(over));
  assert.throws(() => load("x"), /戦法の練習/);
});
test("1件ずつの検査は、知っている種類の正しい件だけを通す", () => {
  const good = { game: game(), drill: drill(), bogin: newCourse(), practice: run(), cause: { id: "scan", date: "2026-12-28", key: "x" } };
  for (const [kind, body] of Object.entries(good)) {
    checkItem(kind, body);
    assert.throws(() => checkItem(kind, {}), /[ぁ-ん]/, kind);
  }
  for (const kind of ["other", "toString", "__proto__"]) assert.throws(() => checkItem(kind, {}), /種類/);
});
test("IDは、同じ時刻に作っても重ならない", () => assert.equal(new Set(Array.from({ length: 50 }, newId)).size, 50));
test("右四間飛車の進み具合がない記録も、今までの中身のまま使える", () => {
  const storage = new FakeStorage(), store = new Store(storage);
  const { migi, ...old } = store.state;
  old.bogin = { ...newCourse(), stage: 3, words: ["bogin"] };
  storage.setItem("shogi-trainer", JSON.stringify(old));
  for (const s of [new Store(storage).state, parseImport(JSON.stringify(old))]) assert.deepEqual([s.bogin, s.migi], [old.bogin, newCourse()]);
  assert.throws(() => parseImport(JSON.stringify({ ...old, migi: { ...newCourse(), stage: 9 } })), /段階/);
});
test("練習の回は、戦法が付いていなくても、右四間飛車でも読める。知らない戦法は断る", () => {
  const { state } = new Store(new FakeStorage());
  const p = { id: "p", startedAt: "2026-12-29T00:00:00.000Z", stage: 1, foe: "open", retry: false, moves: ["4g4f"], stops: [], result: "file4" };
  const load = (over) => parseImport(JSON.stringify({ ...state, practices: [{ ...p, ...over }] })).practices;
  assert.equal(load({}).length, 1);
  assert.equal(load({ tactic: "migi" })[0].tactic, "migi");
  assert.throws(() => load({ tactic: "toString" }), /回/);
});
test("成功の続きの回は、始まりの手数と3つの段階で読める。おかしいものは断る", () => {
  const { state } = new Store(new FakeStorage());
  const p = { id: "p", tactic: "follow", startedAt: "2026-12-29T00:00:00.000Z", stage: 3, from: 2, retry: false, moves: ["2g2f", "8c8d", "2f2e"], stops: [{ ply: 2, move: "2h3h" }], result: "mate" };
  const load = (over) => parseImport(JSON.stringify({ ...state, practices: [{ ...p, ...over }] })).practices;
  assert.deepEqual(load({}), [p]);
  for (const bad of [{ stage: 4 }, { stage: 0 }, { from: 4 }, { from: -1 }, { from: 1 }, { from: undefined }, { result: "dragon" }]) assert.throws(() => load(bad), /回/, JSON.stringify(bad));
});
test("基礎練習の回を書き出して読み込め、ない記録は空として読む", () => {
  const quiz = { id: "q", startedAt: "2026-12-28T03:00:00.000Z", topic: "safe", count: 5, right: 4 };
  const file = (over) => JSON.stringify({ version: 1, games: [], drills: [], ...over });
  assert.deepEqual(parseImport(file({ quizzes: [quiz] })).quizzes, [quiz]);
  assert.deepEqual(parseImport(file()).quizzes, []);
  for (const bad of [{ topic: "castles" }, { right: 6 }, { right: -1 }, { count: 0 }, { startedAt: "x" }, { id: 1 }]) {
    assert.throws(() => parseImport(file({ quizzes: [{ ...quiz, ...bad }] })), /基礎練習/);
  }
  assert.throws(() => parseImport(file({ quizzes: {} })), /基礎練習/);
});
