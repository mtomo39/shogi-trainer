// 仮の値。実際に指しながら直す。
export const CANDIDATES = 10; // 相手が比べる候補手の数
export const OPPONENT_NODES = 200000;
export const ANALYSIS_MS = 1000;
export const DROP_MIN = 300; // これ以上下がったら評価落ち
export const CP_CAP = 2000; // 評価値の頭打ち
export const MATE_MAX = 3; // 扱う詰みの手数
export const LOSS_MIN = 3; // 駒損とみなす点数
export const LOSS_PLIES = 5; // 駒損を数える手数
export const OK_GAP = 100; // 最善手との差がこれ以内なら正解
export const PUNISH_PLIES = 3; // 咎め方を見せる手数
export const DAILY_MAX = 5;
export const INTERVALS = [0, 1, 3, 7, 14]; // 回ごとの日数
export const MAX_PLIES = 300;
export const DRILLS_PER_GAME = 3;
export const EXPORT_REMIND_DAYS = 7;
