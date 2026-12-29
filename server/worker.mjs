// 記録を受け取り、ほかの端末で変わった分を返す（POST /sync）。別の鍵で読むだけの入口もある（GET /read?since=番号）。消す窓口は作らない
const KINDS = ["game", "drill", "bogin", "practice", "cause", "quiz"];
const ITEMS = 50; // 一度に送る件と受け取る件の上限
const BODY_MAX = 200000; // 1件の文字数の上限
const REQUEST_MAX = 4000000;
const CODE_MIN = 16;

// 同じ時刻なら先に入ったほうを残す。入れ替えると seq が新しくなり、ほかの端末に届く
const PUT = `INSERT OR REPLACE INTO records (kind, id, at, body) SELECT ?1, ?2, ?3, ?4
  WHERE NOT EXISTS (SELECT 1 FROM records WHERE kind = ?1 AND id = ?2 AND at >= ?3)`;
const GET = "SELECT seq, kind, id, at, body FROM records WHERE seq > ?1 ORDER BY seq LIMIT ?2";

const digest = async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
// 長さや途中までの一致が、かかる時間に出ないようにくらべる
async function same(a, b) {
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  return x.reduce((diff, v, i) => diff | (v ^ y[i]), 0) === 0;
}

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const valid = (x) => KINDS.includes(x?.kind) && typeof x.id === "string" && x.id.length > 0 && x.id.length <= 100
  && Number.isSafeInteger(x.at) && x.at >= 0 && isObject(x.body) && JSON.stringify(x.body).length <= BODY_MAX;

async function exchange(db, { since, items }) {
  const now = Date.now(), good = items.filter(valid);
  const puts = good.map(({ kind, id, at, body }) => db.prepare(PUT).bind(kind, id, Math.min(at, now), JSON.stringify(body)));
  const rows = (await db.batch([...puts, db.prepare(GET).bind(since, ITEMS + 1)])).at(-1).results;
  const page = rows.slice(0, ITEMS);
  // 送ったとおりに入った件は返さない。同じ時刻で断られた件は中身が違うので返る
  const sent = new Set(good.map((x) => `${x.kind}/${x.id}/${Math.min(x.at, now)}/${JSON.stringify(x.body)}`));
  return {
    items: page.filter((r) => !sent.has(`${r.kind}/${r.id}/${r.at}/${r.body}`)).map(({ kind, id, at, body }) => ({ kind, id, at, body: JSON.parse(body) })),
    cursor: page.at(-1)?.seq ?? since,
    more: rows.length > ITEMS,
    now,
    rejected: items.filter((x) => !valid(x)).map((x) => `${x?.kind}/${x?.id}`),
  };
}

export default {
  async fetch(request, env) {
    const cors = { "access-control-allow-origin": env.ORIGIN, vary: "origin", "cache-control": "no-store" };
    const reply = (status, body = {}) => Response.json(body, { status, headers: cors });
    const { pathname, searchParams } = new URL(request.url);
    const reading = request.method === "GET" && pathname === "/read"; // ブラウザの外から読むので、origin は付かない
    if (!reading && request.headers.get("origin") !== env.ORIGIN) return new Response(null, { status: 403 });
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...cors, "access-control-allow-methods": "POST",
        "access-control-allow-headers": "authorization, content-type", "access-control-max-age": "86400" } });
    }
    if (!reading && (request.method !== "POST" || pathname !== "/sync")) return reply(404);
    try {
      const { success } = await env.LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "unknown" });
      if (!success) return reply(429);
      const key = reading ? env.READ_KEY : env.APP_CODE;
      if (!(key?.length >= CODE_MIN)) return reply(500); // 登録し忘れたまま、誰でも入れる形にしない
      if (reading && await same(key, env.APP_CODE)) return reply(500); // 読むだけの鍵で書けてしまう登録を断る
      if (!await same(request.headers.get("authorization") ?? "", `Bearer ${key}`)) return reply(401);
      if (reading) {
        const since = Number(searchParams.get("since") ?? 0);
        return Number.isSafeInteger(since) && since >= 0 ? reply(200, await exchange(env.DB, { since, items: [] })) : reply(400);
      }
      if (Number(request.headers.get("content-length")) > REQUEST_MAX) return reply(413);
      const body = await request.json().catch(() => null);
      if (!Number.isSafeInteger(body?.since) || body.since < 0 || !Array.isArray(body.items) || body.items.length > ITEMS) return reply(400);
      return reply(200, await exchange(env.DB, body));
    } catch (e) {
      console.error(e.message);
      return reply(500);
    }
  },
};
