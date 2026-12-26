import { DAILY_MAX, INTERVALS, MATE_MAX, OK_GAP } from "./config.mjs";
import { pickForDrill } from "./blunder.mjs";
import { positionFrom, positionKey } from "./rules.mjs";
import { flip, matesWithin, toCp } from "./score.mjs";

const pad = (n) => String(n).padStart(2, "0");
export const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function addDays(date, n) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function makeDrills(game, existing, today) {
  const keys = new Set(existing.map((d) => d.key));
  const result = [];
  for (const { ply, kind } of pickForDrill(game.drops)) {
    const moves = game.moves.slice(0, ply);
    const key = positionKey(positionFrom(moves));
    if (keys.has(key)) continue;
    keys.add(key);
    result.push({
      id: `${game.id}-${ply}`, moves, key, kind, bestScore: game.evals[ply].score,
      stage: 0, due: today, graduated: false, history: [],
    });
  }
  return result;
}

export function todaysDrills(drills, today) {
  const answered = drills.flatMap((d) => d.history).filter((h) => h.date === today).length;
  return drills.filter((d) => !d.graduated && d.due <= today)
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, Math.max(0, DAILY_MAX - answered));
}

export function recordAnswer(drill, correct, today) {
  const history = [...drill.history, { date: today, correct }];
  if (correct && drill.stage === INTERVALS.length - 1) return { ...drill, history, graduated: true };
  const stage = correct ? drill.stage + 1 : 1;
  return { ...drill, history, stage, due: addDays(today, INTERVALS[stage]) };
}

// after は指したあとの、相手の手番の評価
export function isCorrect(drill, after) {
  const mine = flip(after.score);
  if (drill.kind === "missedMate") return matesWithin(mine, MATE_MAX - 1); // 自分が1手指した残り
  if (matesWithin(after.score, MATE_MAX)) return false;
  return toCp(drill.bestScore) - toCp(mine) <= OK_GAP;
}

export const assistFor = (stage) => ({ attacks: stage <= 1, threatened: stage <= 2 });
