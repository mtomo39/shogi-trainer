// 評価は手番側から見た値。{cp} または {mate: 手数, win: 手番側が勝ちか}
import { CP_CAP } from "./config.mjs";

export const flip = (score) => ("mate" in score ? { mate: score.mate, win: !score.win } : { cp: score.cp === 0 ? 0 : -score.cp });

export const toCp = (score) =>
  "mate" in score ? (score.win ? CP_CAP : -CP_CAP) : Math.max(-CP_CAP, Math.min(CP_CAP, score.cp));

export const matesWithin = (score, n) => "mate" in score && score.win && score.mate <= n;
