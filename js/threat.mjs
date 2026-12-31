// 詰めろに気づく練習。自分の番の盤で、相手が続けて指したら3手以内で詰むかを見分け、詰むなら受ける
import { THREAT_GAMES, THREAT_TURNS } from "./config.mjs";
import { wayOf } from "./escape.mjs";
import { DANGER, SAFE } from "./king-boards.mjs";
import { legalMoves, mateIn3, passed, positionFrom } from "./rules.mjs";
import { describe } from "./teach.mjs";

const after = (pos, usi) => { const next = pos.clone(); next.doMove(next.createMoveByUSI(usi)); return next; };
const shuffle = (list, random) => list.map((x) => [random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
const split = ({ moves, line, ...rest }) => ({ ...rest, moves: moves.split(" "), line: line?.split(" ") ?? null });

// 詰まされて負けた対局のうち、終わり近くで詰めろだった自分の盤。まだ受けがあったものだけ
export const ownThreats = (games) => games.filter((g) => g.result === "lose" && g.by === "mate" && g.drops).slice(-THREAT_GAMES).flatMap((g) => {
  for (let ply = g.moves.length - g.moves.length % 2; ply >= 0 && ply > g.moves.length - THREAT_TURNS * 2; ply -= 2) {
    const moves = g.moves.slice(0, ply), pos = positionFrom(moves), score = g.evals[ply]?.score;
    if (pos.checked || !score || "mate" in score) continue;
    const line = mateIn3(passed(pos));
    if (line) return [{ moves, line, own: true }];
  }
  return [];
});

// 1回分。詰めろ3つと、まだ大丈夫な盤2つ。自分の対局の盤があれば、1つ入れる
export function makeThreats(games, random = Math.random) {
  const own = shuffle(ownThreats(games), random).slice(0, 1), pick = (list, n) => shuffle(list, random).slice(0, n).map(split);
  return shuffle([...own, ...pick(DANGER, 3 - own.length), ...pick(SAFE, 2)], random);
}

// 相手が続けて指したときの盤と文を、1手ずつ
export function foresee(pos, line) {
  let at = passed(pos);
  return line.map((usi, i) => {
    const text = describe(at, usi, false);
    at = after(at, usi);
    return { pos: at, usi, text: i === line.length - 1 ? `${text}\nその駒は取れず、玉も逃げられません。詰みです。\nこうなる前の、放っておけない形が「詰めろ」です。` : i === 0 ? `相手が続けて指すと、こうなります。\n${text}` : `${text}\nほかの受けでも、次に詰まされます。` };
  });
}

// 詰めろでない盤で、いちばん逃げにくい王手を見せる。王手がなければ usi は null
export function nearest(pos) {
  const foe = passed(pos);
  const checks = legalMoves(foe).map((usi) => ({ usi, next: after(foe, usi) })).filter(({ next }) => next.checked)
    .map((c) => ({ ...c, replies: legalMoves(c.next) })).sort((a, b) => a.replies.length - b.replies.length);
  if (checks.length === 0) return { usi: null, pos, text: "相手が続けて指しても、王手になる手がありません。\nだから、すぐには詰みません。" };
  const [{ usi, next, replies }] = checks, ways = new Set(replies.map((m) => wayOf(next, m)));
  const can = [ways.has("take") && "取れます", ways.has("block") && "間に置けます", ways.has("flee") && "逃げられます"].filter(Boolean).join("。");
  return { usi, pos: next, text: `たとえば、${describe(foe, usi, false)}\nこれは、${can}。\nほかの王手も全部調べましたが、3手では詰みません。` };
}
