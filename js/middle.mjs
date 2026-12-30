// 中盤の練習。自分の対局の盤で、有利か不利か、今すること、指す手の順に考える。
// 理由を盤で見せられない盤は、問題に出さない
import { DROP_MIN, LOSS_MIN, LOSS_PLIES, MATE_MAX, MIDDLE_EDGE, MIDDLE_EVEN, MIDDLE_FROM, MIDDLE_GAMES, MIDDLE_REACH, MIDDLE_TO, OK_GAP } from "./config.mjs";
import { fits, reach } from "./follow.mjs";
import { squareName } from "./board.mjs";
import { balance, legalMoves, materialLoss, passed, positionFrom, takeable } from "./rules.mjs";
import { matesWithin, toCp } from "./score.mjs";
import { NAMES } from "./teach.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

export const SIDES = { good: "有利", even: "互角", bad: "不利" };
export const ACTIONS = { guard: "自分の玉\nを守る", defend: "駒を\n助ける", take: "得して\n取る", attack: "攻める駒\nを増やす" };

const after = (pos, usi) => { const next = pos.clone(); next.doMove(pos.createMoveByUSI(usi)); return next; };

// 自分が1回休んだら、相手が1手で詰ませる手。なければ null。歩を打つ詰みは反則なので数えない
export function mateNext(pos) {
  const foe = passed(pos);
  return legalMoves(foe).find((usi) => {
    if (usi.startsWith("P*")) return false;
    const next = after(foe, usi);
    return next.checked && legalMoves(next).length === 0;
  }) ?? null;
}

// 盤を見て数えられること。lead は駒の点数の差、mine と theirs は玉へ向かう駒のマス
export const facts = (pos) => ({ lead: balance(pos) / 2, mine: reach(pos), theirs: reach(pos, "white") });

// 評価と、盤で数えたことが同じ向きのときだけ答えを決める
export function sideOf(score, { lead, mine, theirs }) {
  if ("mate" in score) return null;
  const press = mine.length - theirs.length, { cp } = score;
  const shows = (sign) => sign * lead >= LOSS_MIN || (sign * lead > -LOSS_MIN && sign * press >= MIDDLE_REACH);
  if (cp >= MIDDLE_EDGE) return shows(1) ? "good" : null;
  if (cp <= -MIDDLE_EDGE) return shows(-1) ? "bad" : null;
  return Math.abs(cp) <= MIDDLE_EVEN && Math.abs(lead) < LOSS_MIN && Math.abs(press) < MIDDLE_REACH ? "even" : null;
}

const shuffle = (list, random) => list.map((x) => [random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

// 解析が終わっていて、中盤まで進んだ対局
export const usable = (games) => games.filter((g) => g.drops !== null && g.moves.length > MIDDLE_FROM);

// 問題にできる盤。自分が悪い手を指した盤を先にする
export function pickBoards(games, random = Math.random) {
  const boards = usable(games).slice(-MIDDLE_GAMES).flatMap((g) => g.evals.flatMap(({ score }, ply) => {
    if (ply % 2 === 1 || ply < MIDDLE_FROM || ply > MIDDLE_TO || ply >= g.moves.length || "mate" in score) return [];
    const moves = g.moves.slice(0, ply), pos = positionFrom(moves), seen = facts(pos), side = pos.checked ? null : sideOf(score, seen);
    return side ? [{ moves, side, seen, slipped: g.drops.some((d) => d.ply === ply) }] : [];
  }));
  const order = [...shuffle(boards.filter((b) => b.slipped), random), ...shuffle(boards.filter((b) => !b.slipped), random)];
  // 有利な盤ばかり続くと、見ないでも当たる。有利、互角、不利を、ある分だけ順番に出す
  const rows = shuffle(Object.keys(SIDES), random).map((side) => order.filter((b) => b.side === side));
  return Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, i) => rows.flatMap((r) => r.slice(i, i + 1))).flat();
}

// 今すること。ways は、してよいことと、そのための手とマス。急ぐ順で、先頭がいちばんのおすすめ。
// waits は、したくても、今は間に合わないこと。lines はこの盤の候補で、良い順。はっきり言えなければ null
export function planMiddle(moves, lines) {
  const pos = positionFrom(moves), [best] = lines;
  if (matesWithin(best.score, MATE_MAX)) return null; // 勝ちがあるなら、中盤の問題ではない
  const threat = mateNext(pos), risky = takeable(passed(pos)), gains = takeable(pos);
  const fine = lines.filter((l) => toCp(best.score) - toCp(l.score) < DROP_MIN && materialLoss(moves, l.pv, 1 + LOSS_PLIES) < LOSS_MIN)
    .map((l) => l.pv[0]).filter((m) => !threat || mateNext(after(pos, m)) === null);
  const needs = [
    threat && { action: "guard", move: fine[0], squares: [threat.slice(2, 4)] },
    risky.length > 0 && { action: "defend", move: fine.find((m) => takeable(after(pos, m)).length === 0), squares: risky },
    gains.length > 0 && { action: "take", move: fine.find((m) => gains.includes(m.slice(2, 4))), squares: gains },
  ].filter(Boolean);
  if (needs.length > 0) return needs[0].move ? { ways: needs.filter((n) => n.move), waits: needs.filter((n) => !n.move).map((n) => n.action) } : null;
  // 攻める手は、合っていても悪い手のことがある。いちばん良い手とほぼ同じ評価のものだけをすすめる
  const near = lines.filter((l) => toCp(best.score) - toCp(l.score) <= OK_GAP).map((l) => l.pv[0]);
  const move = fine.find((m) => near.includes(m) && ["near", "promote"].some((goal) => fits(pos, goal, m)));
  return move ? { ways: [{ action: "attack", move, squares: [move.slice(2, 4)] }], waits: [] } : null;
}

export const tellFacts = ({ lead, mine, theirs }) => `駒の点数は、${lead === 0 ? "同じです" : `${lead > 0 ? "あなた" : "相手"}が${Math.abs(lead)}点多いです`}。\n相手の玉へ向かう、あなたの駒は${mine.length}枚（緑）。\nあなたの玉へ向かう、相手の駒は${theirs.length}枚（赤）。`;
const POLICY = {
  good: "だから、あなたが有利です。\n駒を損しないように、落ちついて指します。",
  even: "だから、互角です。\n駒を損しないで、使う駒を増やします。",
  bad: "だから、あなたが不利です。\n守るだけにせず、相手の玉も攻めます。",
};
export const tellSide = (side) => POLICY[side];

const nameAt = (pos, s) => `${squareName(s)}の${NAMES[pos.board.at(Square.newByUSI(s)).type]}`;
// 選んだことへの答え。合っていれば理由を、ちがえば、なぜ今それではないかを言う
export function tellAction(moves, { ways, waits }, picked) {
  const pos = positionFrom(moves), way = ways.find((w) => w.action === picked);
  if (way) {
    const list = () => way.squares.slice(0, 2).map((s) => nameAt(pos, s)).join("と");
    if (picked === "guard") return "あなたが何もしないと、次に赤いマスへ来られて、玉が詰みます。\nこれを「詰めろ」といいます。先に、玉を守ります。";
    if (picked === "defend") return `あなたの${list()}が、取られそうです。\n駒を損すると、攻める力がへります。先に助けます。`;
    if (picked === "take") return `相手の${list()}を、得して取れます。\n取った駒は、あとで好きな所に打てます。`;
    return "すぐに取られる駒も、取れる駒もありません。\nこういうときは、相手の玉へ向かう駒を増やします。";
  }
  if (waits.includes(picked)) return "それも、したいことです。\nでも今は、もっと急ぐことがあります。";
  return {
    guard: "相手が続けて2回指しても、すぐには詰まされません。\n今は、もっと先にすることがあります。",
    defend: "今、すぐに取られて損をする駒は、ありません。",
    take: "今、得して取れる相手の駒は、ありません。\n取っても、取り返されて損をします。",
    attack: "攻める前に、先にすることがあります。\n取られそうな駒や、取れる駒はありませんか？",
  }[picked];
}
