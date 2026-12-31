// 過去の対局と戦法の練習を見返すための文と手順
import { pickForReview } from "./blunder.mjs";
import { CHECK, COURSES, FOLLOW, WON } from "./course.mjs";
import { positionFrom } from "./rules.mjs";
import { describe } from "./teach.mjs";

const RESULTS = { win: "勝ち", lose: "負け", draw: "引き分け" };

function day(startedAt) {
  const d = new Date(startedAt);
  return Number.isNaN(d.getTime()) ? null : `${d.getMonth() + 1}月${d.getDate()}日`;
}
const line = (...parts) => parts.filter(Boolean).join("　");
const count = (name, n) => (n > 0 ? `${name} ${n}つ` : `${name}はありません`);

export const gameRow = ({ startedAt, result, level, drops }) => ({
  title: line(day(startedAt), RESULTS[result], level && `レベル${level}`),
  note: drops ? count("悪かった手", pickForReview(drops).length) : "解析がまだです",
});

export const practiceRow = ({ tactic = "bogin", base, startedAt, stage, result, stops }) => ({
  title: line(day(startedAt), tactic === FOLLOW ? (base ? `${COURSES[base]}の成功の続き` : "成功の続き") : COURSES[tactic], stage === CHECK ? "確認" : `段階${stage}`, result === null ? "途中でやめた"
    : tactic === FOLLOW ? (result === "mate" ? "勝ち" : "まだ勝ちきっていない") : WON.includes(result) ? "成功" : "まだ成功していない"),
  note: count("止められた手", stops.length),
});

// 指した手を1手ずつ並べ、止められた手はその場面に挟む
// from は、成功の続きの始まりの盤までの手数
export function practiceSteps({ moves, stops, from = 0 }) {
  const steps = [];
  for (let ply = from; ply <= moves.length; ply++) {
    const before = moves.slice(0, ply), pos = positionFrom(before), here = stops.filter((s) => s.ply === ply);
    for (const { move } of here) {
      steps.push({ moves: [...before, move], text: `${describe(pos, move)}\nこの手は止められました。`, marks: { [move.slice(2, 4)]: "missed" } });
    }
    if (ply < moves.length) steps.push({ moves: [...before, moves[ply]], text: (here.length > 0 ? "指し直して、" : "") + describe(pos, moves[ply]) });
  }
  return steps;
}
