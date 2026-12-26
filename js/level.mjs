import { LEVEL_GAMES, LEVEL_START, MIN_PLIES, OPPONENT_MISS } from "./config.mjs";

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

const WEAK = {
  material: { what: "駒を損する手", habit: "指す前に、動かす先に相手の駒が来られないか見る。相手が指したら、取られそうな自分の駒がないか見る。" },
  mated: { what: "玉が詰まされる手", habit: "指す前に、相手が次に王手できる手をさがし、玉の逃げ道があるか見る。" },
  missedMate: { what: "詰みの見逃し", habit: "相手の玉の近くに自分の駒があるときは、王手できる手を全部さがす。" },
};

// 直近の対局でいちばん多かった失敗。なければ null
export function weakness(games) {
  const recent = games.filter((g) => g.drops).slice(-LEVEL_GAMES);
  const count = (kind) => recent.flatMap((g) => g.drops).filter((d) => d.kind === kind).length;
  const kind = Object.keys(WEAK).reduce((a, b) => (count(b) > count(a) ? b : a));
  return count(kind) === 0 ? null : { kind, count: count(kind), games: recent.length, ...WEAK[kind] };
}
