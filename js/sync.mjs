// 記録をほかの端末と合わせる。件ごとの指紋を前回とくらべて変わった件を見つけ、受付（server/worker.mjs）と送受信する
import { CAUSES_MAX, SYNC_ITEMS } from "./config.mjs";
import { COURSES, newCourse } from "./course.mjs";
import { checkItem } from "./store.mjs";
import { VERSIONS } from "./versions.mjs";

const KEY = "shogi-trainer-sync"; // 合言葉が入る。記録とは別に置き、書き出しに入れない
const CHARS = 500000; // 一度に送る文字数の目安
// 前の版が飛ばした記録を、新しい版で受け取り直す
// shortcut: 公開のたびに全部を1回受け取り直す。記録が数千件になって遅くなったら、読める種類が増えたときだけにする
const FORMAT = VERSIONS.length;
const OLDEST = 1; // 前からある件の時刻。どの新しい変更にも負ける

// known は件ごとの [変えた時刻, 指紋, 送ったか]。送ったかは false、返事がまだの "tried"、true のどれか。first は最初の送受信が終わるまで true
export const newLink = (code) => ({ code, format: FORMAT, cursor: 0, first: true, known: {}, skipped: 0 });
export const saveLink = (storage, link) => storage.setItem(KEY, JSON.stringify(link));

// recovered は、記録が壊れて新しく始めたか。控えだけが残ると受け取り直さないので、控えも始めに戻す
export function openLink(storage, recovered) {
  let link;
  try { link = JSON.parse(storage.getItem(KEY)); } catch { return null; }
  if (!link || (!recovered && link.format === FORMAT)) return link;
  link = recovered ? newLink(link.code) : { ...link, format: FORMAT, cursor: 0 };
  try { saveLink(storage, link); } catch { /* 端末がいっぱい。次に開いたときにやり直す */ }
  return link;
}

function fingerprint(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}-${(hash >>> 0).toString(36)}`;
}

const isNew = ({ stage, done, passed }) => stage === 1 && done.length === 0 && passed === null;
// 解析の途中は送らない。別の端末で終わった解析に、途中のものを重ねないため
const gameBody = (g) => (g.drops === null ? { ...g, evals: [] } : g);

// 戦法の進み具合は、種類はどれも bogin で、ID で分ける。棒銀の ID は前の版から course
const COURSE_AT = Object.fromEntries(Object.keys(COURSES).map((c) => [c === "bogin" ? "course" : c, c]));

function itemsOf({ games, drills, practices, causes, quizzes = [], ...state }) {
  return [
    ...games.map((g) => ["game", g.id, gameBody(g)]), ...drills.map((d) => ["drill", d.id, d]), ...practices.map((p) => ["practice", p.id, p]),
    ...causes.map((c) => ["cause", c.key, c]), ...quizzes.map((q) => ["quiz", q.id, q]), ...Object.entries(COURSE_AT).filter(([, c]) => !isNew(state[c])).map(([id, c]) => ["bogin", id, state[c]]),
  ].map(([kind, id, body]) => ({ kind, id, body }));
}

function timeOf({ kind, body }, before, first, now) {
  // 前からある件。送ってみたあとなら届いているかもしれないので、新しい変更として扱う。
  // 戦法の段階だけは、先に合言葉を入れた端末のものを残すため、返事があるまで古いままにする
  if (first && (kind === "bogin" ? before?.[2] !== true : !before?.[2])) return OLDEST;
  if (before) return Math.max(now, before[0] + 1); // 時計が遅れていても、見た変更よりは新しい
  return kind === "drill" && body.history.length === 0 ? OLDEST : now; // まだ答えていない問題が、答えた問題に勝たないように
}

// 変わった件に時刻を付け、まだ送っていない件を返す
export function stamp(state, link, now) {
  return itemsOf(state).flatMap((item) => {
    const key = `${item.kind}/${item.id}`, print = fingerprint(JSON.stringify(item.body)), before = link.known[key];
    if (before?.[1] !== print) link.known[key] = [timeOf(item, before, link.first, now), print, false];
    const [at, , sent] = link.known[key];
    return sent === true ? [] : [{ ...item, at }];
  });
}

const LISTS = { game: "games", drill: "drills", practice: "practices", cause: "causes", quiz: "quizzes" };
const idOf = (kind, body) => (kind === "cause" ? body.key : body.id);
const better = (a, b) => a.history.length > b.history.length || (a.history.length === b.history.length && a.id < b.id);

// 1件を入れる。ほかの件は同じもののまま残すので、配列だけ作り直す
function put(state, { kind, id, body }) {
  if (kind === "bogin") {
    const c = COURSE_AT[id];
    state[c] = { ...body, words: [...new Set([...body.words, ...state[c].words])] };
    return;
  }
  const list = [...state[LISTS[kind]]], i = list.findIndex((x) => idOf(kind, x) === id);
  const twin = kind === "drill" && i < 0 ? list.findIndex((d) => d.key === body.key) : -1; // 同じ局面の別の問題
  if (twin >= 0 && !better(body, list[twin])) return;
  if (i >= 0 || twin >= 0) list[Math.max(i, twin)] = body;
  else list.push(body);
  state[LISTS[kind]] = list;
}

function tidy(state) {
  const by = (key) => (a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0);
  state.games = [...state.games].sort(by("startedAt"));
  state.practices = [...state.practices].sort(by("startedAt"));
  state.quizzes = [...state.quizzes].sort(by("startedAt"));
  state.causes = [...state.causes].sort(by("date")).slice(-CAUSES_MAX);
}

function receive(state, link, items) {
  let changed = false;
  for (const item of items) {
    try {
      checkItem(item.kind, item.body);
      if (item.kind === "bogin" ? !Object.hasOwn(COURSE_AT, item.id) : idOf(item.kind, item.body) !== item.id) throw new Error("ID が違う");
    } catch {
      link.skipped++;
      continue;
    }
    const key = `${item.kind}/${item.id}`, print = fingerprint(JSON.stringify(item.body)), [at, mine] = link.known[key] ?? [-1];
    if (item.at < at || (item.at === at && print === mine)) continue; // 同じ時刻なら、受付にあるほうを使う
    put(state, item);
    link.known[key] = [item.at, print, true];
    changed = true;
  }
  if (changed) tidy(state);
}

// 読み込んだファイルから、端末にない件だけを足す。次の送受信で送られる
export function addMissing(state, link, next, now) {
  stamp(state, link, now);
  const courses = Object.fromEntries(Object.keys(COURSES).map((c) => [c, isNew(state[c]) && next[c] ? next[c] : newCourse()]));
  for (const item of itemsOf({ ...next, ...courses })) {
    if (!link.known[`${item.kind}/${item.id}`]) put(state, item);
  }
  if (!state.current && next.current && !state.games.some((g) => g.id === next.current.id)) state.current = next.current;
  tidy(state);
}

function batch(items) {
  let chars = 0;
  return items.slice(0, SYNC_ITEMS).filter((x, i) => (chars += JSON.stringify(x.body).length) <= CHARS || i === 0);
}

// 送り終えて全部受け取るまで続ける。
// 答え: done は全部終わり、later はまた今度、code は合言葉が違う、full は端末がいっぱい
export async function exchange(store, link, { post, now, canMerge, persist }) {
  const attempt = (write) => {
    try { write(); return true; } catch (e) {
      if (e.code === "stale") throw e;
      return false;
    }
  };
  if (link.first && !attempt(() => store.save())) return "full"; // つまずきに付けた ID を残す
  for (;;) {
    const items = batch(stamp(store.state, link, now()));
    const prints = items.map((x) => link.known[`${x.kind}/${x.id}`][1]);
    const mark = (at, sent) => items.forEach((x, i) => { link.known[`${x.kind}/${x.id}`] = [Math.min(x.at, at), prints[i], sent]; });
    mark(Infinity, "tried");
    if (!attempt(persist)) return "full";
    let reply;
    try { reply = await post({ since: link.cursor, items }); } catch { return "later"; }
    if (reply.status === 401) return "code";
    if (reply.status !== 200) return "later";
    const { data } = reply;

    mark(data.now, true);
    stamp(store.state, link, now()); // 送っている間に変わった件を、もう一度まだ送っていない件にする
    if (!canMerge()) {
      attempt(persist);
      return "later";
    }
    const before = { ...store.state }, known = { ...link.known }, { skipped } = link;
    receive(store.state, link, data.items);
    if (data.items.length > 0 && !attempt(() => store.save())) {
      const { rev } = store.state;
      Object.assign(store.state, before, { rev });
      Object.assign(link, { known, skipped });
      return "full";
    }
    link.cursor = data.cursor;
    const rest = data.more || stamp(store.state, link, now()).length > 0;
    if (!rest) link.first = false;
    if (!attempt(persist)) return "full";
    if (!rest) return "done";
  }
}
