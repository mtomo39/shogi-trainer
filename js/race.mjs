// 終盤の速さくらべ。どちらの玉が先に詰むかをくらべて、詰ます、受ける、攻めるのどれかを決める
import { RACE_GAMES } from "./config.mjs";
import { ATTACK, GUARD, MATE } from "./race-boards.mjs";
import { legalMoves, mateIn1, mateIn3, passed, positionFrom } from "./rules.mjs";

export const PLANS = { mate: "詰ます", guard: "受ける", attack: "攻める" };

const after = (pos, usi) => { const next = pos.clone(); next.doMove(next.createMoveByUSI(usi)); return next; };
const shuffle = (list, random) => list.map((x) => [random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

// 今することと、その証拠。win は自分が詰ます手順、danger は1回休んだときに詰まされる手順（どちらも3手以内。なければ null）
export function compare(pos) {
  const win = mateIn3(pos), danger = mateIn3(passed(pos));
  return { plan: win ? "mate" : danger ? "guard" : "attack", win, danger };
}

// usi から3手以内に必ず詰むか
export function winsBy(pos, usi) {
  const next = after(pos, usi);
  if (!next.checked) return false;
  const replies = legalMoves(next);
  return replies.length === 0 ? !usi.startsWith("P*") : replies.every((m) => mateIn1(after(next, m)));
}

// 指したあと、相手が受けなければ3手以内に詰む手順。詰めろになっていなければ null
export const threatens = (pos, usi) => { const next = after(pos, usi); return next.checked ? null : mateIn3(passed(next)); };

// 詰みをのがしたか、詰めろを受けずに詰まされた自分の盤
export function ownRaces(games) {
  return games.filter((g) => g.drops).slice(-RACE_GAMES).flatMap((g) => g.drops.filter((d) => d.kind === "missedMate" || d.kind === "mated").map((d) => ({ moves: g.moves.slice(0, d.ply), move: d.move })))
    .flatMap(({ moves, move }) => {
      const pos = positionFrom(moves);
      if (pos.checked) return [];
      const { plan, danger } = compare(pos);
      if (plan === "attack" || (plan === "mate" && winsBy(pos, move))) return [];
      return [{ moves, plan, line: danger, own: true }];
    });
}

// 1回分の5問。詰ます2つ、受ける2つ、攻める1つ。自分の盤があれば、同じ種類の1つと入れ替える
export function makeRaces(games, random = Math.random) {
  const [own] = shuffle(ownRaces(games), random);
  const pick = (plan, list, n) => shuffle(list, random).slice(0, n - (own?.plan === plan ? 1 : 0)).map((q) => ({ ...q, plan, moves: q.moves.split(" ") }));
  return shuffle([...(own ? [own] : []), ...pick("mate", MATE, 2), ...pick("guard", GUARD, 2), ...pick("attack", ATTACK, 1)], random);
}

// 終わりの見立て。wrong は、選びまちがえた盤の { plan, picked }
export function raceVerdict(wrong) {
  const n = (plan) => wrong.filter((w) => w.plan === plan).length;
  if (wrong.length === 0) return ["5つとも、先に詰むほうを見分けられました。対局の終盤でも、「詰ませる？」「詰まされる？」の順に見ましょう。"];
  return [
    n("mate") > 0 && `相手の玉が詰む盤で、${n("mate")}回、ほかのことを選びました。詰ませば、その場で勝ちです。まず、相手の玉に王手できる手を見ましょう。`,
    n("guard") > 0 && `自分の玉が危ない盤で、${n("guard")}回、受けずに進めようとしました。有利でも、先に詰まされると負けます。攻める前に、自分の玉を見ましょう。`,
    n("attack") > 0 && `まだ余裕のある盤で、${n("attack")}回、攻める以外を選びました。詰まされないとわかったら、攻めを進める番です。`].filter(Boolean);
}
