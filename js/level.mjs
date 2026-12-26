import { LEVEL_START, MIN_PLIES, OPPONENT_MISS } from "./config.mjs";

export const LEVEL_MAX = OPPONENT_MISS.length;

// 勝てる相手の強さをレベルにする。手の良し悪しの数や平均では、強さの違いを見分けられなかった
export function judgeLevel(games) {
  let level = LEVEL_START, lost = 0, count = 0, cleared = false;
  for (const g of games) {
    if (!g.level || (g.by === "resign" && g.moves.length < MIN_PLIES)) continue;
    count++;
    if (g.result === "win") {
      cleared ||= level === LEVEL_MAX;
      level = Math.min(LEVEL_MAX, level + 1);
      lost = 0;
    } else if (g.result === "lose" && ++lost === 2) {
      level = Math.max(1, level - 1);
      lost = 0;
    }
  }
  return { level, games: count, lost, cleared };
}
