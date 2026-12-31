// やさしい5手詰。問題を選び、指した手で詰むかを決める。盤は攻める駒と相手の玉だけで、残りの駒は全部、相手の持ち駒
import { Position } from "../vendor/tsshogi/position.mjs";
import { QUIZ_COUNT } from "./config.mjs";
import { legalMoves, mateIn1 } from "./rules.mjs";
import { TSUME } from "./tsume-boards.mjs";

export const TSUME_LEVELS = { 1: "いちばんやさしい", 2: "やさしい", 3: "少しむずかしい" };

export const boardOf = (q) => Position.newBySFEN(q.sfen);
export const after = (pos, usi) => { const next = pos.clone(); next.doMove(next.createMoveByUSI(usi)); return next; };

// usi で詰むか。ply はこれまでの手数（0、2、4）。詰まないときは理由と、助かる受け save
// 1手目は調べるのに時間がかかるので、問題に書いてある受けを使う
export function judge(pos, usi, { q, ply }) {
  const next = after(pos, usi);
  if (!next.checked) return { ok: false, why: "quiet" };
  const replies = legalMoves(next);
  if (replies.length === 0) return usi.startsWith("P*") ? { ok: false, why: "pawn" } : { ok: true };
  if (ply === 0 && usi === q.line.split(" ")[0]) return { ok: true };
  const save = ply === 0 ? q.wrong.split(",").map((w) => w.split(" ")).find(([m]) => m === usi)[1]
    : ply === 2 ? replies.find((r) => !mateIn1(after(next, r))) : replies[0];
  return save ? { ok: false, why: "saved", save } : { ok: true };
}

// まだ王手できる手があるか
export const canCheck = (pos) => legalMoves(pos).some((usi) => { const next = after(pos, usi); return next.checked && (!usi.startsWith("P*") || legalMoves(next).length > 0); });

// 段階ごとに山札を作り、5問ずつ引く。足りなくなったら作り直す
export function createDeck(random = Math.random) {
  const decks = {};
  return (level) => {
    if ((decks[level]?.length ?? 0) < QUIZ_COUNT) decks[level] = TSUME.filter((q) => q.level === level).map((q) => [random(), q]).sort((a, b) => a[0] - b[0]).map(([, q]) => q);
    return decks[level].splice(0, QUIZ_COUNT);
  };
}

// 終わりの見立て。missed は、まちがえた手の、それまでの手数（0、2、4）。helped は、ヒントを見たか
export function tsumeVerdict(missed, helped = false) {
  const n = (ply) => missed.filter((m) => m === ply).length;
  if (missed.length === 0 && helped) return ["まちがえた手はありませんでした。次は、ヒントを見ずに解いてみましょう。"];
  if (missed.length === 0) return ["全部、まちがえずに詰ませました。何度か続けてできたら、むずかしさを1つ上げましょう。"];
  return [
    n(0) > 0 && `1手目で、${n(0)}回まちがえました。最初の王手だけで決めず、王手できる手を全部さがしてから、1つずつ相手の受けを考えます。`,
    n(2) > 0 && `3手目で、${n(2)}回まちがえました。1手目を指す前に、相手が受けたあとの盤を思いうかべます。その盤で、玉の逃げられるマスを数え直します。`,
    n(4) > 0 && `最後の手で、${n(4)}回まちがえました。王手した駒を玉が取れないか、逃げるマスが残っていないかを見ます。`].filter(Boolean);
}
