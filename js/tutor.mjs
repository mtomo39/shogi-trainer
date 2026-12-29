// 基礎練習の間違い方から、何をわかっていないかを判断する。
// 答えだけでは「駒が見えていない」のか「損得をまちがえた」のか分からないので、1つ聞き返してから決める
import { squareName } from "./board.mjs";
import { exchangeGain, pieceValue } from "./rules.mjs";
import { HOW, NAMES } from "./teach.mjs";
import { Position } from "../vendor/tsshogi/position.mjs";
import { Piece } from "../vendor/tsshogi/piece.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

const WHO = { black: "あなた", white: "相手" };
const FACING = ["pawn", "lance", "knight", "silver", "gold", "promPawn", "promLance", "promKnight", "promSilver"]; // 前と後ろで動きが違う駒
const at = (pos, s) => pos.board.at(Square.newByUSI(s));
const label = (pos, s) => `${WHO[at(pos, s).color]}の${squareName(s)}の${NAMES[at(pos, s).type]}`;

// わかっていないことの名前。type は駒の種類
export const CAUSES = {
  far: (t) => `${NAMES[t]}が、遠くまで届くこと`,
  move: (t) => `${NAMES[t]}の動き方`,
  block: (t) => `${NAMES[t]}は、あいだの駒を飛びこえられないこと`,
  facing: () => "相手の駒は、下に向かって進むこと",
  own: () => "味方の駒があるマスには、行けないこと",
  side: () => "自分の駒と、相手の駒の見分け方",
  recap: () => "取られても、取り返せば損をしないこと",
  value: () => "守っていても、高い駒を取られると損なこと",
  count: () => "取り合いが続くと、損になること",
  kingRule: () => "玉は、取られるマスには行けないこと",
  scan: () => "1つずつ、順に確かめること",
  guess: () => "取りに来る駒を見つけてから、答えること",
};
export const causeName = ({ id, type }) => CAUSES[id](type);
export const hasReach = ({ id }) => ["far", "move", "block", "facing"].includes(id);

export const pseudo = (pos, s, color = pos.color) => pos.listAttackers(Square.newByUSI(s)).filter((q) => pos.board.at(q).color === color).map((q) => q.usi);
// 手番の側の駒で、実際に s の駒を取れるもの
const comers = (pos, s) => pseudo(pos, s).filter((q) => {
  const move = pos.createMove(Square.newByUSI(q), Square.newByUSI(s));
  return move && (pos.isValidMove(move) || pos.isValidMove(move.withPromote()));
});

// ほかの駒がない盤なら、from の駒が to へ行けるか
function reachesAlone(piece, from, to) {
  const pos = Position.newBySFEN("9/9/9/9/9/9/9/9/9 b - 1");
  pos.board.set(Square.newByUSI(from), piece);
  return pos.listAttackers(Square.newByUSI(to)).length > 0;
}
// 2マスのあいだのマス。まっすぐでなければ空
function between(from, to) {
  const a = Square.newByUSI(from), b = Square.newByUSI(to);
  const dx = b.x - a.x, dy = b.y - a.y, n = Math.max(Math.abs(dx), Math.abs(dy));
  if (dx !== 0 && dy !== 0 && Math.abs(dx) !== Math.abs(dy)) return [];
  return Array.from({ length: Math.max(0, n - 1) }, (_, i) => Square.newByXY(a.x + (dx / n) * (i + 1), a.y + (dy / n) * (i + 1)).usi);
}
const how = (piece) => `${NAMES[piece.type]}は、${HOW[piece.type]}。`
  + (piece.color === "white" && FACING.includes(piece.type) ? "相手の駒の「前」は、下です。" : "");

// from の駒は to へ行けないのに、行けると答えた
function cannot(pos, from, to) {
  const piece = at(pos, from), who = label(pos, from), marks = { [from]: "missed", [to]: "pick" };
  const out = (id, text) => ({ id, type: piece.type, pos, marks, text });
  if (reachesAlone(piece, from, to)) {
    const wall = between(from, to).find((s) => at(pos, s));
    if (wall) return { ...out("block", `${who}と${squareName(to)}のあいだに、${squareName(wall)}の${NAMES[at(pos, wall).type]}があります。\n${NAMES[piece.type]}は、駒を飛びこえられません。だから、行けません。`), marks: { ...marks, [wall]: "wrong" } };
    return out("own", `${squareName(to)}には、味方の駒があります。\n味方の駒があるマスには、行けません。`);
  }
  if (FACING.includes(piece.type) && reachesAlone(new Piece(piece.color === "black" ? "white" : "black", piece.type), from, to)) {
    return out("facing", `${who}は、${squareName(to)}には行けません。進む向きが逆です。\n相手の駒は下に、あなたの駒は上に向かって進みます。`);
  }
  return out("move", `${who}は、${squareName(to)}には行けません。\n${how(piece)}`);
}
// from の駒が to へ行けるのに、見落とした
function overlooked(pos, from, to) {
  const piece = at(pos, from), path = between(from, to);
  return { id: path.length > 0 ? "far" : "move", type: piece.type, pos,
    marks: { ...Object.fromEntries(path.map((s) => [s, "hit"])), [from]: "missed", [to]: "pick" },
    text: `${label(pos, from)}は、${squareName(to)}へ行けます。\n${how(piece)}${path.length > 0 ? "\n緑のマスを通って、遠くから届きます。" : ""}` };
}

// 答えの間違いを1つ選ぶ。正解なら null、すぐ言えるなら { cause }、聞き返すなら { probe }
export function check(quiz, picked) {
  const wrong = picked.filter((s) => !quiz.answers.includes(s) && !quiz.also?.includes(s));
  const missed = quiz.answers.filter((s) => !picked.includes(s));
  if (quiz.reach) {
    if (wrong.length > 0) return { cause: cannot(quiz.pos, quiz.from, wrong[0]) };
    return missed.length > 0 ? { cause: overlooked(quiz.pos, quiz.from, missed.sort((a, b) => between(quiz.from, a).length - between(quiz.from, b).length)[0]) } : null;
  }
  for (const s of wrong) {
    if (quiz.from) {
      if (!pseudo(quiz.pos, s, quiz.pos.color).includes(quiz.from) || at(quiz.pos, s)?.color === quiz.pos.color) return { cause: cannot(quiz.pos, quiz.from, s) };
    } else if (at(quiz.pos, s)?.color !== quiz.owner) {
      const piece = at(quiz.pos, s);
      return { cause: { id: "side", pos: quiz.pos, marks: { [s]: "pick" },
        text: `${squareName(s)}は、${piece ? `${WHO[piece.color]}の駒` : "駒のないマス"}です。さがすのは、${WHO[quiz.owner]}の駒です。\n字がさかさまの駒が相手、まっすぐの駒があなたです。` } };
    }
  }
  const s = missed[0] ?? wrong[0];
  if (!s) return null;
  const pos = quiz.view(s), taker = WHO[pos.color], name = NAMES[at(pos, s).type];
  return { probe: { quiz, s, pos, missed: missed.length > 0, answers: quiz.king ? pseudo(pos, s) : comers(pos, s), allowed: pseudo(pos, s),
    ask: `${taker}のどの駒が、この${name}を取れる？`,
    talk: `なぜまちがえたのかを知るために、1つ聞きます。\n${quiz.from ? `${WHO[at(pos, s).color]}の${name}を、青いマスへ動かしたと考えます。` : `青いマスは、${label(pos, s)}です。`}\nこの${name}は取られる側です。取る側の駒をさがします。\n全部さわりましょう。なければ「いない」を押します。` } };
}

// 聞き返した答えから、わかっていないことを決める
export function conclude({ quiz, s, pos, missed, answers, allowed }, tapped) {
  const unseen = answers.filter((q) => !tapped.includes(q));
  const extra = tapped.filter((q) => !allowed.includes(q));
  const enemyShouldCome = missed !== Boolean(quiz.king);
  const misread = () => {
    const [q] = extra, piece = at(pos, q);
    if (piece?.color === pos.color) return cannot(pos, q, s);
    return { id: "side", pos, marks: { [q]: "pick" }, text: `${squareName(q)}は、${piece ? `${WHO[piece.color]}の駒` : "駒のないマス"}です。さがすのは、${WHO[pos.color]}の駒です。\n字がさかさまの駒が相手、まっすぐの駒があなたです。` };
  };
  if (extra.length > 0 && !(enemyShouldCome && unseen.length > 0)) return misread();
  if (unseen.length > 0) return overlooked(pos, unseen[0], s);

  // 来る駒は正しく言えた。損得か、確かめ方の問題
  const marks = { [s]: "pick", ...Object.fromEntries(answers.map((q) => [q, "missed"])) };
  const out = (id, text) => ({ id, pos, marks, text });
  const taker = WHO[pos.color], owner = pos.color === "black" ? "相手" : "あなた";
  const known = "駒の動きは、わかっています。\n";
  if (quiz.king) {
    return missed ? out("scan", `${known}${squareName(s)}には、だれも来られません。だから玉は動けます。\n玉のまわりの8マスを、上から順に見ましょう。`)
      : out("kingRule", `${squareName(s)}に来られる駒は、わかっていました。\nでも玉は、相手に取られるマスには行けません。`);
  }
  if (!missed && answers.length === 0) return out("guess", `${known}${squareName(s)}の駒を取れる駒は、いません。\n取りに来る駒を見つけたときだけ、さわりましょう。`);

  const piece = at(pos, s), name = NAMES[piece.type], taken = quiz.taken?.(s) ?? null;
  const cheap = [...answers].sort((a, b) => pieceValue(at(pos, a).type) - pieceValue(at(pos, b).type))[0];
  const plain = pos.createMove(Square.newByUSI(cheap), Square.newByUSI(s)), next = pos.clone();
  next.doMove(pos.isValidMove(plain) ? plain : plain.withPromote());
  const [back] = comers(next, s);
  if (!missed) {
    return out("recap", (back ? `${name}を取られても、${label(next, back)}で取り返せます。` : `${name}は取られます。`)
      + (taken ? `\nその前に、${NAMES[taken]}も取っています。` : "") + `\nだから、${owner}は損をしません。`);
  }
  const loss = exchangeGain(pos, s) - (taken ? pieceValue(taken) : 0);
  if (!back && !taken) return out("scan", `${known}${owner}の駒を、右はしの列から1つずつ見ましょう。\n「どの駒が、この駒を取れる？」と、毎回考えます。`);
  if (back && pieceValue(at(pos, cheap).type) >= pieceValue(piece.type)) {
    return out("count", `${name}を取られても、1回は取り返せます。\nでも、そのあとも取り合いが続きます。\n終わると、${owner}は${loss}点の損です。`);
  }
  return out("value", `取るのは${NAMES[at(pos, cheap).type]}${pieceValue(at(pos, cheap).type)}点、取られるのは${name}${pieceValue(piece.type)}点です。`
    + (taken ? `\n先に${NAMES[taken]}${pieceValue(taken)}点を取っていても、` : back ? "\n取り返しても、" : "\n") + `${owner}は${loss}点の損です。`);
}

// 練習で出た原因を、多い順に数える
export function tally(causes) {
  const count = new Map();
  for (const { id, type } of causes) {
    const key = `${id} ${hasReach({ id }) && id !== "facing" ? type : ""}`;
    const row = count.get(key) ?? { id, type, n: 0 };
    count.set(key, { ...row, type, n: row.n + 1 });
  }
  return [...count.values()].sort((a, b) => b.n - a.n);
}
