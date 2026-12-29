// 右四間飛車の、盤を見ながら読む説明。1画面は4行（1行25字）まで。marks は hit=緑、missed=赤、pick=青
import { balance, positionFrom } from "./rules.mjs";
import { at, FILE, guards, mine, paint, ZONE } from "./tactic.mjs";
import { praise } from "./tactic-story.mjs";

// 4筋の入り口（4三と4四）を守る相手の駒
const wall = (pos) => [...new Set([...guards(pos, "4c"), ...guards(pos, "4d")])];

const READY = "4g4f 8c8d 2h4h 4a3b 6i7h 8d8e 7g7f 7a6b 3i3h 5c5d 3h4g 9c9d 4g5f 7c7d".split(" "); // 銀が5六まで出た形
export const INTRO = [
  { moves: [], marks: { "2h": "pick", "4h": "hit" }, text: "青い飛車を、緑のマスへ動かす攻め方です。\n右から4つ目の列なので「右四間飛車」といいます。\n「みぎしけんびしゃ」と読みます。" },
  { moves: [], marks: paint(ZONE, "hit"), text: "緑の3段が、相手の陣地です。\nここに飛車を入れて、裏返して強くするのが目標です。" },
  { moves: READY, marks: { "4h": "pick", "5f": "pick", "4c": "hit" }, text: "銀も前へ出します。青い2枚で、緑のマスから入ります。\n守る駒より多い数で攻めるのが、コツです。" },
  { moves: READY, marks: { "8h": "pick", ...paint(["7g", "6f", "5e", "4d"], "hit") }, text: "青い角も、遠くから攻めを助けます。\n前の歩を1つ進めておくと、緑のマスまで、ななめに動けます。" },
  { moves: READY, marks: { "4c": "hit" }, text: "次の、どれか1つができたら成功です。\n1. 飛車が相手の陣地に入って、裏返る\n2. 歩より強い駒を、得する\n3. 守りが固いとき、4筋に攻める道ができる" },
];

// 段階の始めに言うこと。番号は段階
export const OPENING = {
  1: "今日の相手は、4筋を守りません。飛車だけで、相手の陣地に入れます。\nまず、飛車を動かして入るところまでを、やってみましょう。",
  2: "今度の相手は、金で4筋を守ります。飛車だけで入ると、取られてしまいます。\n銀も前へ出して、2枚で攻めます。",
  3: "今度の相手は、銀と金で4筋をしっかり守ります。\n飛車、銀、角を集めてから攻めて、攻める道を作ります。",
  4: "今度は、目標だけを出します。どの駒を動かすかは、自分で考えます。\n相手の守り方は、今までの3つのどれかです。",
  5: "今度は、目標も出しません。覚えたことだけで指します。\n続けて3回成功したら、次の段階です。",
};

// 新しい目標に入ったときの説明。goal は「先に守る」以外
export function lesson(pos, goal) {
  const walls = wall(pos), rook = mine(pos, ["rook"]), silver = mine(pos, ["silver"]).filter((s) => ["3i", "3h", "4g"].includes(s));
  const steps = {
    pawn: [
      ["これから、緑の列を攻めます。\n上の数字が4なので、「4筋」といいます。", paint(FILE("4"), "hit")],
      ["まず、4筋の歩を、緑のマスへ1つ進めます。\nあとで、この歩のうしろに、飛車と銀を集めます。", { "4g": "pick", "4f": "hit" }],
    ],
    rook: [
      ["青い駒が、飛車です。たてと横に、何マスでも進めます。\n緑のマスへ動かすと、4筋をまっすぐ攻められます。", { ...paint(rook, "pick"), "4h": "hit" }],
    ],
    enter: [
      ["緑のマスは、相手の陣地の入り口です。\nここに入ったあなたの駒を、取り返せる相手の駒が、1枚もありません。", { "4c": "hit" }],
      ["今がチャンスです。飛車（青）で入りましょう。\n前に歩がいてじゃまなら、先に歩をぶつけて、どかします。", { ...paint(rook, "pick"), "4c": "hit" }],
    ],
    gold: [
      ["ここで1回だけ、守ります。\n相手も、赤い列から、飛車で攻めてきます。", paint(FILE("8"), "missed")],
      ["青い金を、緑のマスへ動かします。\nすると、赤いマスに相手の駒が来ても、金で取り返せます。", { "6i": "pick", "7h": "hit", "8g": "missed" }],
    ],
    bishop: [
      ["青い角は、ななめに何マスでも進めます。\nでも今は、赤い歩がじゃまで、前に出られません。", { "8h": "pick", "7g": "missed" }],
      ["歩を緑のマスへ進めると、角の道があきます。\n角が、遠くから4筋の攻めを助けます。", { "8h": "pick", "7f": "hit" }],
    ],
    silver: [
      walls.length > 0 && ["赤い駒が、4筋の入り口を守っています。\n飛車だけで入ると、取られてしまいます。", { ...paint(walls, "missed"), ...paint(rook, "pick") }],
      ["だから、青い銀も、緑のマスまで出します。\n飛車と銀の2枚で攻めると、1枚取られても、もう1枚で取り返せます。", { ...paint(silver, "pick"), "5f": "hit" }],
    ],
    knight: [
      [`赤い駒を見てください。${walls.length}枚が、4筋の入り口を守っています。\n守りが多いので、攻める駒も、もう1枚ふやします。`, paint(walls, "missed")],
      ["青い桂を、緑のマスへ出します。\n桂は、前の駒をとびこえて、2つ先の左右に進めます。\n先に、じゃまな歩を1つ進めます。", { "2i": "pick", "3g": "hit" }],
    ],
    attack: [
      ["青い駒で、緑のマスへ向かって攻めます。\n相手は、取り返そうとしてきます。", { ...paint(mine(pos, ["rook", "dragon", "silver"]).filter((s) => s !== "7i"), "pick"), "4c": "hit" }],
      ["まず、4筋の歩をぶつけます。\n歩がなくなると、うしろの飛車と銀が、前へ出られます。", { "4d": "hit" }],
    ],
  }[goal];
  return steps.filter(Boolean).map(([text, marks]) => ({ text, marks }));
}

// 成功したとき、何ができて、なぜ良いのか。won は achieved の答え
export function review(moves, won) {
  if (won !== "file4") return praise(moves, won, "右四間飛車");
  const pos = positionFrom(moves), from = moves.findIndex((m, i) => i % 2 === 0 && m === "4f4e"), before = from < 0 ? null : positionFrom(moves.slice(0, from));
  const was = before ? wall(before) : [], now = wall(pos), gain = balance(pos) / 2, ahead = at(pos, "4d")?.color === "black";
  const facts = [
    now.length < was.length && `4筋を守る駒は、${was.length}枚から${now.length}枚にへりました。`,
    gain > 0 ? `駒の点数は、あなたが${gain}点の得です。` : "駒の損もしていません。",
  ];
  return [
    was.length > 0 && { moves: moves.slice(0, from), marks: paint(was, "missed"),
      text: `少し前の盤です。赤い${was.length}枚が、4筋の入り口を守っていました。\n飛車だけで入ると、取られてしまいます。` },
    { moves, marks: ahead ? { "4d": "hit" } : paint(FILE("4"), "hit"),
      text: `今の盤です。4筋を攻めました。\n${ahead ? "緑の駒が進んで、あと1マスで相手の陣地です。" : "緑の列で駒がぶつかって、攻める道ができました。"}` },
    { moves, marks: paint(now, "missed"), text: `良くなったことです。\n${facts.filter(Boolean).join("\n")}` },
    { moves, marks: {}, text: "なぜ成功？\nしっかり守る相手には、すぐには勝てません。\n損をしないで攻める道を作れたら、十分です。勝負は、まだ続きます。" },
  ].filter(Boolean);
}
