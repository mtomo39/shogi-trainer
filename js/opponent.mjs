import { MATE_MAX, OPPONENT_MISS } from "./config.mjs";
import { exchangeGain, isFreeCapture, legalMoves, passed, pieceValue, takeable } from "./rules.mjs";
import { matesWithin } from "./score.mjs";

// 手番の側が、ただや損な交換で取れる駒の点の合計
const loose = (pos) => takeable(pos, 1).reduce((sum, s) => sum + exchangeGain(pos, s), 0);

// その手で新しく失う点。もうねらわれていた駒を見落とすのは、弱い相手の間違いとして残すので数えない
function giveaway(pos, usi, before) {
  const move = pos.createMoveByUSI(usi), next = pos.clone();
  next.doMove(move);
  return loose(next) - before - (move.capturedPieceType ? pieceValue(move.capturedPieceType) : 0);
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
  const before = loose(passed(pos));
  if (random() < OPPONENT_MISS[level - 1]) {
    return anyMove(pos, before, random);
  }
  const mating = lines.find((l) => matesWithin(l.score, MATE_MAX));
  if (mating) return mating.pv[0];
  const playable = lines.filter((l) => "cp" in l.score);
  if (playable.length === 0) return lines[0].pv[0];
  const free = playable.find((l) => isFreeCapture(pos, l.pv[0]));
  if (free) return free.pv[0];
  const kept = playable.filter((l, i) => i === 0 || giveaway(pos, l.pv[0], before) <= 0); // いちばん良い手なら、駒を捨ててもよい
  return kept.reduce((a, b) => (Math.abs(b.score.cp) < Math.abs(a.score.cp) ? b : a)).pv[0];
}
