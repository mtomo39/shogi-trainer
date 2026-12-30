// 右四間飛車の中身。目標の形、相手の守り方、成功の決め方
import { LEARN_MAX } from "./course.mjs";
import { INTRO, lesson, OPENING, review } from "./migi-story.mjs";
import { at, DEFEND, guards, is } from "./tactic.mjs";

const IN = "相手の陣地に入って、駒を裏返します。前より強い駒になります。";
const ASIDE = "この駒を、となりへどけます。飛車が、まっすぐ入れるようになります。";
const FRONT = "飛車を前へ出します。次に、相手の陣地に入るためです。";
// moves は、試す順に並べた手と、その手を指す理由。why は、目標だけを見せる段階で出す
const GOALS = {
  defend: DEFEND,
  pawn: { name: "歩を4六へ", squares: ["4f"], why: "4筋の歩を進めます。うしろに、飛車と銀の場所を作ります。", moves: {
    "4g4f": "4筋の歩を進めます。うしろに、飛車と銀の場所を作ります。" } },
  rook: { name: "飛車を4八へ", squares: ["4h"], why: "飛車を、攻める4筋へ動かします。", moves: {
    "2h4h": "飛車を4筋へ動かします。これから、この列を攻めます。" } },
  enter: { name: "飛車で陣地に入る", squares: ["4c"], why: "4三に入ったあなたの駒を、取り返せる相手の駒がありません。4筋から入れます。", moves: {
    "4h4c+": IN, "4h4b+": IN, "4d4c+": IN, "4c5c": ASIDE, "4c3c": ASIDE,
    "4e4d": "相手の歩に、歩をぶつけます。取られても、飛車で取り返せます。",
    "4f4e": "歩を進めて、飛車の前をあけます。相手の陣地まで、あと2マスです。",
    "4h4d": FRONT } },
  gold: { name: "左の金を7八へ", squares: ["7h"], why: "相手の飛車も、8筋から攻めてきます。先に金で守っておきます。", moves: {
    "6i7h": "相手の飛車が攻めてくる前に、守っておきます。金が、8筋を守ります。" } },
  bishop: { name: "角の道をあける", squares: ["7f"], why: "7筋の歩を進めると、角がななめに動けます。角も、4筋の攻めを助けます。", moves: {
    "7g7f": "歩を進めて、角の道をあけます。角も、4筋の攻めを助けます。" } },
  silver: { name: "銀を5六へ", squares: ["5f"], why: "飛車だけで入ると、取られてしまいます。銀も前へ出して、2枚で攻めます。", moves: {
    "3i3h": "銀を前へ出します。1マスずつ進むので、5六まで、あと2回です。",
    "3h4g": "銀をもう1マス前へ出します。5六まで、あと1回です。",
    "4g5f": "銀が5六に着きます。これで、飛車と銀の2枚で攻められます。" } },
  knight: { name: "桂を3七へ", squares: ["3g"], why: "守る駒が多いので、桂も攻めに加えます。前の歩を進めると、3七に出られます。", moves: {
    "3g3f": "3筋の歩を進めます。桂が3七に出る場所を、あけるためです。",
    "2i3g": "桂を3七へ出します。次は4五へとんで、攻めに加われます。" } },
  attack: { name: "4筋を攻める", squares: ["4c"], why: "飛車、銀、角で4筋を攻めます。取られても、ほかの駒で取り返します。", moves: {
    "4h4c+": IN, "4d4c+": IN,
    "4e4d": "相手の駒に、歩をぶつけます。飛車と銀の前を、あけるためです。",
    "4f4e": "歩を進めて、攻め始めます。相手の陣地まで、あと2マスです。",
    "P*4d": "持っている歩を4四に打ちます。次に、4三へ入るためです。",
    "5f4e": "銀を4五へ進めます。次に、相手の陣地へ近づくためです。",
    "4e3d": "銀を3四へ進めます。次に、相手の陣地に入るためです。",
    "3g4e": "桂を4五へとばします。攻める駒が、1枚ふえます。",
    "4h4d": FRONT,
    "8h4d": "角を4四へ出します。攻める駒を、前へ集めます。" } },
};

function nextGoal(pos) {
  const mine = (s, type) => is(pos, s, "black", type);
  if (mine("4g", "pawn")) return "pawn";
  if (mine("2h", "rook")) return "rook";
  const door = guards(pos, "4c"), front = guards(pos, "4d");
  if (door.length === 0 && front.every((s) => s === "4c" && is(pos, "4c", "white", "pawn"))) return "enter";
  if (mine("6i", "gold")) return "gold";
  if (mine("7g", "pawn")) return "bishop";
  if (["3i", "3h", "4g"].some((s) => mine(s, "silver"))) return "silver";
  if (door.length + front.length > 3 && mine("2i", "knight") && mine("4f", "pawn")) return "knight";
  return "attack";
}

// plan は決めた手。先頭の fixed 手は順番を変えない。never は指さない手。
// 守らない相手は、自分からも攻めず、銀も動かさない。攻め合いや6二銀があると、18手で決まらないことがあった。
// しっかり守る相手も最善手に替えない。替えると守りの形が崩れ、練習したい形にならない
const FOES = {
  open: { plan: ["8c8d", "5c5d", "9c9d", "1c1d", "7c7d", "6c6d"], fixed: 1, never: /^(3a|4a|6a|5a|7a|2b)|^(2c2d|3c3d|4c4d|5d5e|9d9e|1d1e)|^8b8c|^8d8e|^8e8f|(4b|4c|3b|5b|3c|5c)\+?$/ },
  gold: { plan: ["8c8d", "4a3b", "8d8e", "7a6b", "5c5d", "9c9d", "7c7d", "1c1d"], fixed: 3, never: /^(2b3c|3a4b|3a2b|4c4d|3c3d|6b5c|6a5b|5a4b|5a5b)/ },
  solid: { plan: ["3c3d", "4c4d", "3a4b", "4b4c", "4a3b", "8c8d", "8d8e", "7a6b", "5a4b", "6a5b", "5c5d", "7c7d", "2b3c"], fixed: 5, never: /^$/ },
};
const opened = (pos, moves) => at(pos, "4d")?.color === "black"
  || (moves.some((m, i) => i % 2 === 0 && m === "4f4e") && !is(pos, "4e", "black", "pawn"));

export const MIGI = { id: "migi", label: "右四間飛車の練習", about: "右四間飛車は、飛車を4筋へ動かし、銀と一緒に1か所を攻めます。",
  advice: ({ bogin }) => (bogin.stage <= LEARN_MAX ? "棒銀の段階3を終えてからが、おすすめです。" : ""),
  words: ["square", "file3", "file4", "file8", "diagonal", "promote"], goals: GOALS, nextGoal, foes: FOES,
  opened, shift: "file4", shiftTitle: "成功！4筋の攻めが通りました", INTRO, OPENING, lesson, review };
