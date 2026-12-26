import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Engine, parseInfo } from "../js/engine.mjs";

const require = createRequire(import.meta.url);
const real = new Engine(require("../engine/yaneuraou.k-p.js"));
after(() => real.dispose());

// USI で話す偽のエンジン。onGo(reply, sent) で go への返事を決める
function fake(onGo) {
  let listener;
  const inst = {
    sent: [], terminated: false,
    addMessageListener(f) { listener = f; },
    postMessage(c) {
      inst.sent.push(c);
      const reply = (l) => setTimeout(() => listener(l), 1);
      if (c === "usi") reply("usiok");
      else if (c === "isready") reply("readyok");
      else if (c.startsWith("go")) onGo(reply, inst.sent);
    },
    terminate() { inst.terminated = true; },
  };
  return inst;
}
const answer = (reply) => { reply("info depth 1 score cp 10 pv 7g7f 3c3d"); reply("bestmove 7g7f"); };
const silent = () => {};
function factoryOf(...insts) {
  const f = async () => { f.calls++; return insts.shift(); };
  f.calls = 0;
  return f;
}

test("評価の読み取り", () => {
  assert.deepEqual(parseInfo("info depth 3 score mate 1 nodes 259 pv G*5b").score, { mate: 1, win: true });
  assert.deepEqual(parseInfo("info depth 1 score mate -0 nodes 0 pv resign").score, { mate: 0, win: false });
  assert.deepEqual(parseInfo("info depth 1 score mate -4 nodes 0 pv 5a4b").score, { mate: 4, win: false });
  assert.deepEqual(parseInfo("info depth 9 score cp -31 multipv 2 pv 3c3d 2g2f"),
    { multipv: 2, score: { cp: -31 }, pv: ["3c3d", "2g2f"], bound: false });
  assert.equal(parseInfo("info depth 9 score cp 50 lowerbound pv 3c3d").bound, true);
  assert.equal(parseInfo("info string hello"), null);
});

test("設定、局面、候補数を送る", async () => {
  const inst = fake(answer);
  const e = new Engine(factoryOf(inst));
  const r = await e.search(["7g7f"], { nodes: 5, multipv: 3 });
  for (const c of ["setoption name USI_Hash value 16", "setoption name Threads value 1", "setoption name USI_OwnBook value false",
    "setoption name EnteringKingRule value NoEnteringKing"]) assert.ok(inst.sent.includes(c), c);
  assert.deepEqual(inst.sent.slice(-3), ["setoption name MultiPV value 3", "position startpos moves 7g7f", "go nodes 5"]);
  assert.deepEqual(r, { best: "7g7f", lines: [{ score: { cp: 10 }, pv: ["7g7f", "3c3d"] }] });
});

test("返事がなければ起動し直して同じ局面を探索する", async () => {
  const dead = fake(silent), alive = fake(answer), f = factoryOf(dead, alive);
  const r = await new Engine(f, { graceMs: 20 }).search(["7g7f"], { movetime: 1 });
  assert.equal(f.calls, 2);
  assert.equal(dead.terminated, true);
  assert.ok(alive.sent.includes("position startpos moves 7g7f"));
  assert.equal(r.best, "7g7f");
});

test("2回続けて返事がなければ例外。次の探索はやり直せる", async () => {
  const e = new Engine(factoryOf(fake(silent), fake(silent), fake(answer)), { graceMs: 20 });
  await assert.rejects(e.search([], { movetime: 1 }));
  assert.equal((await e.search([], { movetime: 1 })).best, "7g7f");
});

test("起動しないときも待ち続けない", async () => {
  const never = () => new Promise(() => {});
  await assert.rejects(new Engine(never, { graceMs: 20 }).search([], { movetime: 1 }));
});

test("同時に呼んでも1つずつ探索する", async () => {
  const goes = [];
  const inst = fake((reply) => { goes.push(reply); });
  const e = new Engine(factoryOf(inst));
  const a = e.search(["7g7f"], { nodes: 1 }), b = e.search([], { nodes: 1 });
  while (goes.length === 0) await new Promise((r) => setTimeout(r, 2));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(goes.length, 1);
  answer(goes[0]); await a;
  while (goes.length === 1) await new Promise((r) => setTimeout(r, 2));
  answer(goes[1]); await b;
});

test("bound 付きの行は、確定した行があれば使わない", async () => {
  const e = new Engine(factoryOf(fake((reply) => {
    reply("info depth 5 score cp 10 pv 7g7f"); reply("info depth 6 score cp 90 lowerbound pv 2g2f"); reply("bestmove 7g7f");
  })));
  assert.deepEqual((await e.search([], { nodes: 1 })).lines, [{ score: { cp: 10 }, pv: ["7g7f"] }]);
});

test("本物のエンジンがタダの角を取る手を1番に出す", async () => {
  const r = await real.search(["7g7f", "3c3d", "8h4d"], { nodes: 30000, multipv: 10 });
  assert.equal(r.lines[0].pv[0], "2b4d");
  assert.equal(r.lines.length, 10);
});
