// 悪かった手を、盤を1手ずつ動かしながら読む文章にする。書くのは盤と読み筋から確かめられることだけ
import { squareName } from "./board.mjs";
import { LOSS_MIN, LOSS_PLIES } from "./config.mjs";
import { exchange, legalMoves, pieceValue, positionFrom, threatenedPieces } from "./rules.mjs";

export const NAMES = { pawn: "歩", lance: "香", knight: "桂", silver: "銀", gold: "金", bishop: "角", rook: "飛車", king: "玉",
  promPawn: "と金", promLance: "成香", promKnight: "成桂", promSilver: "成銀", horse: "馬", dragon: "龍" };
const WHO = { black: "あなた", white: "相手" };
const GENERIC_PLIES = 3; // 理由を言えない手で見せる、相手の返しの手数

// pos は指す前の局面
export function describe(pos, usi) {
  const move = pos.createMoveByUSI(usi);
  const who = WHO[pos.color], to = squareName(move.to.usi), name = NAMES[move.pieceType];
  const after = pos.clone();
  after.doMove(move);
  const check = after.checked ? "王手。" : "";
  if (usi[1] === "*") return `${who}：持ち駒の${name}を${to}に打つ。${check}`;
  const from = `${squareName(usi)}の${name}`;
  if (move.capturedPieceType) {
    const owner = pos.color === "black" ? "相手" : "あなた";
    return `${who}：${from}で、${owner}の${to}の${NAMES[move.capturedPieceType]}を取${move.promote ? "って成る" : "る"}。${check}`;
  }
  return `${who}：${from}を${to}に動か${move.promote ? "して成る" : "す"}。${check}`;
}

// line を1手ずつ進めた画面を並べる
const walk = (moves, line) => line.map((usi, i) => {
  const before = [...moves, ...line.slice(0, i)];
  return { moves: [...before, usi], text: describe(positionFrom(before), usi) };
});

// line の間に先手が取られた駒と取った駒。高い順
function captures(moves, line) {
  const taken = { white: [], black: [] };
  line.forEach((usi, i) => {
    const pos = positionFrom([...moves, ...line.slice(0, i)]);
    const { capturedPieceType: type, to } = pos.createMoveByUSI(usi);
    if (type) taken[pos.color].push({ type, square: to.usi, i });
  });
  const sort = (list) => list.sort((a, b) => pieceValue(b.type) - pieceValue(a.type));
  return { lost: sort(taken.white), got: sort(taken.black) };
}
const names = (list) => list.map((c) => NAMES[c.type]).join("・");

function material(moves, drop) {
  const line = [drop.move, ...drop.line];
  let shown = null;
  for (let n = 1; n <= 1 + LOSS_PLIES && !shown; n++) {
    const { played, loss } = exchange(moves, line, n);
    if (loss >= LOSS_MIN) shown = played;
  }
  if (!shown) return null;
  const { lost, got } = captures(moves, shown);
  const title = got.length === 0 ? `${names(lost)}をただで取られた` : `${names(lost)}を取られた（代わりに取れたのは${names(got)}）`;
  const [{ square, i }] = lost;
  const own = positionFrom(moves).createMoveByUSI(drop.move);
  let cause = `この手のあと、${squareName(square)}の駒を取られる流れになりました。`;
  if (i === 1 && own.to.usi === square) cause = "動かした先が、相手の駒が来られるマスでした。";
  else if (threatenedPieces(positionFrom(moves), "black").includes(square)) cause = `${squareName(square)}の駒は、この手の前から取られそうだったのに、そのままにしました。`;
  return { title, line: shown.slice(1), cause };
}

const mated = (moves) => legalMoves(positionFrom(moves)).length === 0;
const TITLES = { material: "駒を損する手", mated: "玉が詰まされる手", missedMate: "詰みを見逃した" };
const TIPS = {
  material: "次からは、指す前に「この駒は取られないか」を見ましょう。",
  mated: "次からは、指す前に、相手の次の王手と自分の玉の逃げ道を見ましょう。",
  missedMate: "次からは、相手の玉の近くに駒があるとき、王手できる手を全部さがしましょう。",
};

// moves は悪かった手を指す直前まで。steps を順に見せる
export function explain(moves, drop) {
  const { ply, move, kind } = drop;
  const found = kind === "material" ? material(moves, drop) : null;
  const title = found?.title ?? TITLES[kind] ?? "もっと良い手があった";
  const first = { moves: [...moves, move], text: `${ply + 1}手目に、あなたが指した手です。\n${describe(positionFrom(moves), move)}` };
  const best = walk(moves, drop.best);

  if (kind === "missedMate") {
    if (best.length > 0 && mated(best.at(-1).moves)) best.at(-1).text += "\nこれで相手の玉は詰みです。";
    return { title, steps: [first, { moves, text: "1手もどします。じつは、ここから王手を続けて相手の玉を詰ませました。" }, ...best, { moves, text: TIPS[kind] }] };
  }

  const line = found?.line ?? (kind === "mated" ? drop.line : drop.line.slice(0, GENERIC_PLIES));
  const replies = walk([...moves, move], line);
  const last = replies.at(-1);
  if (found) last.text += `\n${title}。`;
  else if (kind === "mated" && last && mated(last.moves)) last.text += "\nこれであなたの玉は詰みです。";
  const why = found?.cause ?? (kind ? "" : "この手が悪い理由は、一言では言えません。かわりの手とくらべてみてください。");
  const steps = [first, ...replies, { moves, text: `1手もどします。${why}\n${TIPS[kind] ?? ""}`.trim() }];
  if (best.length > 0) steps.push({ moves: best[0].moves, text: `かわりの手の例です。\n${best[0].text}` });
  return { title, steps };
}

// ドリルを解く前の説明。レベルが上がるほど、教えることを減らす
export function hint(level, drill, drop) {
  if (level >= 5) return "";
  const goal = { material: "駒を損しない手", mated: "玉が詰まされない手", missedMate: "相手の玉を詰ませる手" }[drill.kind];
  if (level >= 3) return `${goal}をさがしてください。`;
  const past = drop?.line ? `前はここで「${describe(positionFrom(drill.moves), drop.move).slice(4).split("。")[0]}」と指して、「${explain(drill.moves, drop).title}」になりました。\n` : "";
  return `${past}今度は、${goal}をさがしてください。`;
}
