// 王手の受け方の練習。取る、間に置く、逃げるを1つずつ指す。どの手がどれかは、盤から決める
import { Square } from "../vendor/tsshogi/square.mjs";

const kingSquare = (pos) => pos.board.listSquaresByColor(pos.color).find((s) => pos.board.at(s).type === "king");

// 手番の玉に王手している駒のマス
export const checkers = (pos) => pos.listAttackers(kingSquare(pos)).filter((s) => pos.board.at(s).color !== pos.color).map((s) => s.usi);
export const kingUsi = (pos) => kingSquare(pos).usi;

// 王手されている盤の合法手が、どの受け方か。玉で王手の駒を取る手は「取る」
export function wayOf(pos, usi) {
  if (checkers(pos).includes(usi.slice(2, 4))) return "take";
  return usi.startsWith(kingUsi(pos)) ? "flee" : "block";
}

export const WAYS = { take: "取る", block: "間に置く", flee: "逃げる" };

// 間に置く手は、玉のすぐ前でないと飛車にただで取られる
export const safe = ({ only }, usi) => !only || usi.slice(2, 4) === only;

// sfen は先手（あなた）の番で、王手されている盤。done は指せたあとの言葉
export const ESCAPES = [
  { way: "take", title: "取って受ける", answer: "7g3g", sfen: "4k4/9/9/9/9/9/2R3b2/9/3GKG3 b - 1",
    ask: "青いマスの相手の角が、赤いマスの玉をねらっています。これが王手です。\n受け方は、取る・間に置く・逃げるの3つ。\nまず「取る」です。角を取ってください。",
    done: "王手している駒がなくなったので、王手は消えました。遠くの駒でも取れます。" },
  { way: "block", title: "間に置いて受ける", answer: "P*5h", only: "5h",
    bad: "王手は消えますが、そこに置くと、飛車にただで取られます。\n玉のすぐ前なら、玉と金が守っています。", sfen: "4k4/4r4/9/9/9/9/9/9/3GKG3 b P 1",
    ask: "青いマスの飛車の王手です。取れる駒がありません。\n次は「間に置く」です。飛車と玉のあいだに、駒を置いてください。持っている歩も使えます。",
    done: "置いた駒が壁になって、飛車は玉まで届きません。安い歩で止められると、損が小さくなります。" },
  { way: "flee", title: "逃げて受ける", answer: "5i5h", sfen: "4k4/9/9/9/9/9/5n3/9/3GKG3 b - 1",
    ask: "青いマスの桂の王手です。取れません。桂は駒を飛びこえるので、間にも置けません。\n残りは「逃げる」です。玉を動かしてください。",
    done: "桂がねらっていないマスへ動いたので、王手は消えました。" },
];
