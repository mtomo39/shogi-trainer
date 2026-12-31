import { DROP_MIN, LOSS_MIN, MATE_MAX, OPPONENT_MISS } from "./config.mjs";
import { exchangeGain, isFreeCapture, legalMoves, passed, pieceValue, takeable } from "./rules.mjs";
import { matesWithin, toCp } from "./score.mjs";

// その手のあと、ただや損な交換で取られる点。歩より高い駒は、前からねらわれていても、放っておけば損に数える。
// 前からねらわれていた歩を見落とすのだけは、弱い相手の間違いとして残す。before は、そのねらわれていた駒のマス
function giveaway(pos, usi, before) {
  const move = pos.createMoveByUSI(usi), next = pos.clone();
  next.doMove(move);
  const lost = takeable(next, 1).map((s) => [s, exchangeGain(next, s)]).filter(([s, n]) => n >= LOSS_MIN || !before.includes(s));
  return lost.reduce((sum, [, n]) => sum + n, 0) - (move.capturedPieceType ? pieceValue(move.capturedPieceType) : 0);
}

// でたらめに1手選ぶ。駒をただで渡す手は避け、それしかなければ損のいちばん小さい手にする
function anyMove(pos, before, random) {
  const moves = legalMoves(pos);
  let least = null;
  while (moves.length > 0) {
    const [usi] = moves.splice(Math.floor(random() * moves.length), 1), loss = giveaway(pos, usi, before);
    if (loss <= 0) return usi;
    if (!least || loss < least.loss) least = { usi, loss };
  }
  return least.usi;
}

// 接戦型の手選び。lines は良い順で、評価は指す側から見た値
export function chooseMove(pos, lines, level = OPPONENT_MISS.length, random = Math.random) {
  const before = takeable(passed(pos), 1);
  if (random() < OPPONENT_MISS[level - 1]) return anyMove(pos, before, random);
  const mating = lines.find((l) => matesWithin(l.score, MATE_MAX));
  if (mating) return mating.pv[0];
  const playable = lines.filter((l) => "cp" in l.score);
  if (playable.length === 0) return lines[0].pv[0];
  const [best] = playable, safe = playable.filter((l) => giveaway(pos, l.pv[0], before) <= 0);
  // 駒を捨ててよいのは、それがはっきり良いいちばんの手のときだけ
  const fair = safe.length === 0 ? [best] : safe[0] === best || toCp(best.score) - toCp(safe[0].score) < DROP_MIN ? safe : [best, ...safe];
  const free = fair.find((l) => isFreeCapture(pos, l.pv[0]));
  if (free) return free.pv[0];
  return fair.reduce((a, b) => (Math.abs(b.score.cp) < Math.abs(a.score.cp) ? b : a)).pv[0];
}
