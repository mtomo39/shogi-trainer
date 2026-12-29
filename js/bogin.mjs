// 棒銀の中身。目標の形、相手の守り方、成功の決め方
import { INTRO, lesson, OPENING, review } from "./bogin-story.mjs";
import { BOGIN_PLAN_GAP, LOSS_MIN } from "./config.mjs";
import { exchangeGain } from "./rules.mjs";
import { at, DEFEND, guards, is } from "./tactic.mjs";

// moves は、試す順に並べた手と、その手を指す理由。why は、目標だけを見せる段階で出す
const GOALS = {
  defend: DEFEND,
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
    "2f1e": "銀を1五へ進めます。次に、2四へ出るためです。",
    "2f3e": "銀を3五へ進めます。次に、2四へ出るためです。",
    "2e2d": "相手の歩に、歩をぶつけます。飛車と銀の前を、あけるためです。",
    "P*2d": "持っている歩を2四に打ちます。次に、2三へ入るためです。" } },
};

// 2六の銀が次に行っても、取られて損をしないマス。pos は先手番
export const silverPaths = (pos) => ["1e", "3e"].filter((s) => {
  const next = pos.clone(), move = pos.createMoveByUSI(`2f${s}`);
  return move && next.doMove(move) && exchangeGain(next, s) < LOSS_MIN;
});

function nextGoal(pos) {
  const mine = (s, type) => is(pos, s, "black", type), foe = (s, type) => is(pos, s, "white", type);
  if (mine("2g", "pawn") || mine("2f", "pawn")) return "pawn";
  if (guards(pos, "2c").length === 0 && guards(pos, "2d").every((s) => s === "2c" && foe("2c", "pawn"))) return "rook";
  if (mine("6i", "gold")) return "gold";
  if (["3i", "3h", "2g"].some((s) => mine(s, "silver"))) return "silver";
  if (mine("2f", "silver")) return silverPaths(pos).length > 0 ? "file2" : "file3";
  if (foe("3c", "bishop") || foe("3c", "silver")) return "file3";
  return "file2";
}

// plan は決めた手。先頭の fixed 手は順番を変えない。never は指さない手。gap は、決めた手がこれ以上悪ければ最善手を指す差
const DEFENSES = {
  open: { plan: ["8c8d", "5c5d", "7a6b", "6b5c", "6a5b", "9c9d", "1c1d", "7c7d"], fixed: 1, never: /(2b|2c|3b)\+?$|^2b3c|^(3a|4a)4b/ },
  // 3二金を遅らせると、銀を使わずに破れてしまう
  gold: { plan: ["8c8d", "4a3b", "8d8e", "7a6b", "5c5d", "6a5b", "5a4b", "9c9d", "7c7d"], fixed: 9, never: /^(2b3c|3a2b|3a4b|1c1d|3c3d)/ },
  solid: { plan: ["3c3d", "2b3c", "3a2b", "4a3b", "8c8d", "8d8e", "5a4b", "7a6b", "5c5d", "7c7d"], fixed: 5, never: /^$/, gap: BOGIN_PLAN_GAP },
};

const opened = (pos, moves) => at(pos, "3d")?.color === "black"
  || (moves.some((m, i) => i % 2 === 0 && m === "3f3e") && !is(pos, "3e", "black", "pawn"));

export const BOGIN = { id: "bogin", label: "棒銀練習", about: "棒銀は、飛車と銀の2枚で、相手の陣地に入る攻め方です。1手目から練習します。",
  words: ["square", "file2", "file3", "file8", "promote"], goals: GOALS, nextGoal, foes: DEFENSES,
  opened, shift: "file3", shiftTitle: "成功！3筋から攻めました", INTRO, OPENING, lesson, review };
