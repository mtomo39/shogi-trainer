// 指した手から、何がわかっているかを決め、次にやることを選ぶ。判定は保存せず、記録から毎回計算する
import { BACK_FAILS, KNOWN_RATE, LEVEL_GAMES, SCENES_MAX, SCENES_MIN } from "./config.mjs";
import { CHECK, COURSES, FOLLOW, FOLLOW_LAST, followStage, GOAL_ONLY, status as courseStatus } from "./course.mjs";
import { moments } from "./diagnose.mjs";
import { judged } from "./log.mjs";
import { usable } from "./middle.mjs";
import { ROUNDS } from "./round.mjs";
import { TSUME_LEVELS } from "./tsume.mjs";

// 習う順番。後ろに足していく。concepts は直し方（coach.mjs）。after の戦法に合格するまでは、次にやることに出さない
export const TOPICS = [
  { id: "safe", name: "駒をただで取られない", scene: "駒を取られそうな場面", concepts: ["target", "land", "guard"] },
  { id: "take", name: "得して取れる駒を取る", scene: "得して取れる駒があった場面", concepts: ["take"] },
  { id: "trade", name: "駒の交換で損をしない", scene: "駒を取ると、取り返される場面", concepts: ["trade"] },
  { id: "king", name: "自分の玉の危険に気づく", concepts: ["king"] },
  { id: "mate", name: "相手の詰みを見つける", scene: "3手以内で詰ませられた場面", concepts: ["mate"] },
  { id: "bogin", name: "棒銀を決める" },
  { id: "switch", name: "続けるか変えるかを見分ける", after: "bogin" },
  { id: FOLLOW, name: "成功のあと、勝ちきる", after: "bogin" },
  { id: "save", name: "取られそうな駒の助け方を選ぶ", after: "bogin" },
  { id: "threat", name: "詰めろに気づいて受ける", after: "bogin" },
  { id: "reply", name: "王手の受け方を選ぶ", after: "bogin" },
  { id: "middle", name: "中盤で、することを決める", after: "bogin" },
  { id: "race", name: "どちらの玉が先に詰むかをくらべる", after: "bogin" },
  { id: "tsume", name: "やさしい5手詰を解く", after: "bogin" },
  { id: "nari", name: "取られない成り駒を作る", after: "bogin" },
  { id: "file8", name: "飛車先を守る", after: "bogin" },
  { id: "castle", name: "玉を安全な所へ動かす", scene: "40手より長い対局", concepts: ["castle"] },
  { id: "migi", name: "右四間飛車を決める" },
];

const failedOften = (games) => games.slice(-LEVEL_GAMES).filter((g) => g.includes(false)).length >= BACK_FAILS;

// games は対局ごとの、場面でできたかどうか。quizzes は古い順の、確かめる問題の結果
export function settle(games, quizzes = []) {
  let status = "unsure", ok = 0, count = 0;
  const judge = (often) => {
    if (count < SCENES_MIN) return;
    if (ok / count >= KNOWN_RATE) status = "known";
    else if (status === "known") status = often ? "back" : "known";
    else if (status === "unsure") status = "yet";
  };
  games.forEach((_, i) => {
    const seen = games.slice(0, i + 1).flat().slice(-SCENES_MAX);
    count = seen.length;
    ok = seen.filter(Boolean).length;
    judge(failedOften(games.slice(0, i + 1)));
  });
  for (let i = quizzes.length - 1; i >= 0 && count < SCENES_MIN; i--) {
    ok += quizzes[i].right;
    count += quizzes[i].count;
    judge(false);
  }
  return { status, ok, count };
}

function judgeCourse(state, id) {
  const runs = state.practices.filter((p) => (p.tactic ?? "bogin") === id);
  if (state[id].passed) return "known";
  if (runs.some((p) => p.stage === CHECK) && state[id].stage >= GOAL_ONLY) return "back"; // 合格のあとの確認で失敗した
  return runs.length > 0 || state[id].stage > 1 ? "yet" : "unsure";
}

// 5手詰で、次に解くむずかしさ。できたものの次。まだなければ、解いた中でいちばんやさしいもの。全部できたら、ある数より1つ大きい
export function tsumeStep(quizzes) {
  const of = (level) => quizzes.filter((q) => q.topic === "tsume" && q.level === level), tried = Object.keys(TSUME_LEVELS).map(Number).filter((level) => of(level).length > 0);
  const cleared = tried.filter((level) => settle([], of(level)).status === "known");
  return cleared.length > 0 ? cleared.at(-1) + 1 : tried[0] ?? 1;
}

// shortcut: 開いたときに全部の対局を調べる（PCで200局に約1.3秒）。待たされるようになったら、対局ごとの場面を保存する
export function understand(state) {
  const games = state.games.filter((g) => g.drops && (g.log || !g.assist)); // 前の版の補助つきの対局は、どの手で助けを見たかがわからない
  const seen = (g, id) => moments(g).scenes.filter((s) => s.id === id && !(s.helped && s.ok)).map((s) => s.ok); // 助けを見てできた場面は、数えない
  return TOPICS.map((topic) => {
    const { id, concepts } = topic;
    if (Object.hasOwn(COURSES, id)) return { ...topic, status: judgeCourse(state, id), fails: [] };
    if (id === FOLLOW) return { ...topic, status: followStage(state.practices) > FOLLOW_LAST ? "known" : state.practices.some((p) => p.tactic === FOLLOW && !p.base) ? "yet" : "unsure", fails: [] };
    if (id === "switch") return { ...topic, ...settle(state.games.map(judged), state.quizzes.filter((q) => q.topic === id)), fails: [] }; // 対局中のヒントで見分けた結果も数える
    const quizzes = state.quizzes.filter((q) => q.topic === id);
    if (id === "tsume") return { ...topic, status: quizzes.length === 0 ? "unsure" : tsumeStep(quizzes) > Object.keys(TSUME_LEVELS).length ? "known" : "yet", fails: [] };
    if (ROUNDS.includes(id)) return { ...topic, ...settle([], quizzes), fails: [] };
    const fails = games.flatMap((game) => moments(game).fails.filter((f) => concepts.includes(f.id)).map((f) => ({ game, ...f })));
    if (id !== "king") return { ...topic, ...settle(games.map((g) => seen(g, id)), quizzes), fails, quizzed: quizzes.length > 0 && games.flatMap((g) => seen(g, id)).length < SCENES_MIN };
    // 玉の危険は、気づけた場面を盤から数えられない（docs の設計書）
    const known = settle([], quizzes), often = failedOften(games.map((g) => moments(g).fails.map((f) => f.id !== "king")));
    return { ...topic, ...known, status: often ? (known.status === "known" ? "back" : "yet") : known.status, often, fails };
  });
}

// 次にやること。null なら、1局指す
export function nextUp(state, today, list = understand(state)) {
  const bogin = list.find((x) => x.id === "bogin");
  if (state.games.length === 0) return bogin.status === "unsure" ? bogin : null;
  const left = list.filter((x) => x.status !== "known" && !(x.after && !state[x.after].passed) && !(x.id === "middle" && usable(state.games).length === 0) && !(Object.hasOwn(COURSES, x.id) && courseStatus(state[x.id], today) === "wait"));
  const order = [...left.filter((x) => x.status === "back"), ...left.filter((x) => x.status !== "back")];
  // 同じものが2回続いたら、その次を出す
  const done = [...state.games.map((g) => [g.startedAt, null]), ...state.quizzes.map((q) => [q.startedAt, q.topic]),
    ...state.practices.map((p) => [p.startedAt, p.base ?? p.tactic ?? "bogin"])].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-2).map((x) => x[1]);
  const tired = done[0] === done[1] ? done[0] : null;
  return order.find((x) => x.id !== tired) ?? order[0] ?? null;
}

// before から判定が変わったもの。5手詰の「まだ」は、むずかしさの途中なので言わない
export const changes = (before, after) => after.filter((x) => x.status !== "unsure" && !(x.id === "tsume" && x.status === "yet") && before.find((b) => b.id === x.id).status !== x.status);
