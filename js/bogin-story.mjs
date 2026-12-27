// 棒銀練習の、盤を見ながら読む説明。1画面は4行（1行25字）まで。marks は hit=緑、missed=赤、pick=青
import { FILE, paint, wall, ZONE } from "./bogin.mjs";
import { balance, positionFrom } from "./rules.mjs";
import { captures, points } from "./teach.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

const at = (pos, s) => pos.board.at(Square.newByUSI(s));
const mine = (pos, types) => pos.board.listSquaresByColor("black").filter((s) => types.includes(pos.board.at(s).type)).map((s) => s.usi);
const attackers = (pos) => mine(pos, ["rook", "dragon", "silver"]).filter((s) => s !== "7i"); // 左の銀は攻めに使わない

const READY = "2g2f 8c8d 2f2e 4a3b 6i7h 8d8e 3i3h 7a6b 3h2g 5c5d 2g2f 6a5b".split(" "); // 銀が2六まで出た形
export const INTRO = [
  { moves: [], marks: { "5a": "missed" }, text: "将棋は、相手の玉（赤い駒）をつかまえたら勝ちです。\nでも、まわりを守られているので、いきなりは、つかまえられません。" },
  { moves: [], marks: paint(ZONE, "hit"), text: "緑の3段が、相手の陣地です。\nまず、ここに強い駒を入れます。中で駒を取ったり、自分の駒を裏返して強くしたりできます。" },
  { moves: [], marks: { "2h": "pick", "2c": "hit" }, text: "入れるのは、青い飛車です。\nまっすぐ上に進んで、緑のマスから入ります。" },
  { moves: READY, marks: { "2h": "pick", "2f": "pick", "2c": "hit" }, text: "相手が緑のマスを守ると、飛車だけでは入れません。\nだから、銀も前へ出します。青い2枚で攻めます。" },
  { moves: READY, marks: { "2h": "pick", "2f": "pick", "2c": "hit" }, text: "銀を、棒のようにまっすぐ前へ出すので「棒銀」といいます。\n飛車と銀で、右がわから相手の陣地に入る。それが棒銀です。" },
  { moves: READY, marks: { "2c": "hit" }, text: "次の、どれか1つができたら成功です。\n1. 飛車が相手の陣地に入って、裏返る\n2. 歩より強い駒を、得する\n3. 守りが固いとき、となりの列から攻める" },
];

// 段階の始めに言うこと。番号は段階
export const OPENING = {
  1: "今日の相手は、飛車の前を守りません。飛車だけで、相手の陣地に入れます。\nまず、陣地に入るところまでを、やってみましょう。",
  2: "今度の相手は、金で飛車の前を守ります。飛車だけで入ると、取られてしまいます。\n銀も前へ出して、2枚で攻めます。",
  3: "今度の相手は、角と銀と金で、飛車の前をしっかり守ります。まっすぐ行くと損をします。\nだから途中で、となりの列に攻める場所を変えます。",
  4: "今度は、目標だけを出します。どの駒を動かすかは、自分で考えます。\n相手の守り方は、今までの3つのどれかです。",
  5: "今度は、目標も出しません。覚えたことだけで指します。\n続けて3回成功したら、次の段階です。",
};

// 新しい目標に入ったときの説明。goal は「先に守る」以外
export function lesson(pos, goal) {
  const guards = wall(pos), rook = mine(pos, ["rook"]), silver = mine(pos, ["silver"]).filter((s) => ["3i", "3h", "2g"].includes(s));
  const steps = {
    pawn: [
      ["青い駒が、飛車です。たてと横に、何マスでも進めます。\nでも今は、前に自分の歩がいるので、相手の陣地まで行けません。", paint(rook, "pick")],
      ["だから先に、飛車の前の歩を、緑のマスまで進めます。\n歩が進んだ分だけ、飛車も前へ出られます。", { "2e": "hit" }],
    ],
    rook: [
      ["緑のマスは、相手の陣地の入り口です。\nここに入ったあなたの駒を、取り返せる相手の駒が、1枚もありません。", { "2c": "hit" }],
      ["今がチャンスです。飛車（青）で入りましょう。\n前に歩がいてじゃまなら、先に歩をぶつけて、どかします。", { ...paint(rook, "pick"), "2c": "hit" }],
    ],
    gold: [
      ["ここで1回だけ、守ります。\n相手も、赤い列から、飛車で攻めてきます。あなたがしていることと、同じです。", paint(FILE(8), "missed")],
      ["青い金を、緑のマスへ動かします。\nすると、赤いマスに相手の駒が来ても、金で取り返せます。", { "6i": "pick", "7h": "hit", "8g": "missed" }],
    ],
    silver: [
      guards.length > 0 && ["赤い駒が、飛車の前を守っています。\n飛車だけで入ると、取られてしまいます。", { ...paint(guards, "missed"), ...paint(rook, "pick") }],
      ["だから、青い銀も、緑のマスまで出します。\n飛車と銀の2枚で攻めると、1枚取られても、もう1枚で取り返せます。", { ...paint(silver, "pick"), "2f": "hit" }],
    ],
    file3: [
      [`赤い駒を見てください。${guards.length}枚が、飛車の前を守っています。\n${guards.length > 2 ? "あなたが攻める駒は、飛車と銀の2枚です。\n数で負けているので、" : ""}まっすぐ行くと損をします。`, paint(guards, "missed")],
      ["だから、攻める場所を、となりの緑の列に変えます。\n上の数字が3なので、「3筋」といいます。", paint(FILE(3), "hit")],
      ["あなたの歩を、緑のマスまで進めるのが目標です。\nそこまで行くと、すぐ上にいる赤い駒を、次に取れます。", { "3d": "hit", "3c": "missed" }],
    ],
    file2: [
      ["青い駒で、緑のマスから、相手の陣地に入ります。\n相手は、取り返そうとしてきます。", { ...paint(attackers(pos), "pick"), "2c": "hit" }],
      ["取られても、もう1枚で取り返します。\n攻める駒のほうが多ければ、最後に得をしやすくなります。", { ...paint(attackers(pos), "pick"), "2c": "hit" }],
    ],
  }[goal];
  return steps.filter(Boolean).map(([text, marks]) => ({ text, marks }));
}

const dragons = (pos) => mine(pos, ["dragon"]);
// 成功したとき、何ができて、なぜ良いのか。won は achieved の答え
export function review(moves, won) {
  const pos = positionFrom(moves);
  if (won === "dragon") return [
    { moves, marks: paint(dragons(pos), "hit"), text: "緑の駒を見てください。\nあなたの飛車が、相手の陣地で裏返って、「龍」になりました。" },
    { moves, marks: paint(dragons(pos), "hit"), text: "龍は、飛車の動きに加えて、ななめにも1マス進めます。いちばん強い駒です。\n今、龍を取られて損をすることはありません。" },
    { moves, marks: { "5a": "missed" }, text: "なぜ成功？\n龍が陣地の中にいると、まわりの駒を取ったり、玉を追いかけたりできます。\nこれが、棒銀でやりたかったことです。" },
  ];
  if (won === "gain") {
    const { lost, got } = captures([], moves);
    return [
      { moves, text: `取った駒と、取られた駒をくらべます。\n取った駒：${points(got)}\n取られた駒：${points(lost)}` },
      { moves, text: `なぜ成功？\nあわせて、${balance(pos) / 2}点の得です。取った駒は、持ち駒になって、好きな所に打てます。\n使える駒が多いほど、勝ちやすくなります。` },
    ];
  }
  if (won !== "file3") return [];
  const from = moves.findIndex((m, i) => i % 2 === 0 && m === "3g3f"), before = from < 0 ? null : positionFrom(moves.slice(0, from));
  const was = before ? wall(before) : [], now = wall(pos), gain = balance(pos) / 2;
  const facts = [
    before && at(before, "3c")?.type === "bishop" && at(pos, "3c")?.type !== "bishop" && "相手の角は、3三から逃げました。",
    now.length < was.length && `前を守る駒は、${was.length}枚から${now.length}枚にへりました。`,
    gain > 0 ? `駒の点数は、あなたが${gain}点の得です。` : "駒の損もしていません。",
  ];
  return [
    was.length > 0 && { moves: moves.slice(0, from), marks: paint(was, "missed"),
      text: `少し前の盤です。赤い${was.length}枚が、飛車の前を守っていました。\nここをまっすぐ攻めると、駒を取られて損をします。` },
    { moves, marks: at(pos, "3d")?.color === "black" ? { "3d": "hit" } : paint(FILE(3), "hit"),
      text: `今の盤です。だから、となりの3筋から攻めました。\n${at(pos, "3d")?.color === "black" ? "緑の駒が進んで、あと1マスで相手の陣地です。" : "緑の列で歩がぶつかって、攻める道ができました。"}` },
    { moves, marks: paint(now, "missed"), text: `良くなったことです。\n${facts.filter(Boolean).join("\n")}` },
    { moves, marks: {}, text: "なぜ成功？\nしっかり守る相手には、すぐには勝てません。\n損をしないで、別の所から攻めこめたら、十分です。勝負は、まだ続きます。" },
  ].filter(Boolean);
}
