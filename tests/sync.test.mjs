import test from "node:test";
import assert from "node:assert/strict";
import { VERSIONS } from "../js/versions.mjs";
import worker from "../server/worker.mjs";
import { newCourse } from "../js/course.mjs";
import { parseImport, Store } from "../js/store.mjs";
import { addMissing, exchange, newLink, openLink, saveLink, stamp } from "../js/sync.mjs";
import { understand } from "../js/understand.mjs";
import { CODE, fakeEnv } from "./d1.mjs";

class FakeStorage {
  data = new Map(); limit = Infinity;
  getItem(k) { return this.data.get(k) ?? null; }
  setItem(k, v) { if (v.length > this.limit) throw new DOMException("x", "QuotaExceededError"); this.data.set(k, v); }
}
const ev = (cp) => ({ score: { cp }, pv: [] });
const game = (id, day = "01", over = {}) => ({ id, startedAt: `2026-12-${day}T00:00:00.000Z`, moves: ["7g7f", "3c3d"], assist: false, level: 2, result: "lose", by: "resign",
  evals: [ev(0), ev(0), ev(0)], drops: [], ...over });
const drill = (id, key = id, over = {}) => ({ id, moves: ["7g7f", "3c3d"], key, kind: "material", bestScore: { cp: 30 }, stage: 0, due: "2026-12-01", graduated: false, history: [], ...over });
const answered = (n, over = {}) => ({ stage: 1, history: Array.from({ length: n }, () => ({ date: "2026-12-02", correct: true })), ...over });
const run = (id, day = "01") => ({ id, startedAt: `2026-12-${day}T00:00:00.000Z`, stage: 1, foe: "open", retry: false, moves: ["7g7f"], stops: [], result: null });

// 1台分の端末。state の中身から始め、同じ Worker（env）につなぐ
function device(env, state = {}, { code = CODE, linked = true } = {}) {
  const storage = new FakeStorage();
  storage.setItem("shogi-trainer", JSON.stringify({ version: 1, rev: 0, current: null, games: [], drills: [], firstUsed: null, lastExport: null, ...state }));
  const store = new Store(storage);
  const d = { storage, store, link: linked ? newLink(code) : null, online: true, home: true, posts: [], shift: 0,
    get state() { return store.state; },
    now: () => Date.now() + d.shift,
    async post(body) {
      if (!d.online) throw new TypeError("Failed to fetch");
      d.posts.push(body);
      const res = await worker.fetch(new Request("https://records.example/sync", { method: "POST", body: JSON.stringify(body),
        headers: { origin: env.ORIGIN, authorization: `Bearer ${d.link.code}` } }), env);
      await d.during?.();
      return { status: res.status, data: await res.json() };
    },
    sync: () => exchange(store, d.link, { post: d.post, now: d.now, canMerge: () => d.home, persist: () => saveLink(storage, d.link) }) };
  return d;
}
const ids = (list) => list.map((x) => x.id);
const wait = () => new Promise((r) => setTimeout(r, 3)); // 変えた時刻が同じにならないように

test("今の iPhone と同じ形の記録が、1件も減らずに届く", async () => {
  const env = fakeEnv();
  const old = { games: [game("1", "01"), game("2", "02", { drops: null, evals: [ev(0)] }), game("3", "03")], drills: ["1-1", "1-3", "3-5", "3-7"].map((id) => drill(id)),
    causes: [{ date: "2026-12-01", id: "scan" }, { date: "2026-12-01", id: "scan" }], bogin: { ...newCourse(), stage: 3, words: ["bogin"] } };
  const a = device(env, old), b = device(env);
  assert.equal(await a.sync(), "done");
  assert.equal(await b.sync(), "done");
  assert.deepEqual(a.state.games, old.games, "送った側は変わらない");
  assert.deepEqual(b.state.games, [old.games[0], { ...old.games[1], evals: [] }, old.games[2]]);
  assert.deepEqual(b.state.drills, old.drills);
  assert.deepEqual(b.state.bogin, old.bogin);
  assert.deepEqual(b.state.causes, a.state.causes);
  assert.equal(b.state.causes.length, 2);
  assert.deepEqual(parseImport(b.store.exportText("2026-12-28")).games.length, 3);
  assert.deepEqual(new Store(a.storage).state.causes, a.state.causes, "読み直しても同じ");
});
test("100件をこえても全部届く", async () => {
  const env = fakeEnv(), a = device(env, { games: Array.from({ length: 130 }, (_, i) => game(`g${i}`)) }), b = device(env);
  await a.sync(); await b.sync();
  assert.equal(b.state.games.length, 130);
  assert.ok(a.posts.every((p) => p.items.length <= 50));
});
test("2台で別々に指した対局は両方残り、始めた順に並ぶ", async () => {
  const env = fakeEnv(), a = device(env, { games: [game("a1", "01"), game("a2", "05")] }), b = device(env, { games: [game("b1", "03")], practices: [run("p2", "04"), run("p1", "02")] });
  await a.sync(); await b.sync(); await a.sync();
  for (const d of [a, b]) assert.deepEqual(ids(d.state.games), ["a1", "b1", "a2"]);
  assert.deepEqual(ids(a.state.practices), ["p1", "p2"]);
});
test("同じドリルは、新しい答えが両方の端末に残る", async () => {
  const env = fakeEnv(), a = device(env, { drills: [drill("d")] }), b = device(env);
  await a.sync(); await b.sync();
  a.online = false;
  a.state.drills[0] = drill("d", "d", answered(1, { due: "2026-12-10" }));
  await a.sync(); await wait();
  b.state.drills[0] = drill("d", "d", answered(1, { due: "2026-12-20" }));
  await b.sync();
  a.online = true;
  await a.sync(); await b.sync();
  for (const d of [a, b]) assert.equal(d.state.drills[0].due, "2026-12-20");
});
test("同じ対局を2台で解析しても、答えたドリルがまだ答えていないドリルに戻らない", async () => {
  const env = fakeEnv(), a = device(env, { games: [game("g", "01", { drops: null, evals: [] })] }), b = device(env);
  await a.sync(); await b.sync();
  b.state.drills.push(drill("g-1", "k", answered(2)));
  await b.sync(); await wait();
  a.state.drills.push(drill("g-1", "k"));
  await a.sync(); await b.sync();
  for (const d of [a, b]) assert.equal(d.state.drills[0].history.length, 2);
});
test("解析の途中は送らず、解析が終わった対局を消さない", async () => {
  const env = fakeEnv(), a = device(env, { games: [game("g", "01", { drops: null, evals: [] })] }), b = device(env);
  await a.sync(); await b.sync();
  await wait();
  Object.assign(b.state.games[0], { evals: [ev(0), ev(0), ev(0)], drops: [] });
  await b.sync(); await wait();
  a.state.games[0].evals.push(ev(1));
  await a.sync(); await b.sync();
  for (const d of [a, b]) assert.deepEqual(d.state.games[0].drops, []);
});
test("まっさらな端末は、進んだ段階を消さずに受け取る", async () => {
  const env = fakeEnv(), a = device(env, { bogin: { ...newCourse(), stage: 5 } }), b = device(env, { bogin: { ...newCourse(), words: ["promote"] } });
  await b.sync(); await a.sync(); await b.sync(); await a.sync();
  assert.equal(a.state.bogin.stage, 5);
  assert.deepEqual([b.state.bogin.stage, b.state.bogin.words], [5, ["promote"]]);
});
test("両方に前からの段階があれば、先に合言葉を入れたほうが残る。見た言葉は合わせる", async () => {
  const env = fakeEnv(), a = device(env, { bogin: { ...newCourse(), stage: 2, words: ["bogin"] } }), b = device(env, { bogin: { ...newCourse(), stage: 4, words: ["file2"] } });
  await a.sync(); await b.sync(); await b.sync(); await a.sync(); await b.sync();
  for (const d of [a, b]) {
    assert.equal(d.state.bogin.stage, 2);
    assert.deepEqual([...d.state.bogin.words].sort(), ["bogin", "file2"]);
  }
  const count = a.posts.length;
  await a.sync();
  assert.deepEqual(a.posts.slice(count).map((p) => p.items), [[]], "送り続けない");
});
test("同じ局面のドリルは1つになり、くり返し合わせても送り続けない", async () => {
  const env = fakeEnv(), a = device(env, { drills: [drill("a-1", "k", answered(1))] }), b = device(env, { drills: [drill("b-1", "k", answered(3))] });
  await a.sync(); await b.sync(); await a.sync(); await b.sync();
  for (const d of [a, b]) {
    assert.deepEqual(ids(d.state.drills), ["b-1"]);
    const n = d.posts.length;
    await d.sync();
    assert.deepEqual(d.posts.slice(n).map((p) => p.items), [[]]);
  }
  const c = device(fakeEnv(), { drills: [drill("z", "k")] });
  addMissing(c.state, c.link, { games: [], practices: [], causes: [], current: null, bogin: newCourse(), drills: [drill("y", "k")] }, 1);
  assert.deepEqual(ids(c.state.drills), ["y"], "回数が同じなら ID の小さいほう");
});
test("つまずきは日付順で、新しい60件だけを端末に残す", async () => {
  const cause = (n, day) => ({ key: `${day}-${n}`, date: `2026-12-${day}`, id: "scan" });
  const env = fakeEnv(), a = device(env, { causes: Array.from({ length: 40 }, (_, i) => cause(i, "02")) }), b = device(env, { causes: Array.from({ length: 40 }, (_, i) => cause(i, "01")) });
  await a.sync(); await b.sync(); await a.sync();
  for (const d of [a, b]) {
    assert.equal(d.state.causes.length, 60);
    assert.equal(d.state.causes.filter((c) => c.date === "2026-12-02").length, 40);
  }
});
test("通信できなければ later。つながったら全部送る", async () => {
  const env = fakeEnv(), a = device(env, { games: [game("1")] }), b = device(env);
  a.online = false;
  assert.equal(await a.sync(), "later");
  a.state.games.push(game("2", "02"));
  assert.equal(stamp(a.state, a.link, Date.now()).length, 2);
  a.online = true;
  assert.equal(await a.sync(), "done");
  assert.equal(stamp(a.state, a.link, Date.now()).length, 0);
  await b.sync();
  assert.deepEqual(ids(b.state.games), ["1", "2"]);
});
test("受付が断ったときの分け方", async () => {
  assert.equal(await device(fakeEnv(), {}, { code: "wrong-code-0123456789" }).sync(), "code");
  assert.equal(await device(fakeEnv({ LIMIT: { limit: async () => ({ success: false }) } })).sync(), "later");
  assert.equal(await device(fakeEnv({ APP_CODE: "" })).sync(), "later");
});
test("合わせられない間は受け取った件を捨て、次に受け取る", async () => {
  const env = fakeEnv(), a = device(env, { games: [game("1")] }), b = device(env, { games: [game("b", "02")] });
  await a.sync();
  b.home = false;
  assert.equal(await b.sync(), "later");
  assert.deepEqual(ids(b.state.games), ["b"]);
  b.home = true;
  assert.equal(await b.sync(), "done");
  assert.deepEqual(ids(b.state.games), ["1", "b"]);
});
test("送っている間に変えた件は、次に送る", async () => {
  const env = fakeEnv(), a = device(env, { drills: [drill("d")] }), b = device(env);
  a.during = () => { a.during = null; a.state.drills[0] = drill("d", "d", answered(1)); };
  await a.sync(); await b.sync();
  assert.equal(b.state.drills[0].history.length, 1);
});
test("届いたのに返事が切れても、そのあとの答えが残る", async () => {
  const env = fakeEnv(), a = device(env, { drills: [drill("d")] }), b = device(env);
  a.during = () => { a.during = null; throw new TypeError("Failed to fetch"); };
  assert.equal(await a.sync(), "later");
  a.state.drills[0] = drill("d", "d", answered(1));
  await a.sync(); await b.sync();
  for (const d of [a, b]) assert.equal(d.state.drills[0].history.length, 1);
});
test("つながらない端末で段階を進めても、先に合言葉を入れた端末の段階が残る", async () => {
  const env = fakeEnv(), a = device(env, { bogin: { ...newCourse(), stage: 5 } }), b = device(env, { bogin: { ...newCourse(), stage: 2 } });
  await a.sync();
  b.online = false;
  await b.sync();
  b.state.bogin = { ...newCourse(), stage: 3 };
  b.online = true;
  await b.sync(); await a.sync();
  for (const d of [a, b]) assert.equal(d.state.bogin.stage, 5);
});
test("記録が壊れて新しく始まったら、全部受け取り直す", async () => {
  const env = fakeEnv(), a = device(env, { games: [game("1")], bogin: { ...newCourse(), stage: 3 } });
  await a.sync();
  a.storage.setItem("shogi-trainer", "{こわれた");
  const store = new Store(a.storage), link = openLink(a.storage, store.recovered);
  assert.equal(link.code, CODE);
  assert.deepEqual(openLink(a.storage, false).known, {}, "すぐに残す");
  assert.equal(await exchange(store, link, { post: a.post, now: a.now, canMerge: () => true, persist() {} }), "done");
  assert.deepEqual([ids(store.state.games), store.state.bogin.stage], [["1"], 3]);
});
test("容量不足なら full。受け取り済みにせず、空きができれば受け取る", async () => {
  const env = fakeEnv(), a = device(env, { games: Array.from({ length: 20 }, (_, i) => game(`g${i}`)) }), b = device(env, { games: [game("b", "02")] });
  await a.sync();
  b.storage.limit = 2000;
  assert.equal(await b.sync(), "full");
  assert.deepEqual([ids(b.state.games), b.link.cursor], [["b"], 0]);
  b.storage.limit = Infinity;
  assert.equal(await b.sync(), "done");
  assert.equal(b.state.games.length, 21);
});
test("時計が1日ずれた端末があっても、あとの答えが残る", async () => {
  for (const shift of [86400000, -86400000]) {
    const env = fakeEnv(), a = device(env, { drills: [drill("d")] }), b = device(env);
    a.shift = shift;
    await a.sync(); await b.sync();
    for (const [i, [from, to]] of [[a, b], [b, a], [a, b], [b, a]].entries()) {
      await wait();
      from.state.drills[0] = drill("d", "d", answered(i + 1));
      await from.sync(); await to.sync();
      assert.equal(to.state.drills[0].history.length, i + 1, `${shift} ${i}`);
    }
  }
});
test("おかしい件は飛ばし、残りは入れる", async () => {
  const env = fakeEnv(), a = device(env), b = device(env);
  await a.post({ since: 0, items: [{ kind: "game", id: "x", at: 1, body: { id: "x" } }, { kind: "game", id: "y", at: 1, body: game("z") }, { kind: "game", id: "ok", at: 1, body: game("ok") }] });
  assert.equal(await b.sync(), "done");
  assert.deepEqual(ids(b.state.games), ["ok"]);
  assert.equal(b.link.skipped, 2);
});
test("変わっていない件は、同じもののまま残す", async () => {
  const env = fakeEnv(), a = device(env, { games: [game("1")] }), b = device(env, { games: [game("b", "02")] });
  const [mine] = b.state.games;
  await a.sync(); await b.sync(); await b.sync();
  assert.equal(b.state.games[1], mine);
});
test("途中の対局は送らず、書き出しに合言葉が入らない", async () => {
  const env = fakeEnv(), a = device(env, { current: game("now", "01", { result: null, drops: null, evals: [] }) });
  await a.sync();
  assert.deepEqual(a.posts.flatMap((p) => p.items), []);
  assert.ok(!a.store.exportText("2026-12-28").includes(CODE));
  assert.ok(a.storage.getItem("shogi-trainer-sync").includes(CODE));
});
test("読み込みは、端末にない件だけを足す", async () => {
  const env = fakeEnv(), a = device(env, { games: [game("1", "02")], bogin: { ...newCourse(), stage: 3 } });
  await a.sync();
  const file = { ...a.state, current: null, games: [game("1", "02", { result: "win" }), game("0", "01")], bogin: { ...newCourse(), stage: 5 }, drills: [drill("d")] };
  addMissing(a.state, a.link, file, Date.now());
  assert.deepEqual(a.state.games.map((g) => [g.id, g.result]), [["0", "lose"], ["1", "lose"]]);
  assert.equal(a.state.bogin.stage, 3);
  await a.sync();
  const b = device(env);
  await b.sync();
  assert.deepEqual([ids(b.state.games), ids(b.state.drills)], [["0", "1"], ["d"]]);
});
test("戦法ごとの進み具合を、混ぜずに共有する", async () => {
  const env = fakeEnv(), a = device(env, { bogin: { ...newCourse(), stage: 4 }, migi: { ...newCourse(), stage: 2, words: ["file4"] } }), b = device(env);
  await a.sync(); await b.sync();
  assert.deepEqual([b.state.bogin.stage, b.state.migi.stage, b.state.migi.words], [4, 2, ["file4"]]);
  await wait();
  b.state.migi = { ...b.state.migi, stage: 3 };
  await b.sync(); await a.sync();
  assert.deepEqual([a.state.bogin.stage, a.state.migi.stage], [4, 3]);
});
test("読み込みは、まだ始めていない戦法の進み具合だけを足す", () => {
  const a = device(fakeEnv(), { bogin: { ...newCourse(), stage: 3 } });
  addMissing(a.state, a.link, { ...a.state, current: null, bogin: { ...newCourse(), stage: 5 }, migi: { ...newCourse(), stage: 2 } }, 1);
  assert.deepEqual([a.state.bogin.stage, a.state.migi.stage], [3, 2]);
});
test("前の版が飛ばした記録を、新しい版で開いたときに1回だけ受け取り直す", async () => {
  const env = fakeEnv(), a = device(env, { games: [game("1")], migi: { ...newCourse(), stage: 2 } }), b = device(env);
  await a.sync(); await b.sync();
  b.state.migi = newCourse(); // 前の版は、右四間飛車の件を飛ばしたまま先へ進んでいる
  delete b.link.known["bogin/migi"]; delete b.link.format;
  saveLink(b.storage, b.link);
  b.link = openLink(b.storage, false);
  assert.equal(b.link.cursor, 0);
  await b.sync();
  assert.deepEqual([b.state.migi.stage, ids(b.state.games)], [2, ["1"]]);
  const { cursor } = b.link;
  assert.ok(cursor > 0);
  assert.equal(openLink(b.storage, false).cursor, cursor);
});
test("基礎練習の結果を共有し、2台の判定が同じになる", async () => {
  const quiz = (id, day, right) => ({ id, startedAt: `2026-12-${day}T00:00:00.000Z`, topic: "take", count: 5, right });
  const env = fakeEnv(), a = device(env, { quizzes: [quiz("q2", "02", 5)] }), b = device(env, { quizzes: [quiz("q1", "01", 1)] });
  await a.sync(); await b.sync(); await a.sync();
  assert.deepEqual(ids(a.state.quizzes), ["q1", "q2"]);
  assert.deepEqual(understand(a.state), understand(b.state));
  assert.equal(understand(a.state).find((x) => x.id === "take").status, "known");
});
test("見分けと成功の続きの結果も共有し、2台の判定と次にやることが同じになる", async () => {
  const quiz = { id: "q", startedAt: "2026-12-01T00:00:00.000Z", topic: "switch", count: 5, right: 5 };
  const follow = (id, stage) => ({ id, tactic: "follow", startedAt: `2026-12-0${stage}T00:00:00.000Z`, stage, from: 2, retry: false, moves: ["2g2f", "8c8d", "2f2e"], stops: [], result: "mate" });
  const env = fakeEnv(), a = device(env, { quizzes: [quiz], practices: [follow("f1", 1), follow("f3", 3)] }), b = device(env, { practices: [follow("f2", 2)] });
  await a.sync(); await b.sync(); await a.sync();
  for (const d of [a, b]) for (const id of ["switch", "follow"]) assert.equal(understand(d.state).find((x) => x.id === id).status, "known", id);
});

test("新しい版になったら、前の版が飛ばした記録を受け取り直す", () => {
  assert.equal(newLink("x").format, VERSIONS.length);
});
