// 棒銀練習の判定。目標の形、相手の守り方、止める手、成功を、画面なしで決める
import { spotBlunder } from "./analyze.mjs";
import { judgeMove } from "./blunder.mjs";
import { squareName } from "./board.mjs";
import { targetQuiz } from "./coach.mjs";
import { ANALYSIS_MS, BOGIN_CANDIDATES, BOGIN_GAIN, BOGIN_NODES, BOGIN_PLAN_GAP, LOSS_MIN } from "./config.mjs";
import { balance, exchangeGain, gameEnd, legalMoves, passed, positionFrom, takeable } from "./rules.mjs";
import { toCp } from "./score.mjs";
import { describe, explain, NAMES } from "./teach.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

// moves は、試す順に並べた手と、その手を指す理由。why は、目標だけを見せる段階で出す
export const GOALS = {
  defend: { name: "先に守る", squares: [], moves: {}, why: "" }, // 文は局面に合わせて画面で作る
  pawn: { name: "歩を2五へ", squares: ["2e"], why: "飛車の前の歩を進めます。飛車が、前へ出られるようになります。", moves: {
    "2g2f": "飛車の前の歩を進めます。飛車が、前へ出られるようになります。",
    "2f2e": "同じ歩を、もう1マス進めます。相手の陣地まで、あと2マスです。" } },
  rook: { name: "飛車で陣地に入る", squares: ["2c"], why: "2三に入ったあなたの駒を、取り返せる相手の駒がありません。飛車で入れます。", moves: {
    "2d2c+": "相手の陣地に入って、駒を裏返します。前より強い駒になります。",
    "2e2d": "歩を進めて、飛車の前をあけます。取られても、飛車で取り返せます。",
    "2h2d": "飛車を前へ出します。次に、相手の陣地に入るためです。" } },
  gold: { name: "左の金を7八へ", squares: ["7h"], why: "相手の飛車も、8筋から攻めてきます。先に金で守っておきます。", moves: {
    "6i7h": "相手の飛車が攻めてくる前に、守っておきます。金が、8筋を守ります。" } },
  silver: { name: "銀を2六へ", squares: ["2f"], why: "飛車だけで入ると、取られてしまいます。銀も前へ出して、2枚で攻めます。", moves: {
    "3i3h": "銀を前へ出します。1マスずつ進むので、2六まで、あと2回です。",
    "3h2g": "銀をもう1マス前へ出します。2六まで、あと1回です。",
    "2g2f": "銀が2六に着きます。これで、飛車と銀の2枚で攻められます。" } },
  file3: { name: "3筋を攻める", squares: ["3d"], why: "2筋は、守る駒が多くて入れません。となりの3筋の歩を、3四まで進めます。", moves: {
    "3e3d": "歩が3四に着きます。3三に相手の駒がいれば、次に取れます。",
    "3f3e": "歩を、もう1マス進めます。3四まで、あと1マスです。",
    "3g3f": "3筋の歩を進めます。3四まで行くのが目標です。" } },
  file2: { name: "銀と飛車で2筋を攻める", squares: ["2c"], why: "銀と飛車の2枚で、2三から入ります。取られても、もう1枚で取り返します。", moves: {
    "2d2c+": "相手の陣地に入って、駒を裏返します。前より強い駒になります。",
    "2c2b+": "相手の陣地の奥へ進んで、駒を裏返します。前より強い駒になります。",
    "2d2c": "2三へ進みます。相手の陣地に入ります。",
    "P*2c": "持っている歩を、相手の陣地に打ちます。歩は1点なので、取られても損が小さい駒です。",
    "1e2d": "銀を2四へ進めます。次に、2三へ入るためです。",
    "3e2d": "銀を2四へ進めます。次に、2三へ入るためです。",
    "2e2d": "相手の歩に、歩をぶつけます。飛車と銀の前を、あけるためです。",
    "P*2d": "持っている歩を2四に打ちます。次に、2三へ入るためです。",
    "2f1e": "銀を1五へ進めます。次に、2四へ出るためです。" } },
};

const at = (pos, s) => pos.board.at(Square.newByUSI(s));
const is = (pos, s, color, type) => at(pos, s)?.color === color && at(pos, s).type === type;
const guards = (pos, s) => pos.listAttackers(Square.newByUSI(s)).filter((q) => pos.board.at(q).color === "white").map((q) => q.usi);
// 飛車の前（2三と2四）を守る相手の駒
export const wall = (pos) => [...new Set([...guards(pos, "2c"), ...guards(pos, "2d")])];

// 放っておくと損する自分の駒のマス。王手されているときは玉のマス。pos は先手番
export const threats = (pos) => (pos.checked
  ? pos.board.listSquaresByColor("black").filter((s) => pos.board.at(s).type === "king").map((s) => s.usi)
  : takeable(passed(pos)));

// 次に目指す形。手の履歴も相手の種類も見ない
export function nextGoal(pos) {
  const mine = (s, type) => is(pos, s, "black", type), foe = (s, type) => is(pos, s, "white", type);
  if (threats(pos).length > 0 || foe("8f", "pawn")) return "defend";
  if (mine("2g", "pawn") || mine("2f", "pawn")) return "pawn";
  if (guards(pos, "2c").length === 0 && guards(pos, "2d").every((s) => s === "2c" && foe("2c", "pawn"))) return "rook";
  if (mine("6i", "gold")) return "gold";
  if (["3i", "3h", "2g"].some((s) => mine(s, "silver"))) return "silver";
  if (foe("3c", "bishop") || foe("3c", "silver")) return "file3";
  return "file2";
}

// 目標を画面で言うときの名前、理由、示すマス。move は案内する手で、「先に守る」の理由をその手に合わせる
export function tell(pos, goal, move) {
  const { name, why, squares } = GOALS[goal];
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
  file8: { title: "8筋", test: /8筋/, marks: FILE("8"), text: "盤の上の数字が8の列です。初めに、相手の飛車がいる列です。" },
  promote: { title: "成る", test: /成/, marks: ZONE,
    text: "緑の3段が、相手の陣地です。ここに入ると、駒を裏返して強くできます。これを「成る」といいます。飛車は、成ると龍になります。" },
};
export const wordsIn = (text) => Object.keys(WORDS).filter((id) => WORDS[id].test.test(text));

// ---- 成功 ----

// 棒銀が決まったか。moves は相手が指し終えたところまで（詰ませたときは自分の手まで）。
// file3 は、評価が互角以上かを呼ぶ側でも確かめる
export function achieved(moves, foe) {
  if (gameEnd(moves)?.result === "win") return "mate";
  const pos = positionFrom(moves);
  if (pos.color !== "black" || threats(pos).length > 0) return null;
  if (pos.board.listSquaresByColor("black").some((s) => pos.board.at(s).type === "dragon")) return "dragon";
  const gain = balance(pos);
  if (gain / 2 >= BOGIN_GAIN) return "gain";
  const opened = at(pos, "3d")?.color === "black"
    || (moves.some((m, i) => i % 2 === 0 && m === "3f3e") && !is(pos, "3e", "black", "pawn"));
  return foe === "solid" && gain >= 0 && opened ? "file3" : null;
}

// ---- 相手 ----

export const SEARCH = { nodes: BOGIN_NODES, multipv: BOGIN_CANDIDATES };

// plan は決めた手。先頭の fixed 手は順番を変えない。never は指さない手
const DEFENSES = {
  open: { plan: ["8c8d", "5c5d", "7a6b", "6b5c", "6a5b", "9c9d", "1c1d", "7c7d"], fixed: 1, never: /(2b|2c|3b)\+?$|^2b3c|^(3a|4a)4b/ },
  // 3二金を遅らせると、銀を使わずに破れてしまう
  gold: { plan: ["8c8d", "4a3b", "8d8e", "7a6b", "5c5d", "6a5b", "5a4b", "9c9d", "7c7d"], fixed: 9, never: /^(2b3c|3a2b|3a4b|1c1d|3c3d)/ },
  solid: { plan: ["3c3d", "2b3c", "3a2b", "4a3b", "8c8d", "8d8e", "5a4b", "7a6b", "5c5d", "7c7d"], fixed: 5, never: /^$/ },
};
const SWING = /^8b[^8]/; // 飛車を横へ動かす相手（振り飛車）は、この練習では扱わない
export const FOES = Object.keys(DEFENSES);

export function makePlan(foe, random = Math.random) {
  const { plan, fixed } = DEFENSES[foe];
  return [...plan.slice(0, fixed), ...plan.slice(fixed).map((m) => [random(), m]).sort((a, b) => a[0] - b[0]).map(([, m]) => m)];
}

// 相手の手。lines は後手番の局面の候補で、良い順
export function foeMove(moves, foe, plan, lines) {
  const pos = positionFrom(moves), last = moves.at(-1);
  const taken = positionFrom(moves.slice(0, -1)).createMoveByUSI(last).capturedPieceType;
  if (!taken && !pos.checked && !/^[a-d]/.test(last[3])) {
    const legal = legalMoves(pos);
    const usi = plan.find((m) => !moves.includes(m) && legal.includes(m));
    const line = lines.find((l) => l.pv[0] === usi);
    if (usi && (foe !== "solid" || (line && toCp(lines[0].score) - toCp(line.score) < BOGIN_PLAN_GAP))) return usi;
  }
  const avoid = (m) => DEFENSES[foe].never.test(m) || SWING.test(m);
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
// lines は今の局面（先手番）の候補
export async function guide(moves, lines, engine) {
  const pos = positionFrom(moves), goal = nextGoal(pos), legal = legalMoves(pos);
  for (const move of Object.keys(GOALS[goal].moves).filter((m) => legal.includes(m))) {
    const next = [...moves, move];
    if (gameEnd(next)?.result === "win") return { goal, move };
    const [reply] = (await engine.search(next, SEARCH)).lines;
    if (!judgeMove(next, moves.length, lines[0], reply) && !await findStop(next, reply, engine)) return { goal, move };
  }
  return { goal: "defend", move: lines[0].pv[0] };
}
