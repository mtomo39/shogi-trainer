// 直近の対局とその前の対局をくらべて、くり返す失敗とへった失敗を見つける
import { HABIT_BEFORE_MIN, HABIT_COUNT_MIN, HABIT_GAMES, HABIT_MIN, HABIT_RUNS } from "./config.mjs";
import { moments } from "./diagnose.mjs";

export function habits(games, { castle = true } = {}) {
  const done = games.filter((g) => g.drops);
  if (done.length < HABIT_MIN) return { need: HABIT_MIN - done.length };
  const recent = done.slice(-HABIT_GAMES), before = done.slice(-2 * HABIT_GAMES, -HABIT_GAMES);
  // 種類ごとの、出た対局の数と回数
  const tally = (list) => {
    const found = {};
    for (const game of list) {
      const ids = moments(game).fails.map((f) => f.id).filter((id) => castle || id !== "castle");
      for (const id of ids) (found[id] ??= { games: 0, count: 0 }).count++;
      for (const id of new Set(ids)) found[id].games++;
    }
    return found;
  };
  const now = tally(recent), old = tally(before);
  const better = before.length < HABIT_BEFORE_MIN ? [] : Object.entries(old)
    .map(([id, { count }]) => ({ id, before: count, count: now[id]?.count ?? 0 }))
    .filter((x) => x.before >= HABIT_COUNT_MIN && x.count / recent.length <= x.before / before.length / 2);
  const list = Object.entries(now).map(([id, x]) => ({ id, ...x }))
    .filter((x) => x.games >= recent.length / 2 && !better.some((b) => b.id === x.id)).sort((a, b) => b.games - a.games);
  return { recent: recent.length, before: before.length, list, better };
}

// 戦法の練習で止められた手の数。前とくらべられるだけの回数がなければ null
export function stopTrend(practices) {
  if (practices.length < 2 * HABIT_RUNS) return null;
  const sum = (runs) => runs.reduce((n, r) => n + r.stops.length, 0);
  return { before: sum(practices.slice(-2 * HABIT_RUNS, -HABIT_RUNS)), count: sum(practices.slice(-HABIT_RUNS)) };
}
