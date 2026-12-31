// 王手の受けを選ぶ練習。何通りかある受けのうち、詰まされる手と、駒を大きく損する手を見分ける
import { DROP_MIN, LOSS_MIN, LOSS_PLIES, REPLY_GAMES, REPLY_MATE, REPLY_MIN } from "./config.mjs";
import { exchange, legalMoves, playable, positionFrom } from "./rules.mjs";
import { toCp } from "./score.mjs";
import { explain } from "./teach.mjs";

// lines は、王手されている盤で全部の合法手を一度に調べた結果（良い順）。手ごとに、助かるか、だめな理由は何かを決める。
// 大きく悪いのに理由を盤で見せられない手は weak。どの手でも助からない盤は null
export function gradeReplies(moves, lines) {
  const [top] = lines, ok = [], bad = {}, weak = {};
  if (!top || ("mate" in top.score && !top.score.win)) return null;
  for (const { score, pv: [usi, ...line] } of lines) {
    if ("mate" in score && !score.win) {
      if (score.mate <= REPLY_MATE && line.length >= score.mate - 1) bad[usi] = { kind: "mated", line: line.slice(0, score.mate - 1) };
      else weak[usi] = { kind: null, line };
    } else if (toCp(top.score) - toCp(score) < DROP_MIN) ok.push(usi);
    else if (exchange(moves, [usi, ...line], 1 + LOSS_PLIES).loss >= LOSS_MIN) bad[usi] = { kind: "material", line };
    else weak[usi] = { kind: null, line };
  }
  return { ok, bad, weak };
}

// 盤のむずかしさ。1 は次の1手で詰まされる受けがある。2 は3手かけて詰まされる受けだけ。3 は駒の損だけ
export function levelOf({ bad }) {
  const list = Object.values(bad), mates = list.filter((b) => b.kind === "mated").map((b) => b.line.length);
  if (mates.length === 0) return list.length > 0 ? 3 : 0;
  return mates.includes(1) ? 1 : 2;
}

// js/king-boards.mjs の形から戻す
export const unpack = ({ level, moves, ok, bad }) => ({ level, moves: moves.split(" "), ok: ok.split(" "), weak: {},
  bad: Object.fromEntries(Object.entries(bad).map(([m, text]) => { const [kind, ...line] = text.split(" "); return [m, { kind, line }]; })) });

// 自分の対局で、王手の受け方を選びまちがえた盤
export const ownReplies = (games) => games.filter((g) => g.drops).slice(-REPLY_GAMES)
  .flatMap((g) => g.drops.map(({ ply, move, kind }) => ({ moves: g.moves.slice(0, ply), move, kind })))
  .filter(({ moves, kind }) => { const pos = positionFrom(moves); return kind !== "missedMate" && pos.checked && legalMoves(pos).length >= REPLY_MIN; });

// だめな受けのあとを、盤で1手ずつ見せる画面。かわりの手は、考え直すまで言わない
export function whyBad(moves, move, { kind, line: pv }) {
  const line = playable([...moves, move], pv); // エンジンの読み筋の末尾には、指せない印が付くことがある
  const { steps } = explain(moves, { ply: moves.length, move, kind, best: [], line });
  const mated = legalMoves(positionFrom([...moves, move, ...line])).length === 0; // 読み筋が詰みまで届かないこともある
  return kind === "mated" ? steps.slice(1, line.length + (mated ? 2 : 1)) : steps.slice(1);
}

// 1回分の間違いから、次に何を見ればよいかを言う。misses は { kind, drop, seen }
export function verdict(misses) {
  if (misses.length === 0) return ["5つとも、1回で助かる受けを選べました。対局でも、王手されたら、指す前に相手の次の手を1つさがしましょう。"];
  const mates = misses.filter((m) => m.kind === "mated"), drops = mates.filter((m) => m.drop).length, said = [];
  if (drops * 2 > misses.length) said.push(`詰まされる受けを${mates.length}回選びました。そのうち${drops}回は、相手が持ち駒を打つ手でした。王手されたら、まず相手の持ち駒を見ましょう。`);
  else if (mates.length * 2 >= misses.length) said.push(`詰まされる受けを${mates.length}回選びました。受けたあとに、相手の駒が玉のそばへ来られないかを、指す前に見ましょう。`);
  else said.push(`詰まされない代わりに、駒を大きく損する受けを${misses.length - mates.length}回選びました。受けたあとに取られる駒がないかを、指す前に見ましょう。`);
  const seen = mates.filter((m) => m.seen).length;
  if (mates.length > 0) said.push(seen * 2 >= mates.length ? `相手の次の手は、${mates.length}回のうち${seen}回、自分で見つけられました。さがせば見えています。指す前に、1回さがすことが大事です。`
    : `相手の次の手は、${mates.length}回のうち${seen}回しか見つかりませんでした。相手の駒を1つずつ、玉のとなりまで行けるか、たどってみましょう。`);
  return said;
}
