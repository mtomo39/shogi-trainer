import { MATE_MAX, OPPONENT_MISS } from "./config.mjs";
import { isFreeCapture, legalMoves } from "./rules.mjs";
import { matesWithin } from "./score.mjs";

// 接戦型の手選び。lines は良い順で、評価は指す側から見た値
export function chooseMove(pos, lines, level = OPPONENT_MISS.length, random = Math.random) {
  if (random() < OPPONENT_MISS[level - 1]) {
    const moves = legalMoves(pos);
    return moves[Math.floor(random() * moves.length)];
  }
  const mating = lines.find((l) => matesWithin(l.score, MATE_MAX));
  if (mating) return mating.pv[0];
  const playable = lines.filter((l) => "cp" in l.score);
  if (playable.length === 0) return lines[0].pv[0];
  const free = playable.find((l) => isFreeCapture(pos, l.pv[0]));
  if (free) return free.pv[0];
  return playable.reduce((a, b) => (Math.abs(b.score.cp) < Math.abs(a.score.cp) ? b : a)).pv[0];
}
