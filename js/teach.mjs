// 悪かった手を、盤を1手ずつ動かしながら読む文章にする。書くのは盤と読み筋から確かめられることだけ
import { squareName } from "./board.mjs";
import { LOSS_MIN, LOSS_PLIES } from "./config.mjs";
import { exchange, exchangeGain, legalMoves, passed, pieceValue, positionFrom, takeable } from "./rules.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

export const NAMES = { pawn: "歩", lance: "香", knight: "桂", silver: "銀", gold: "金", bishop: "角", rook: "飛車", king: "玉",
  promPawn: "と金", promLance: "成香", promKnight: "成桂", promSilver: "成銀", horse: "馬", dragon: "龍" };
// その駒の持ち主から見た動き方
export const HOW = { pawn: "前に1マスだけ進めます", lance: "前に、何マスでも進めます", knight: "2つ前の、となりの列へ飛べます", silver: "前とななめに、1マス進めます",
  gold: "ななめ後ろのほかへ、1マス進めます", bishop: "ななめに、何マスでも進めます", rook: "たてと横に、何マスでも進めます", king: "まわりに1マス進めます",
  promPawn: "金と同じ動きをします", promLance: "金と同じ動きをします", promKnight: "金と同じ動きをします", promSilver: "金と同じ動きをします",
  horse: "ななめに何マスでも、たてと横には1マス進めます", dragon: "たてと横に何マスでも、ななめには1マス進めます" };
const WHO = { black: "あなた", white: "相手" };
const GENERIC_PLIES = 3; // 理由を言えない手で見せる、相手の返しの手数

const pieceAt = (pos, usi) => pos.board.at(Square.newByUSI(usi));
const after = (pos, usi) => { const next = pos.clone(); next.doMove(pos.createMoveByUSI(usi)); return next; };

// pos は指す前の局面。past が false なら、これから指す手として言う
export function describe(pos, usi, past = true) {
  const move = pos.createMoveByUSI(usi);
  const end = past ? "ました。" : "ます。";
  const to = squareName(move.to.usi), name = NAMES[move.pieceType];
  const who = `${WHO[pos.color]}は、`;
  if (usi[1] === "*") return `${who}持ち駒の${name}を${to}に打ち${end}`;
  const from = `${squareName(usi)}の${name}`;
  if (move.capturedPieceType) {
    const owner = pos.color === "black" ? "相手" : "あなた";
    return `${who}${from}で、${owner}の${to}の${NAMES[move.capturedPieceType]}を取${move.promote ? "って、成り" : "り"}${end}`;
  }
  return `${who}${from}を${to}に動か${move.promote ? "して、成り" : "し"}${end}`;
}

// line を1手ずつ進めた画面を並べる
const walk = (moves, line) => line.map((usi, i) => {
  const before = [...moves, ...line.slice(0, i)], pos = positionFrom(before);
  const check = after(pos, usi).checked ? `\n王手です。次に${pos.color === "black" ? "相手" : "あなた"}の玉を取るぞ、という手です。` : "";
  return { moves: [...before, usi], text: describe(pos, usi) + check };
});

// line の間に先手が取られた駒と取った駒。高い順
export function captures(moves, line) {
  const taken = { white: [], black: [] };
  line.forEach((usi, i) => {
    const pos = positionFrom([...moves, ...line.slice(0, i)]);
    const { capturedPieceType: type, to } = pos.createMoveByUSI(usi);
    if (type) taken[pos.color].push({ type, square: to.usi, i });
  });
  const sort = (list) => list.sort((a, b) => pieceValue(b.type) - pieceValue(a.type));
  return { lost: sort(taken.white), got: sort(taken.black) };
}
// 今の手のせいで取られた駒か。読み筋の中であなたが後から動かした駒は、そうは言えない。
// ただし、取り返した駒と、王手を受けた駒は、今の手からの自然な流れとして数える
const blamed = (moves, line, { square, i }) => !line.slice(0, i).some((usi, k) => k > 0 && k % 2 === 0 && usi.slice(2, 4) === square
  && line[k - 1].slice(2, 4) !== square && !positionFrom([...moves, ...line.slice(0, k)]).checked);
const names = (list) => list.map((c) => NAMES[c.type]).join("・");
export const points = (list) => list.map((c) => `${NAMES[c.type]}${pieceValue(c.type)}点`).join("、") || "なし";

const SLOGANS = {
  land: "動かす先に、相手は来られる？", target: "ねらわれている駒は、ない？", guard: "この駒は、だれかを守っていない？", later: "この駒は、取られない？",
  mated: "相手に王手されたら、玉は逃げられる？", missedMate: "王手できる手は、ない？", take: "取れる駒は、ない？",
  enter: "相手の駒に、入ってこられない？", promote: "成れる駒は、ない？",
};
const slogan = (moves, id) => ({ moves, text: `次からの合言葉です。指す前に、心の中で言いましょう。\n「${SLOGANS[id]}」` });

// なぜ取られる形になったか。lost は取られた駒、taker はそれを取った相手の手
function causeOf(moves, move, lost, taker) {
  const pos = positionFrom(moves), own = pos.createMoveByUSI(move);
  const at = squareName(lost.square), who = squareName(taker);
  const name = NAMES[lost.type], from = taker.slice(0, 2);
  const direct = lost.i === 1 && taker[1] !== "*";
  const foe = direct ? `${who}の${NAMES[pieceAt(after(pos, move), from).type]}` : "";
  if (direct && own.to.usi === lost.square) {
    return { id: "land", marks: { [lost.square]: "pick", [from]: "missed" },
      text: `1手もどしました。動かす前に、青いマスを見てみましょう。\n${at}は、相手の${foe}が来られるマスでした。そこへ行ったので、取られました。` };
  }
  const there = pieceAt(pos, lost.square);
  if (there?.color === "black" && there.type === lost.type && !pos.checked && takeable(passed(pos)).includes(lost.square)) {
    return { id: "target", marks: { [lost.square]: "pick" },
      text: `1手もどしました。青い駒を見てください。\n${at}の${name}は、このときもう、ねらわれていました。でも、ほかの手を指したので、取られました。` };
  }
  const guards = pos.listAttackers(Square.newByUSI(lost.square)).map((s) => s.usi);
  const moved = move[1] === "*" ? null : `${squareName(move)}の${NAMES[own.pieceType]}`;
  if (direct && moved && guards.includes(move.slice(0, 2))) {
    return { id: "guard", marks: { [move.slice(0, 2)]: "pick", [from]: "missed" },
      text: `1手もどしました。青い駒を見てください。\n${moved}は、${at}の${name}を守っていました。動かしたので、守りがへって、取られました。` };
  }
  if (direct && moved && !guards.includes(from)) {
    return { id: "guard", marks: { [move.slice(0, 2)]: "pick", [from]: "missed" },
      text: `1手もどしました。青い駒を見てください。\n${moved}は、相手の${foe}を止める「かべ」でした。動かしたので道が開いて、${at}の${name}を取られました。` };
  }
  return { id: "later", text: `1手もどしました。\n${at}の${name}は、${lost.i === 1 ? "この手で、取られる形になりました。" : "すぐにではなく、何手か先で取られます。見つけるのがむずかしい失敗です。"}` };
}

function material(moves, drop) {
  const line = [drop.move, ...drop.line];
  let shown = null, loss = 0;
  for (let n = 1; n <= 1 + LOSS_PLIES && !shown; n++) {
    const e = exchange(moves, line, n);
    if (e.loss >= LOSS_MIN) { shown = e.played; loss = e.loss; }
  }
  if (!shown) return null;
  const { lost, got } = captures(moves, shown);
  if (drop.best.length > 0 && !lost.every((c) => blamed(moves, shown, c))) return null; // かわりの手を言わない練習では、手順をそのまま見せる
  const [key] = lost, at = squareName(key.square), name = NAMES[key.type], taker = shown[key.i];
  const title = got.length === 0 ? `${names(lost)}をただで取られた` : `${names(lost)}を取られた（代わりに取れたのは${names(got)}）`;

  const steps = walk([...moves, drop.move], shown.slice(1));
  const taken = steps[key.i - 1];
  taken.text = `${describe(positionFrom(taken.moves.slice(0, -1)), taker)}\n取られた${name}は、相手の持ち駒になります。あとで、相手に使われてしまいます。`;
  const before = taken.moves.slice(0, -1), type = pieceAt(positionFrom(before), taker.slice(0, 2)).type;
  steps.splice(key.i - 1, 0, { moves: before, marks: { [taker.slice(0, 2)]: "missed", [key.square]: "pick" },
    text: `赤い駒を見てください。相手の${squareName(taker)}の${NAMES[type]}です。\n${NAMES[type]}は、${HOW[type]}。\nだから、あなたの${at}の${name}まで来られます。` });

  const end = [...moves, ...shown];
  if (shown.length - 1 === key.i && !legalMoves(positionFrom(end)).some((m) => m.slice(2, 4) === key.square)) {
    steps.push({ moves: end, marks: { [key.square]: "missed" }, text: `取り返せるか、見てみましょう。\n${at}に行けるあなたの駒は、ひとつもありません。だから、取り返せません。` });
  }
  steps.push({ moves: end, text: `駒の強さの点で、くらべます。\n取られた駒：${points(lost)}\n取った駒：${points(got)}\nあわせて、${loss}点の損です。` });
  return { title, steps, cause: causeOf(moves, drop.move, key, taker) };
}

const mated = (moves) => legalMoves(positionFrom(moves)).length === 0;
const TITLES = { material: "駒を損する手", mated: "玉が詰まされる手", missedMate: "詰みを見逃した" };

// 詰んだ局面で、なぜ負けかを言う画面
function mateStep(moves) {
  const pos = positionFrom(moves), who = WHO[pos.color];
  const king = pos.board.listSquaresByColor(pos.color).find((s) => pos.board.at(s).type === "king").usi;
  return { moves, marks: { [king]: "missed" },
    text: `赤い玉を見てください。\n${who}の玉は、どこへ逃げても取られます。王手を止めることもできません。\nこれを「詰み」といいます。${who}の負けです。` };
}

// 得して取れる駒を取らなかった手。かわりの手がその駒を取る手のときだけ言う
function untaken(moves, drop) {
  const [usi] = drop.best;
  const pos = positionFrom(moves);
  const move = usi && pos.createMoveByUSI(usi);
  if (!move?.capturedPieceType || usi === drop.move || exchangeGain(pos, move.to.usi) < LOSS_MIN) return null;
  const name = NAMES[move.capturedPieceType], mine = NAMES[move.pieceType], square = move.to.usi;
  return { title: `${name}を取れたのに、取らなかった`, steps: [
    { moves, marks: { [usi.slice(0, 2)]: "pick", [square]: "missed" },
      text: `1手もどしました。赤い駒は、相手の${squareName(square)}の${name}です。\nあなたの${squareName(usi)}の${mine}は、${HOW[move.pieceType]}。だから、取りに行けました。` },
    { moves: [...moves, usi], text: `こうすれば、${name}を取れました。\n${name}は${pieceValue(move.capturedPieceType)}点です。取った駒は、あなたの持ち駒になって、あとで使えます。` },
    slogan(moves, "take")] };
}

// usi のあと、相手がどう指しても、次に駒を得できるか。言いきれるように、相手の手を全部調べる
export function surelyGains(pos, usi) {
  const worth = (at, m) => { const type = at.createMoveByUSI(m).capturedPieceType; return type ? pieceValue(type) : 0; };
  const next = after(pos, usi), got = worth(pos, usi), replies = legalMoves(next);
  return replies.length > 0 && replies.every((m) => {
    const then = after(next, m);
    return got - worth(next, m) + Math.max(0, ...takeable(then, 1).map((s) => exchangeGain(then, s))) >= LOSS_MIN;
  });
}

// 成った駒を、すぐに取られた手。点は小さくても、攻める力が大きくへる
function lostPromoted(moves, drop) {
  const [usi] = drop.line, pos = after(positionFrom(moves), drop.move), to = usi?.slice(2, 4), piece = usi && pieceAt(pos, to);
  if (piece?.color !== "black" || !pos.createMoveByUSI(usi).capturedPieceType || piece.type === piece.unpromoted().type || exchangeGain(pos, to) < 1) return null;
  const name = NAMES[piece.type], own = drop.move.slice(2, 4) === to;
  return { title: `${name}を取られた`, steps: [
    { moves: [...moves, drop.move, usi], text: `${describe(pos, usi)}\nせっかく成った駒を、取られました。${name}は、攻めるときに大事な駒です。` },
    { moves, marks: { [own && drop.move[1] !== "*" ? drop.move.slice(0, 2) : to]: "pick", ...(usi[1] !== "*" && { [usi.slice(0, 2)]: "missed" }) },
      text: `1手もどしました。\n赤い駒が、${squareName(to)}に来られます。${own ? "そこへ動かしたので、取られました。" : "先に、見ておきたい所でした。"}` },
    ...(drop.best.length > 0 ? [alternative(moves, drop)] : []), slogan(moves, own ? "land" : "target")] };
}

// 取られそうな駒を、そのままにした手。かわりの手がその駒を助けるときだけ言う
function left(moves, drop) {
  const [usi] = drop.best, pos = positionFrom(moves);
  if (!usi || pos.checked) return null;
  const risky = takeable(passed(pos)), still = (m) => takeable(after(pos, m)).filter((s) => risky.includes(s));
  const [square] = still(drop.move);
  if (!square || still(usi).length > 0) return null;
  const name = NAMES[pieceAt(pos, square).type];
  return { title: `取られそうな${name}を、そのままにした`, steps: [
    { moves, marks: { [square]: "missed" }, text: `1手もどしました。赤い駒を見てください。\nあなたの${squareName(square)}の${name}です。相手に、取られそうでした。\nでも、ほかの手を指したので、取られそうなままです。` },
    alternative(moves, drop, `\nこれで、${squareName(square)}の${name}は、すぐには損をしません。`), slogan(moves, "target")] };
}

// 手順の中で、条件に合う最初の手の番号。なければ -1
const firstMove = (moves, line, test) => line.slice(0, 1 + LOSS_PLIES).findIndex((usi, i) => {
  const pos = positionFrom([...moves, ...line.slice(0, i)]);
  return test(pos.createMoveByUSI(usi), after(pos, usi));
});
const total = (loss) => (loss > 0 ? `${loss}点の損` : loss < 0 ? `${-loss}点の得` : "損も得もなし");

// 駒をすぐ取られるのでも詰みでもない手を、かわりの手の手順と見くらべて説明する。
// 点が下がった理由のすべてとは限らないので「理由の1つ」と言う
function compare(moves, drop) {
  const { best } = drop, mine = [drop.move, ...drop.line];
  if (best.length === 0) return null;
  const back = (text) => ({ moves, text: `1手もどしました。よくない理由の1つを、見てみましょう。\n${text}` });
  const my = exchange(moves, mine, 1 + LOSS_PLIES), other = exchange(moves, best, 1 + LOSS_PLIES);

  // かわりの手から、相手の受けをはさんで駒を得する。相手がどう受けても得できるときだけ言う。
  // 読み筋の1つを見せるだけだと、相手がわざと駒をくれたように見える
  const gain = [1, 3].map((n) => exchange(moves, best, n)).find((e) => e.loss <= -LOSS_MIN);
  if (gain && my.loss - gain.loss >= LOSS_MIN && surelyGains(positionFrom(moves), best[0])) {
    const { played, loss } = gain, { lost, got } = captures(moves, played), steps = walk(moves, played);
    if (got[0].i > 0) {
      const { checked } = positionFrom([...moves, best[0]]);
      steps.splice(1, 0, { moves: [...moves, best[0]], text: `${checked ? "王手なので、相手は、先に玉を助けるしかありません。" : "相手は、1手しか指せません。"}\n相手の手を全部調べました。どう指しても、次にあなたが駒を得できます。\nたとえば、こうなります。` });
    }
    return { title: `${NAMES[got[0].type]}を取るチャンスをのがした`, steps: [back("かわりの手を指すと、駒を得できました。"), ...steps,
      { moves: [...moves, ...played], text: `取った駒：${points(got)}\n取られた駒：${points(lost)}\nあわせて、${total(loss)}でした。` }, slogan(moves, "take")] };
  }
  const enters = (color) => (move) => move.promote && move.color === color;
  const enemy = firstMove(moves, mine, enters("white"));
  if (enemy > 0 && enemy <= GENERIC_PLIES && firstMove(moves, best, enters("white")) < 0) {
    const line = mine.slice(0, enemy + 1), pos = positionFrom([...moves, ...line]), usi = line.at(-1);
    const was = positionFrom([...moves, ...line.slice(0, -1)]).createMoveByUSI(usi).pieceType, now = pieceAt(pos, usi.slice(2, 4)).type;
    const steps = walk([...moves, drop.move], line.slice(1));
    steps.push({ moves: [...moves, ...line], marks: { [usi.slice(2, 4)]: "missed" },
      text: `赤い駒を見てください。${NAMES[was]}が成って、${NAMES[now]}になりました。\n${NAMES[now]}は、${HOW[now]}。` }, { moves: [...moves, ...line], marks: { [usi.slice(2, 4)]: "missed" },
      text: "あなたの陣地で、相手の駒が前より強くなりました。近くの駒や玉が、ねらわれやすくなります。\nこれが、よくない理由の1つです。" });
    return { title: `相手の${NAMES[was]}に成りこまれる手`, steps: [...steps, alternative(moves, drop), slogan(moves, "enter")] };
  }
  if (my.loss >= 2 && my.loss - other.loss >= 2 && captures(moves, my.played).lost.every((c) => blamed(moves, my.played, c))) {
    const steps = walk([...moves, drop.move], my.played.slice(1)), { lost, got } = captures(moves, my.played);
    steps.push({ moves: [...moves, ...my.played], text: `取られた駒：${points(lost)}\n取った駒：${points(got)}\nあわせて、${total(my.loss)}です。` },
      { moves: [...moves, ...my.played], text: `かわりの手なら、${other.loss > 0 ? `${other.loss}点の損ですみました` : "損をしないですみました"}。\nこの差が、よくない理由の1つです。` });
    return { title: "かわりの手より、駒で損をする手", steps: [...steps, alternative(moves, drop), slogan(moves, "later")] };
  }
  const checks = (_, next) => next.checked && next.color === "black";
  const check = firstMove(moves, mine, checks);
  if (check > 0 && check <= GENERIC_PLIES && firstMove(moves, best, checks) < 0) {
    const steps = walk([...moves, drop.move], mine.slice(1, check + 1));
    steps.push({ moves: steps.at(-1).moves, text: "王手をされると、玉を助ける手しか指せません。\nそのあいだ、あなたのやりたいことができません。これが、よくない理由の1つです。" });
    return { title: "玉が王手される手", steps: [...steps, alternative(moves, drop), slogan(moves, "mated")] };
  }
  const [now] = best;
  if (now.endsWith("+") && firstMove(moves, mine, enters("black")) < 0) {
    const was = NAMES[pieceAt(positionFrom(moves), now.slice(0, 2)).type], to = now.slice(2, 4), type = pieceAt(positionFrom([...moves, now]), to).type;
    return { title: `${was}が成るチャンスをのがした`, steps: [back(`かわりの手を指すと、${was}が成れました。`), ...walk(moves, [now]),
      { moves: [...moves, now], marks: { [to]: "pick" }, text: `青い駒を見てください。${was}が成って、${NAMES[type]}になりました。\n${NAMES[type]}は、${HOW[type]}。前より強くなります。` }, slogan(moves, "promote")] };
  }
  return null;
}

function alternative(moves, drop, more = "") {
  const pos = positionFrom(moves), [usi] = drop.best;
  return { answer: true, moves: [...moves, usi], text: `かわりに、こう指せました。\n${describe(pos, usi, false)}${more}` };
}

// moves は悪かった手を指す直前まで。1画面に1つのことだけを話し、順に見せる
export function explain(moves, drop) {
  const { ply, move, kind } = drop;
  const first = { moves: [...moves, move], text: `これが、${ply + 1}手目の、あなたの手です。\n${describe(positionFrom(moves), move)}` };

  if (kind === "missedMate") {
    const best = walk(moves, drop.best);
    if (best.length > 0 && mated(best.at(-1).moves)) best.push(mateStep(best.at(-1).moves));
    return { title: TITLES[kind], steps: [first, { moves, text: "1手もどしました。\nじつは、ここで勝てました。王手をして、相手の玉を詰ませる手があったのです。" }, ...best, slogan(moves, kind)] };
  }
  const found = kind === "material" ? material(moves, drop) : null;
  const missed = found || kind === "mated" ? null : untaken(moves, drop) ?? lostPromoted(moves, drop) ?? left(moves, drop) ?? compare(moves, drop);
  if (missed) return { title: missed.title, steps: [first, ...missed.steps] };
  // 理由を盤で見せられない手。読み筋を理由なしで並べると、ありえない手順に見えるので見せない
  if (!found && kind !== "mated") {
    const why = { moves, text: `1手もどしました。\nよくない理由は、何手も先にあります。1手か2手先を見ても、わかりません。${drop.best.length > 0 ? "\n今は、かわりの手だけ見ておけば十分です。" : ""}` };
    return { title: TITLES[kind] ?? "もっと良い手があった", vague: true, steps: drop.best.length > 0 ? [first, why, alternative(moves, drop)] : [first, why] };
  }
  const steps = [first, ...(found?.steps ?? walk([...moves, move], drop.line))];
  const end = steps.at(-1).moves;
  if (kind === "mated" && mated(end)) steps.push(mateStep(end));
  if (found) steps.push({ moves, text: found.cause.text, marks: found.cause.marks });
  if (kind === "mated") steps.push({ moves, text: "1手もどしました。\nこのとき、あなたの玉はもう、あぶない場所にいました。玉を助ける手が、先に必要でした。" });
  if (drop.best.length > 0) {
    const [usi] = drop.best, pos = positionFrom(moves);
    const safe = kind === "material" && takeable(after(pos, usi)).length === 0 ? "\nこの手のあと、すぐにただで取られる駒はありません。" : "";
    steps.push(alternative(moves, drop, safe));
  }
  steps.push(slogan(moves, found?.cause.id ?? "mated"));
  return { title: found?.title ?? TITLES[kind], steps };
}

// 対局中に「今の手を解説」で見せる文章。found は reviewMove の答え
export function explainLast(moves, found) {
  if (found.bad) return explain(moves, found);
  const { ply, move, best: [usi] } = found, pos = positionFrom(moves);
  const first = { moves: [...moves, move], text: `これが、${ply + 1}手目の、あなたの手です。\n${describe(pos, move)}` };
  const calm = "調べましたが、大きく悪い所は、見つかりませんでした。";
  if (!usi || usi === move) return { title: "悪い手ではありません", steps: [first, { moves: first.moves, text: usi ? `${calm}\nエンジンがいちばん良いと見た手と、同じです。` : calm }] };
  return { title: "悪い手ではありません", steps: [first, { moves: first.moves, text: calm },
    { moves: [...moves, usi], text: `ほかに、こう指すこともできました。\n${describe(pos, usi, false)}` }] };
}

// ドリルを解く前の説明。レベルが上がるほど、教えることを減らす
export function hint(level, drill, drop) {
  if (level >= 5) return "";
  const goal = { material: "駒の取り合いも考えて、いちばん良い手", mated: "玉が詰まされない手", missedMate: "相手の玉を詰ませる手" }[drill.kind];
  if (level >= 3) return `${goal}をさがしてください。`;
  const past = drop?.line ? `前はここで、${describe(positionFrom(drill.moves), drop.move)}\nその結果は「${explain(drill.moves, drop).title}」でした。\n` : "";
  return `${past}今度は、${goal}をさがしてください。`;
}
