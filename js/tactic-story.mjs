// どの戦法でも同じ、成功の説明
import { balance, positionFrom } from "./rules.mjs";
import { mine, paint } from "./tactic.mjs";
import { captures, points } from "./teach.mjs";

// 飛車が成ったか、駒を得したとき。name は戦法の名前
export function praise(moves, won, name) {
  const dragons = (pos) => mine(pos, ["dragon"]);
  const pos = positionFrom(moves);
  if (won === "dragon") return [
    { moves, marks: paint(dragons(pos), "hit"), text: "緑の駒を見てください。\nあなたの飛車が、相手の陣地で裏返って、「龍」になりました。" },
    { moves, marks: paint(dragons(pos), "hit"), text: "龍は、飛車の動きに加えて、ななめにも1マス進めます。いちばん強い駒です。\n今、龍を取られて損をすることはありません。" },
    { moves, marks: { "5a": "missed" }, text: `なぜ成功？\n龍が陣地の中にいると、まわりの駒を取ったり、玉を追いかけたりできます。\nこれが、${name}でやりたかったことです。` },
  ];
  if (won === "gain") {
    const { lost, got } = captures([], moves);
    return [
      { moves, text: `取った駒と、取られた駒をくらべます。\n取った駒：${points(got)}\n取られた駒：${points(lost)}` },
      { moves, text: `なぜ成功？\nあわせて、${balance(pos) / 2}点の得です。取った駒は、持ち駒になって、好きな所に打てます。\n使える駒が多いほど、勝ちやすくなります。` },
    ];
  }
  return [];
}
