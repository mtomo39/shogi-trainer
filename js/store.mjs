import { CAUSES_MAX, EXPORT_REMIND_DAYS, INTERVALS, OPPONENT_MISS } from "./config.mjs";
import { CHECK, COURSES, FOES, FOLLOW, FOLLOW_LAST, GOAL_ONLY, LAST, newCourse, WON } from "./course.mjs";
import { addDays } from "./drill.mjs";
import { positionFrom } from "./rules.mjs";
import { HOW } from "./teach.mjs";
import { CAUSES } from "./tutor.mjs";
import { TOPICS } from "./understand.mjs";

const KEY = "shogi-trainer";
const newCourses = () => Object.fromEntries(Object.keys(COURSES).map((c) => [c, newCourse()]));
const emptyState = () => ({ version: 1, rev: 0, current: null, games: [], drills: [], causes: [], ...newCourses(), practices: [], quizzes: [], firstUsed: null, lastExport: null });

// 時刻だけでは、2台で同時に作ったときに重なる
export const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

// 前の版のつまずきには ID がない
const withKeys = (causes) => causes.map((c) => (c.key === undefined ? { key: newId(), ...c } : c));

export class SaveError extends Error {
  constructor(code) {
    super(code === "stale" ? "別のタブで更新されました" : "保存できませんでした");
    this.code = code; // "full" か "stale"
  }
}

// shortcut: localStorage は約5MBまで（1局およそ4KB、1000局ほど）。足りなくなったら IndexedDB に移す
export class Store {
  constructor(storage) {
    this.storage = storage;
    this.recovered = false;
    this.full = false; // 直前の保存が容量不足で失敗したか
    this.state = emptyState();
    const text = storage.getItem(KEY);
    if (text === null) return;
    try {
      const state = JSON.parse(text);
      if (state?.version !== 1) throw new Error("版が違います");
      for (const c of Object.keys(COURSES)) state[c] ??= newCourse(); // 前の版の記録にはない
      state.practices ??= [];
      state.quizzes ??= [];
      state.causes = withKeys(state.causes ?? []);
      this.state = state;
    } catch {
      storage.setItem(`${KEY}-broken`, text);
      storage.setItem(KEY, JSON.stringify(this.state));
      this.recovered = true;
    }
  }

  save() {
    const saved = this.storage.getItem(KEY);
    if (saved !== null && JSON.parse(saved).rev !== this.state.rev) throw new SaveError("stale");
    try {
      this.storage.setItem(KEY, JSON.stringify({ ...this.state, rev: this.state.rev + 1 }));
    } catch {
      this.full = true;
      throw new SaveError("full");
    }
    this.full = false;
    this.state.rev++;
  }

  exportText(today) {
    this.state.lastExport = today;
    try {
      this.save();
    } catch (e) {
      if (e.code !== "full") throw e; // 容量不足のときこそ書き出しが要る
    }
    return JSON.stringify(this.state);
  }

  replaceWith(state) {
    const old = this.state;
    this.state = { ...state, rev: old.rev };
    try {
      this.save();
    } catch (e) {
      this.state = old;
      throw e;
    }
  }
}

const isDate = (s) => typeof s === "string" && /^\d{4}-\d\d-\d\d$/.test(s)
  && !Number.isNaN(Date.parse(s)) && addDays(s, 0) === s;
const isScore = (s) => Number.isFinite(s?.cp) || (Number.isInteger(s?.mate) && s.mate >= 0 && typeof s.win === "boolean");
const isKind = (k) => ["mated", "missedMate", "material"].includes(k);
const strings = (a) => Array.isArray(a) && a.every((x) => typeof x === "string");

function check(ok, what) {
  if (!ok) throw new Error(`読み込めないファイルです（${what}）`);
}

function checkMoves(moves, what) {
  check(strings(moves), what);
  try { positionFrom(moves); } catch { check(false, `${what}に指せない手がある`); }
}

function checkGame(g, playing) {
  check(typeof g?.id === "string" && typeof g.startedAt === "string" && typeof g.assist === "boolean", "対局");
  check(g.level === undefined || OPPONENT_MISS[g.level - 1] !== undefined, "対局のレベル"); // 前の版の記録にはない
  checkMoves(g.moves, "対局");
  check(playing ? g.result === null : ["win", "lose", "draw"].includes(g.result), "対局の結果");
  check(Array.isArray(g.evals) && g.evals.every((e) => isScore(e?.score) && strings(e.pv)), "対局の評価");
  check(g.evals.length <= g.moves.length + 1, "対局の評価の数");
  if (g.drops === null) return;
  check(g.evals.length === g.moves.length + 1, "対局の評価の数");
  check(Array.isArray(g.drops) && g.drops.every((d) => Number.isInteger(d?.ply) && d.ply >= 0 && d.ply < g.moves.length
    && typeof d.move === "string" && Number.isFinite(d.drop) && (d.kind === null || isKind(d.kind))), "評価落ち");
  for (const { ply, move, best, line } of g.drops) { // 前の版の記録には best と line がない
    if (best !== undefined) checkMoves([...g.moves.slice(0, ply), ...(Array.isArray(best) ? best : [null])], "評価落ち");
    if (line !== undefined) checkMoves([...g.moves.slice(0, ply), move, ...(Array.isArray(line) ? line : [null])], "評価落ち");
  }
}

function checkDrill(d) {
  check(typeof d?.id === "string" && typeof d.key === "string" && isKind(d.kind) && isScore(d.bestScore), "ドリル");
  checkMoves(d.moves, "ドリル");
  check(Number.isInteger(d.stage) && d.stage >= 0 && d.stage < INTERVALS.length && typeof d.graduated === "boolean", "ドリルの回");
  check(isDate(d.due), "ドリルの日付");
  check(Array.isArray(d.history) && d.history.every((h) => isDate(h?.date) && typeof h.correct === "boolean"), "ドリルの記録");
}

function checkCourse(c) {
  const { stage, done, day, passed, checked, words } = c ?? {};
  const unique = (a) => strings(a) && new Set(a).size === a.length;
  check(Number.isInteger(stage) && stage >= 1 && stage <= LAST, "戦法の練習の段階");
  check(unique(done) && done.every((f) => FOES.includes(f)) && done.length < FOES.length
    && (done.length === 0 || stage === GOAL_ONLY || stage === GOAL_ONLY + 1), "戦法の練習の相手");
  check(stage === LAST ? isDate(day) : day === null, "戦法の練習の日付");
  check(passed === null || (stage === LAST && isDate(passed)), "戦法の練習の合格");
  check(typeof checked === "boolean" && (!checked || passed !== null), "戦法の練習の確認");
  check(unique(words), "戦法の練習の言葉");
  return { stage, done, day, passed, checked, words };
}

// 戦法の練習の1回。tactic がない回は棒銀。成功の続きの回には、相手の種類のかわりに、始まりの盤までの手数 from がある。stops は止められた手で、moves には入らない。result が null なら途中でやめた回
const RUN_RESULTS = [null, ...WON, "limit", "lose", "draw"];
const FOLLOW_RESULTS = [null, "mate", "limit", "lose", "draw"];
function checkPractice(p) {
  const what = "戦法の練習の回", follow = p?.tactic === FOLLOW;
  check(typeof p?.id === "string" && !Number.isNaN(Date.parse(p.startedAt)) && typeof p.retry === "boolean"
    && (follow || p.tactic === undefined || Object.hasOwn(COURSES, p.tactic)), what);
  check(Number.isInteger(p.stage) && p.stage >= 1 && p.stage <= (follow ? FOLLOW_LAST : CHECK), what);
  check(follow ? FOLLOW_RESULTS.includes(p.result) : FOES.includes(p.foe) && RUN_RESULTS.includes(p.result), what);
  checkMoves(p.moves, what);
  check(!follow || (p.from % 2 === 0 && p.from >= 0 && p.from <= p.moves.length), what);
  check(Array.isArray(p.stops), what);
  for (const s of p.stops) {
    check(Number.isInteger(s?.ply) && s.ply >= (follow ? p.from : 0) && s.ply <= p.moves.length && (s.cause === undefined || isCause(s.cause)), what);
    checkMoves([...p.moves.slice(0, s.ply), s.move], what);
  }
}

// 基礎練習の1回。right は、1回目の答えで正解した数
const checkQuiz = (q) => check(typeof q?.id === "string" && !Number.isNaN(Date.parse(q.startedAt)) && TOPICS.some((t) => t.id === q.topic)
  && Number.isInteger(q.count) && q.count > 0 && Number.isInteger(q.right) && q.right >= 0 && q.right <= q.count, "基礎練習の回");

const isCause = (c) => typeof c?.id === "string" && Object.hasOwn(CAUSES, c.id)
  && (c.type === undefined ? !["far", "move", "block"].includes(c.id) : Object.hasOwn(HOW, c.type));
const checkCause = (c) => check(isDate(c?.date) && isCause(c) && (c.key === undefined || typeof c.key === "string"), "練習の記録");

const CHECKS = new Map([["game", (g) => checkGame(g, false)], ["drill", checkDrill], ["bogin", checkCourse], ["practice", checkPractice], ["cause", checkCause], ["quiz", checkQuiz]]);
export function checkItem(kind, body) {
  check(CHECKS.has(kind), "知らない種類");
  CHECKS.get(kind)(body);
}

export function parseImport(text) {
  let s;
  try { s = JSON.parse(text); } catch { check(false, "形式が違う"); }
  check(s?.version === 1, "版が違う");
  check(Array.isArray(s.games) && Array.isArray(s.drills), "対局かドリルがない");
  s.games.forEach((g) => checkGame(g, false));
  s.drills.forEach(checkDrill);
  if (s.current) checkGame(s.current, true);
  for (const k of ["firstUsed", "lastExport"]) check(s[k] == null || isDate(s[k]), "日付");
  const causes = s.causes ?? []; // 前の版の記録にはない
  check(Array.isArray(causes) && causes.length <= CAUSES_MAX, "練習の記録");
  causes.forEach(checkCause);
  const practices = s.practices ?? [];
  check(Array.isArray(practices), "戦法の練習の回");
  practices.forEach(checkPractice);
  const quizzes = s.quizzes ?? [];
  check(Array.isArray(quizzes), "基礎練習の回");
  quizzes.forEach(checkQuiz);
  const courses = Object.fromEntries(Object.keys(COURSES).map((c) => [c, s[c] === undefined ? newCourse() : checkCourse(s[c])]));
  const { current, games, drills, firstUsed, lastExport } = s;
  return { ...emptyState(), current: current ?? null, games, drills, causes: withKeys(causes), ...courses, practices, quizzes, firstUsed: firstUsed ?? null, lastExport: lastExport ?? null };
}

export function needsExport({ firstUsed, lastExport }, today) {
  const since = lastExport ?? firstUsed;
  return since !== null && addDays(since, EXPORT_REMIND_DAYS) <= today;
}
// 試し
