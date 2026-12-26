// 棒銀練習の判定。目標の形、相手の守り方、止める手、成功を、画面なしで決める
import { BOGIN_GAIN } from "./config.mjs";
import { balance, gameEnd, passed, positionFrom, takeable } from "./rules.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

// moves は、試す順に並べる
export const GOALS = {
  defend: { name: "先に受ける", squares: [], moves: [], why: "" }, // 文は局面に合わせて画面で作る
  pawn: { name: "歩を2五へ", squares: ["2e"], moves: ["2g2f", "2f2e"], why: "飛車の前の歩を進めます。飛車の通り道が、前に広がります。" },
  rook: { name: "飛車で攻めこむ", squares: ["2c"], moves: ["2d2c+", "2e2d", "2h2d"], why: "2三のマスを守る相手の駒がいません。飛車で入りこめます。" },
  gold: { name: "左の金を7八へ", squares: ["7h"], moves: ["6i7h"], why: "左の金を上げて、8筋を守ります。相手の飛車も、同じように攻めてくるからです。" },
  silver: { name: "銀を2六へ", squares: ["2f"], moves: ["3i3h", "3h2g", "2g2f"], why: "飛車だけでは、2筋を破れません。銀を応援に出します。" },
  file3: { name: "3筋を攻める", squares: ["3d"], moves: ["3e3d", "3f3e", "3g3f"], why: "相手は3三の駒で、2筋を守っています。となりの3筋から攻めます。" },
  file2: { name: "銀で2筋を攻める", squares: ["2c"], moves: ["2d2c+", "2c2b+", "2d2c", "P*2c", "1e2d", "3e2d", "2e2d", "P*2d", "2f1e"],
    why: "銀と飛車の2枚で、2筋を攻めます。相手の守りより、数を多くします。" },
};

const at = (pos, s) => pos.board.at(Square.newByUSI(s));
const is = (pos, s, color, type) => at(pos, s)?.color === color && at(pos, s).type === type;
const guards = (pos, s) => pos.listAttackers(Square.newByUSI(s)).filter((q) => pos.board.at(q).color === "white").map((q) => q.usi);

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
