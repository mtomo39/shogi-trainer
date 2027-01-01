// 戦法の練習に共通のしくみ。戦法ごとの中身（目標、相手、説明）は bogin.mjs などが持ち、最初の引数 tactic で受け取る
import { spotBlunder } from "./analyze.mjs";
import { judgeMove } from "./blunder.mjs";
import { squareName } from "./board.mjs";
import { targetQuiz } from "./coach.mjs";
import { ANALYSIS_MS, BOGIN_CANDIDATES, BOGIN_GAIN, BOGIN_NODES, DROP_MIN, LOSS_MIN } from "./config.mjs";
import { balance, exchangeGain, gameEnd, legalMoves, passed, positionFrom, takeable } from "./rules.mjs";
import { flip, toCp } from "./score.mjs";
import { describe, explain, NAMES } from "./teach.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

export const at = (pos, s) => pos.board.at(Square.newByUSI(s));
export const is = (pos, s, color, type) => at(pos, s)?.color === color && at(pos, s).type === type;
export const guards = (pos, s) => pos.listAttackers(Square.newByUSI(s)).filter((q) => pos.board.at(q).color === "white").map((q) => q.usi);
export const mine = (pos, types) => pos.board.listSquaresByColor("black").filter((s) => types.includes(pos.board.at(s).type)).map((s) => s.usi);

// 放っておくと損する自分の駒のマス。王手されているときは玉のマス。pos は先手番
export const threats = (pos) => (pos.checked
  ? pos.board.listSquaresByColor("black").filter((s) => pos.board.at(s).type === "king").map((s) => s.usi)
  : takeable(passed(pos)));

export const DEFEND = { name: "先に守る", squares: [], moves: {}, why: "" }; // 文は局面に合わせて tell で作る

// 次に目指す形。手の履歴も相手の種類も見ない
export const nextGoal = (tactic, pos) => (threats(pos).length > 0 || is(pos, "8f", "white", "pawn") ? "defend" : tactic.nextGoal(pos));

// 前の回までに説明した目標。runs は練習の記録で、teachMax はその説明が出る段階の上限
export const goalsMet = (tactic, runs, teachMax) => new Set(runs.filter((r) => r.tactic === tactic.id && r.stage <= teachMax)
  .flatMap((r) => r.moves.flatMap((_, i) => (i % 2 === 0 ? [nextGoal(tactic, positionFrom(r.moves.slice(0, i)))] : []))));

// 目標を画面で言うときの名前、理由、示すマス。move は案内する手で、「先に守る」の理由をその手に合わせる
export function tell(tactic, pos, goal, move) {
  const { name, why, squares } = tactic.goals[goal];
  if (goal !== "defend") return { name, why, squares };
  const risky = threats(pos);
  if (pos.checked) return { name, why: "王手されています。玉を助けます。", squares: risky };
  const { to, capturedPieceType: taken } = (move && pos.createMoveByUSI(move)) || {};
  if (taken && exchangeGain(pos, to.usi) >= LOSS_MIN) return { name: "駒を取る", why: `相手の${NAMES[taken]}を取れます。守るより、こちらが得です。`, squares: [to.usi] };
  if (risky.length > 0) {
    const next = pos.clone();
    if (move) next.doMove(pos.createMoveByUSI(move));
    const left = move && takeable(next).some((s) => risky.includes(s));
    const list = risky.slice(0, 2).map((s) => `${squareName(s)}の${NAMES[at(pos, s).type]}`).join("と");
    return { name, why: `あなたの${list}が、取られそうです。${left ? "でも今は、もっとよい手があります。" : "先に助けます。"}`, squares: risky };
  }
  if (is(pos, "8f", "white", "pawn")) return { name, why: "8筋に、相手の歩が来ています。入りこまれないように、気をつけます。", squares: ["8f"] };
  return { name: "今は攻めない", why: "今すぐ攻めると、損をします。先に、別の手を指します。", squares: [] };
}

// ---- 言葉の説明 ----

export const FILE = (n) => [..."abcdefghi"].map((r) => n + r);
export const ZONE = [..."123456789"].flatMap((n) => FILE(n).slice(0, 3)); // 相手の陣地
export const paint = (squares, name) => Object.fromEntries(squares.map((s) => [s, name]));
export const WORDS = {
  square: { title: "マスの呼び方", test: /[1-9][一二三四五六七八九]/, marks: ["7h"],
    text: "「7八」は、盤の上の数字の7と、右の漢字の八が交わるマスです。緑のマスが7八です。" },
  file2: { title: "2筋", test: /2筋/, marks: FILE("2"),
    text: "たての列を「筋」といいます。盤の上の数字が2の列が、2筋です。初めに、あなたの飛車がいる列です。" },
  file3: { title: "3筋", test: /3筋/, marks: FILE("3"), text: "盤の上の数字が3の列です。2筋のとなりです。" },
  file4: { title: "4筋", test: /4筋/, marks: FILE("4"), text: "盤の上の数字が4の列です。右から数えて4つ目です。" },
  file8: { title: "8筋", test: /8筋/, marks: FILE("8"), text: "盤の上の数字が8の列です。初めに、相手の飛車がいる列です。" },
  promote: { title: "成る", test: /成/, marks: ZONE,
    text: "緑の3段が、相手の陣地です。ここに入ると、駒を裏返して強くできます。これを「成る」といいます。飛車は、成ると龍になります。" },
  diagonal: { title: "角の道", test: /角の道/, marks: ["7g", "6f", "5e", "4d", "3c"],
    text: "角が、ななめに進む通り道です。初めは、7七の歩がふさいでいます。その歩を進めると、緑のマスへ動けるようになります。" },
};
export const wordsIn = (text) => Object.keys(WORDS).filter((id) => WORDS[id].test.test(text));

// ---- 成功 ----

// 戦法が決まったか。moves は相手が指し終えたところまで（詰ませたときは自分の手まで）。
// tactic.shift（攻める道ができた）は、評価が互角以上かを呼ぶ側でも確かめる
export function achieved(tactic, moves, foe) {
  if (gameEnd(moves)?.result === "win") return "mate";
  const pos = positionFrom(moves);
  if (pos.color !== "black" || threats(pos).length > 0) return null;
  if (pos.board.listSquaresByColor("black").some((s) => pos.board.at(s).type === "dragon")) return "dragon";
  const gain = balance(pos);
  if (gain / 2 >= BOGIN_GAIN) return "gain";
  return foe === "solid" && gain >= 0 && tactic.opened(pos, moves) ? tactic.shift : null;
}

// ---- 相手 ----

export const SEARCH = { nodes: BOGIN_NODES, multipv: BOGIN_CANDIDATES };
const SWING = /^8b[^8]/; // 飛車を横へ動かす相手（振り飛車）は、この練習では扱わない

// 相手の決めた手 plan の、先頭の fixed 手は順番を変えない
export function makePlan(tactic, foe, random = Math.random) {
  const { plan, fixed } = tactic.foes[foe];
  return [...plan.slice(0, fixed), ...plan.slice(fixed).map((m) => [random(), m]).sort((a, b) => a[0] - b[0]).map(([, m]) => m)];
}

// 相手の手。lines は後手番の局面の候補で、良い順
export function foeMove(tactic, moves, foe, plan, lines) {
  const { never, gap } = tactic.foes[foe];
  const pos = positionFrom(moves), last = moves.at(-1);
  const taken = positionFrom(moves.slice(0, -1)).createMoveByUSI(last).capturedPieceType;
  if (!taken && !pos.checked && !/^[a-d]/.test(last[3])) {
    const legal = legalMoves(pos);
    const usi = plan.find((m) => !moves.includes(m) && legal.includes(m));
    const line = lines.find((l) => l.pv[0] === usi);
    if (usi && (!gap || (line && toCp(lines[0].score) - toCp(line.score) < gap))) return usi;
  }
  const avoid = (m) => never.test(m) || SWING.test(m);
  return (lines.find((l) => !avoid(l.pv[0])) ?? lines[0]).pv[0];
}

// ---- 止める手 ----

// 指したばかりの手（moves の最後）を止めるか。reply はその局面の探索の1行目。
// 止めないなら null、先生が聞くなら { quiz }、手順を見せるなら { title, steps }
export async function findStop(moves, reply, engine) {
  const before = moves.slice(0, -1), pos = positionFrom(moves);
  const drop = await spotBlunder(moves, reply, engine);
  if (drop) return drop.kind === "material" && takeable(pos).length > 0 ? { quiz: targetQuiz(passed(pos)) } : explain(before, drop);

  const enter = legalMoves(pos).find((m) => m.endsWith("8g+") && !legalMoves(positionFrom([...moves, m])).some((r) => r.slice(2, 4) === "8g"));
  if (!enter) return null;
  const search = async (at) => (await engine.search(at, { movetime: ANALYSIS_MS })).lines[0];
  const best = await search(before);
  if (!judgeMove(moves, moves.length - 1, best, await search(moves))) return null;
  const steps = [
    { moves, text: `${describe(positionFrom(before), moves.at(-1))}\n8筋を見てください。相手の駒が、入ってこられます。` },
    { moves: [...moves, enter], marks: { "8g": "missed" }, text: `${describe(pos, enter)}\n成った駒を、あなたは取り返せません。8筋を破られました。` }];
  const [better] = best.pv;
  if (better) steps.push({ moves: [...before, better], text: `かわりに、こう指せました。\n${describe(positionFrom(before), better, false)}` });
  return { title: "8筋を破られる手", steps };
}

// ---- 案内 ----

// 次の目標と、そのために指す手。止める手か、大きく悪くなる手しかなければ「先に守る」に替え、エンジンの最善手を案内する。
// lines は今の局面（先手番）の候補。tried は、目標の手を見送った理由（その手と、相手の返し）
export async function guide(tactic, moves, lines, engine) {
  const pos = positionFrom(moves), goal = nextGoal(tactic, pos), legal = legalMoves(pos);
  let tried = null;
  for (const move of Object.keys(tactic.goals[goal].moves).filter((m) => legal.includes(m))) {
    const next = [...moves, move];
    if (gameEnd(next)?.result === "win") return { goal, move };
    const [reply] = (await engine.search(next, SEARCH)).lines;
    const drop = judgeMove(next, moves.length, lines[0], reply);
    // 最善手より下がっても、はっきり有利なままなら目標を優先する
    const fine = !drop || (!drop.kind && toCp(flip(reply.score)) >= DROP_MIN);
    if (fine && !await findStop(next, reply, engine)) return { goal, move };
    if (reply.pv[0]) tried ??= { move, reply: reply.pv[0] };
  }
  return { goal: "defend", move: lines[0].pv[0], ...(tried && { tried }) };
}
