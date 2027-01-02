// 受け方、中盤、終盤、5手詰、短い対局の1回分を記録し、何回かを通して、どこでまちがえやすいかを数える
import { HABIT_RUNS } from "./config.mjs";

// keep は記録に入れる（同じ id なら上書きする）。1問ごとに入れるので、途中でやめても、そこまでが残る。
// pose の board は、まちがえた問題の盤として残すもの
export function createRound(topic, keep, more = {}) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, startedAt = new Date().toISOString(), misses = [];
  let posed = 0, count = 0, right = 0, clean = true, board = {};
  const result = () => ({ id, startedAt, topic, count, right, ...more, misses: [...misses] });
  return {
    result,
    pose(now) { posed++; clean = true; board = now; },
    // 返したものに書き足すと、次に残すときに入る
    miss(detail) {
      const entry = { q: posed, ...board, ...detail };
      clean = false;
      count = posed;
      misses.push(entry);
      keep(result());
      return entry;
    },
    helped() { clean = false; }, // 答えやヒントを見た
    solved() {
      if (clean) right++;
      clean = false;
      count = posed;
      keep(result());
    },
  };
}

// まちがい1つの言い方。言えないものは undefined
const STEPS = {
  threat: { see: "相手の最初の王手を見つけられなかった", defend: "受けたけれど、まだ詰まされる形だった" },
  middle: { side: "有利か不利かを、読みちがえた", action: "いちばん急ぐことを、選びまちがえた", move: "することは合っていたが、選んだ手が悪かった" },
  race: { mate: "詰みがあるのに、詰ます手を見つけられなかった", guard: "受けたけれど、まだ詰まされる形だった", attack: "攻める手で、損をした" },
};
const PLANS = { mate: "相手の玉が詰むのに、ほかのことを選んだ", guard: "自分の玉が危ないのに、受けなかった", attack: "余裕があるのに、攻めなかった" };
const PLIES = { 0: "1手目の王手をまちがえた", 2: "3手目の王手をまちがえた", 4: "最後の王手をまちがえた" };
const NARI = { safe: "取られない所で、相手に成られた", ignored: "相手の成り駒を、すぐに取らなかった", mate: "玉を詰まされた" };
const FILE8 = { broken: "左側を破られた", mate: "玉を詰まされた" };
const pick = (table, key) => (Object.hasOwn(table, key) ? table[key] : undefined);
const SAY = {
  save: ({ saves, way }) => (saves === false ? "ねらわれた駒を、助けていなかった" : saves === true ? (way ? `${way}手を選んだが、もっと良い助け方があった` : "駒は助かるが、もっと良い手があった") : undefined),
  reply: ({ kind, drop }) => (kind === "mated" ? (drop ? "相手が持ち駒を打って詰ませる受けを選んだ" : "相手の盤の駒で詰まされる受けを選んだ") : kind === "material" ? "駒を大きく損する受けを選んだ" : kind === null ? "もっと良い受けがあった" : undefined),
  threat: ({ step, picked }) => (step === "judge" ? (picked ? "まだ大丈夫な盤を、詰まされると答えた" : "詰めろなのに、まだ大丈夫と答えた") : pick(STEPS.threat, step)),
  middle: ({ step }) => pick(STEPS.middle, step),
  race: ({ step, plan }) => (step === "plan" ? pick(PLANS, plan) : pick(STEPS.race, step)),
  tsume: ({ ply }) => pick(PLIES, ply),
  nari: ({ kind }) => pick(NARI, kind),
  file8: ({ kind }) => pick(FILE8, kind),
};
export const ROUNDS = Object.keys(SAY);

// 新しいほうから HABIT_RUNS 回の、正解の数と、いちばん多いまちがい。ほかの端末や読み込んだファイルから来るので、読めないものは飛ばす
export function trend(quizzes, topic) {
  const runs = quizzes.filter((q) => q.topic === topic).slice(-HABIT_RUNS), said = new Map();
  for (const m of runs.flatMap((q) => (Array.isArray(q.misses) ? q.misses : []))) {
    const what = m && typeof m === "object" ? SAY[topic](m) : undefined;
    if (what) said.set(what, (said.get(what) ?? 0) + 1);
  }
  const [what, n] = [...said].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  const sum = (key) => runs.reduce((a, q) => a + q[key], 0);
  return { runs: runs.length, count: sum("count"), right: sum("right"), what, n };
}

// まちがいの傾向は、2回以上あったものだけを言う
export function trendText(quizzes, topic) {
  const { runs, count, right, what, n } = trend(quizzes, topic);
  if (runs === 0) return "";
  return `${runs < HABIT_RUNS ? "これまで" : "最近の"}${runs}回、${count}問のうち${right}問を1回で正解。${n > 1 ? `\nいちばん多いまちがいは「${what}」で、${n}回です。` : ""}`;
}
