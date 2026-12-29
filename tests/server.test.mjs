import test from "node:test";
import assert from "node:assert/strict";
import worker from "../server/worker.mjs";
import { CODE, READ, fakeEnv } from "./d1.mjs";

const call = (env, body, { code = CODE, origin = env.ORIGIN, method = "POST", path = "/sync" } = {}) =>
  worker.fetch(new Request(`https://records.example${path}`, { method, headers: { origin, authorization: `Bearer ${code}`, "content-type": "application/json" },
    ...(method === "POST" && { body: typeof body === "string" ? body : JSON.stringify(body) }) }), env);
const sync = async (env, items = [], since = 0) => {
  const res = await call(env, { since, items });
  assert.equal(res.status, 200);
  return res.json();
};
const item = (id, at = 5, body = { v: at }, kind = "game") => ({ kind, id, at, body });

test("送った件を、別の端末が受け取れる。自分が今送った件は答えに入らない", async () => {
  const env = fakeEnv();
  const mine = await sync(env, [item("a")]);
  assert.deepEqual([mine.items, mine.cursor, mine.more, mine.rejected], [[], 1, false, []]);
  assert.deepEqual((await sync(env)).items, [item("a")]);
  assert.deepEqual((await sync(env, [], 1)).items, []);
});
test("古い変更は断り、同じ時刻なら先のものを残す", async () => {
  const env = fakeEnv();
  const kept = [];
  for (const [at, v] of [[5, 1], [4, 2], [5, 3], [6, 4]]) {
    await sync(env, [item("a", at, { v })]);
    kept.push((await sync(env)).items[0].body.v);
  }
  assert.deepEqual(kept, [1, 1, 1, 4]);
});
test("断られた古い変更の答えには、新しいほうが入る", async () => {
  const env = fakeEnv();
  await sync(env, [item("a", 9)]);
  assert.deepEqual((await sync(env, [item("a", 3)])).items, [item("a", 9)]);
});
test("50件ずつ返し、続けると重ならずに全部そろう", async () => {
  const env = fakeEnv();
  for (let i = 0; i < 120; i += 40) await sync(env, Array.from({ length: 40 }, (_, k) => item(`g${i + k}`)));
  const seen = [], more = [];
  for (let since = 0, r; !r || r.more; since = r.cursor) {
    r = await sync(env, [], since);
    seen.push(r.items.map((x) => x.id));
    more.push(r.more);
  }
  assert.deepEqual(seen.map((s) => s.length), [50, 50, 20]);
  assert.deepEqual(more, [true, true, false]);
  assert.equal(new Set(seen.flat()).size, 120);
});
test("先の時刻は今の時刻に直す", async () => {
  const env = fakeEnv();
  await sync(env, [item("a", Date.now() + 86400000)]);
  const { items, now } = await sync(env);
  assert.ok(items[0].at <= now);
});
test("おかしな件だけ断り、残りは入れる", async () => {
  const env = fakeEnv();
  const { rejected } = await sync(env, [item("a", 5, {}, "other"), item(""), item("b", 5, "text"), item("c", 5, null), item("d", 5, []),
    item("e", 1.5), item("f", 5, { t: "あ".repeat(200001) }), null, item("ok")]);
  assert.equal(rejected.length, 8);
  assert.ok(rejected.includes("game/f"));
  assert.deepEqual((await sync(env)).items.map((x) => x.id), ["ok"]);
});
test("合言葉、アドレス、回数、中身の形を確かめる", async () => {
  const env = fakeEnv(), ok = { since: 0, items: [] };
  const status = async (...args) => (await call(...args)).status;
  assert.equal(await status(env, ok), 200);
  assert.equal(await status(env, ok, { code: "test-code-0123456780" }), 401);
  assert.equal(await status(env, ok, { origin: "https://other.example" }), 403);
  assert.equal(await status(env, ok, { path: "/other" }), 404);
  assert.equal(await status(env, "", { method: "GET" }), 404);
  assert.equal(await status(fakeEnv({ LIMIT: { limit: async () => ({ success: false }) } }), ok), 429);
  for (const bad of ["{", "null", { since: -1, items: [] }, { since: 0 }, { since: 0, items: Array(51).fill(item("a")) }]) assert.equal(await status(env, bad), 400);
  for (const APP_CODE of [undefined, "", "short"]) assert.equal(await status(fakeEnv({ APP_CODE }), ok, { code: APP_CODE ?? "undefined" }), 500);
});
test("内側の失敗は、中身を出さずに500。アプリから読める", async () => {
  const env = fakeEnv({ DB: { prepare() { throw new Error("secret detail"); } } });
  const res = await call(env, { since: 0, items: [] });
  assert.equal(res.status, 500);
  assert.equal(res.headers.get("access-control-allow-origin"), env.ORIGIN);
  assert.doesNotMatch(await res.text(), /secret/);
});
test("OPTIONS には、許すアドレスだけに答える", async () => {
  const env = fakeEnv();
  const ok = await call(env, null, { method: "OPTIONS" });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("access-control-allow-origin"), env.ORIGIN);
  assert.match(ok.headers.get("access-control-allow-headers"), /authorization/);
  assert.equal((await call(env, null, { method: "OPTIONS", origin: "https://other.example" })).status, 403);
});
test("同じ時刻で断られた件の答えには、先に入ったほうが入る", async () => {
  const env = fakeEnv();
  await sync(env, [item("a", 5, { v: 1 })]);
  assert.deepEqual((await sync(env, [item("a", 5, { v: 2 })])).items, [item("a", 5, { v: 1 })]);
});

// ブラウザではないので origin は付かない
const read = (env, { key = READ, since = "", method = "GET", body } = {}) =>
  worker.fetch(new Request(`https://records.example/read${since === "" ? "" : `?since=${since}`}`, { method, body, headers: { authorization: `Bearer ${key}` } }), env);
test("読むだけの鍵で、記録を50件ずつ順に読める。読んでも記録は変わらない", async () => {
  const env = fakeEnv();
  for (const n of [0, 30]) await sync(env, Array.from({ length: 30 }, (_, k) => item(`g${n + k}`)));
  const before = await sync(env);
  const first = await (await read(env)).json(), second = await (await read(env, { since: first.cursor })).json();
  assert.deepEqual([first.items.length, first.more, second.items.length, second.more], [50, true, 10, false]);
  assert.equal(new Set([...first.items, ...second.items].map((x) => x.id)).size, 60);
  assert.deepEqual((await sync(env)).items, before.items);
});
test("読む入口は、鍵なし、ちがう鍵、合言葉では開かない。鍵が登録されていなければ、だれも入れない", async () => {
  const env = fakeEnv(), status = async (...args) => (await read(...args)).status;
  assert.equal(await status(env), 200);
  for (const key of ["", "read-key-0123456780", CODE]) assert.equal(await status(env, { key }), 401);
  for (const READ_KEY of [undefined, "", "short"]) assert.equal(await status(fakeEnv({ READ_KEY }), { key: READ_KEY ?? "undefined" }), 500);
  assert.equal(await status(fakeEnv({ READ_KEY: CODE }), { key: CODE }), 500); // 合言葉と同じものを登録しても開かない
  assert.equal(await status(fakeEnv({ LIMIT: { limit: async () => ({ success: false }) } })), 429);
  for (const since of ["-1", "1.5", "abc"]) assert.equal(await status(env, { since }), 400);
});
test("読むだけの鍵では書けない", async () => {
  const env = fakeEnv(), body = { since: 0, items: [item("a")] };
  assert.equal((await call(env, body, { code: READ })).status, 401);
  assert.notEqual((await read(env, { method: "POST", body: JSON.stringify(body) })).status, 200);
  assert.deepEqual((await sync(env)).items, []);
});
