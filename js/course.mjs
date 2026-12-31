// 戦法の練習の段階の進み方
import { RECHECK_DAYS } from "./config.mjs";
import { addDays } from "./drill.mjs";

export const COURSES = { bogin: "棒銀", migi: "右四間飛車" }; // 戦法。進み具合は、記録の同じ名前の所に入る
export const FOES = ["open", "gold", "solid"]; // 相手の種類。守らない、金だけ、しっかり守る
export const WON = ["dragon", "gain", "file3", "file4", "mate"]; // 成功した回の結果
export const LEARN_MAX = 3; // ここまでは1手ずつ教える
export const GOAL_ONLY = 4; // 目標だけを見せる段階
export const LAST = 6;
export const CHECK = 7; // 合格後の確認の回

// done は、段階4で成功した相手か、段階5で続けて成功した相手。day は段階5を終えた日
export const newCourse = () => ({ stage: 1, done: [], day: null, passed: null, checked: false, words: [] });

export function status({ stage, day, passed, checked }, today) {
  if (passed) return !checked && addDays(passed, RECHECK_DAYS) <= today ? "check" : "passed";
  return stage === LAST && today <= day ? "wait" : "learn";
}

export function pickFoe(stage, done, random = Math.random) {
  if (stage <= LEARN_MAX) return FOES[stage - 1];
  const rest = FOES.filter((f) => !done.includes(f));
  return rest[Math.floor(random() * rest.length)];
}

// 1回の練習の結果で進み具合を変える。前の段階のやり直しでは変えない
export function finish(course, { stage, foe, won, stopped }, today) {
  if (stage === CHECK) {
    if (status(course, today) !== "check") return course;
    return won && !stopped ? { ...course, checked: true } : { ...newCourse(), stage: GOAL_ONLY, words: course.words };
  }
  if (stage !== course.stage || course.passed) return course;
  const ok = won && (stage <= GOAL_ONLY || !stopped);
  if (stage <= LEARN_MAX) return ok ? { ...course, stage: stage + 1 } : course;
  if (stage === LAST) return ok && status(course, today) === "learn" ? { ...course, passed: today } : course;
  if (!ok) return stage === GOAL_ONLY ? course : { ...course, done: [] };
  const done = [...new Set([...course.done, foe])];
  if (done.length < FOES.length) return { ...course, done };
  return { ...course, stage: stage + 1, done: [], day: stage + 1 === LAST ? today : null };
}

// 成功の続きの練習（follow.mjs）。段階は保存せず、練習の回から毎回計算する。FOLLOW_LAST をこえたら合格
export const FOLLOW = "follow";
export const FOLLOW_LAST = 3;
// base は、どの戦法の続きか。base がない回は棒銀
export const followStage = (practices, base = "bogin") => practices.reduce((stage, p) => (p.tactic === FOLLOW && (p.base ?? "bogin") === base && p.stage === stage && p.result === "mate" ? stage + 1 : stage), 1);
