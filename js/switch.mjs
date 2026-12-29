// 続けるか変えるかの見分け。銀が2六に着いた盤で、銀が次に行っても取られないマスを答える問題と、その説明
import { silverPaths } from "./bogin.mjs";
import { squareName } from "./board.mjs";
import { QUIZ_COUNT } from "./config.mjs";
import { legalMoves, pieceValue, positionFrom } from "./rules.mjs";
import { at, guards } from "./tactic.mjs";
import { HOW, NAMES } from "./teach.mjs";

// 銀が2六に着くまでの手。条件に合うことは tools/find-switch-shapes.mjs で調べた。keep は続ける、change は変える
export const SHAPES = {
  keep: [
    "2g2f 3c3d 2f2e 4c4d 6i7h 4a3b 3i3h 5c5d 3h2g 3a4b 2g2f 4b4c",
    "2g2f 8c8d 2f2e 8d8e 6i7h 4c4d 3i3h 1c1d 3h2g 4a3b 2g2f 7c7d",
    "2g2f 4a3b 2f2e 7a6b 6i7h 1c1d 3i3h 4c4d 3h2g 5c5d 2g2f 8c8d",
    "2g2f 4a3b 2f2e 6a5b 6i7h 1c1d 3i3h 3a4b 3h2g 8c8d 2g2f 7c7d",
    "2g2f 3a4b 2f2e 6a5b 6i7h 7c7d 3i3h 1c1d 3h2g 9c9d 2g2f 4a3b",
    "2g2f 5c5d 2f2e 4a3b 6i7h 5a4b 3i3h 1c1d 3h2g 7c7d 2g2f 8c8d",
    "2g2f 8c8d 2f2e 4a3b 6i7h 6a5b 3i3h 4c4d 3h2g 7c7d 2g2f 1c1d",
    "2g2f 3a4b 2f2e 6a5b 6i7h 7c7d 3i3h 4a3b 3h2g 3c3d 2g2f 8c8d",
    "2g2f 7a6b 2f2e 4a3b 6i7h 3a4b 3i3h 5c5d 3h2g 7c7d 2g2f 3c3d",
    "2g2f 5c5d 2f2e 3a4b 6i7h 6a5b 3i3h 4a3b 3h2g 9c9d 2g2f 7a6b",
    "2g2f 4c4d 2f2e 4a3b 6i7h 8c8d 3i3h 6a5b 3h2g 5c5d 2g2f 5a4b",
    "2g2f 7a6b 2f2e 4c4d 6i7h 9c9d 3i3h 6a5b 3h2g 4a3b 2g2f 7c7d",
    "2g2f 7c7d 2f2e 4a3b 6i7h 3a4b 3i3h 8c8d 3h2g 7a6b 2g2f 6a5b",
    "2g2f 9c9d 2f2e 8c8d 6i7h 7c7d 3i3h 3a4b 3h2g 4a3b 2g2f 8d8e",
  ],
  change: [
    "2g2f 4a3b 2f2e 1c1d 6i7h 5c5d 3i3h 3a4b 3h2g 3c3d 2g2f 9c9d",
    "2g2f 4a3b 2f2e 3c3d 6i7h 4c4d 3i3h 2b3c 3h2g 6a5b 2g2f 3a4b",
    "2g2f 4a3b 2f2e 4c4d 6i7h 1c1d 3i3h 3c3d 3h2g 2b3c 2g2f 8c8d",
    "2g2f 5c5d 2f2e 3c3d 6i7h 8c8d 3i3h 4a3b 3h2g 7c7d 2g2f 2b3c",
    "2g2f 3a4b 2f2e 1c1d 6i7h 6a5b 3i3h 7c7d 3h2g 3c3d 2g2f 4a3b",
    "2g2f 5a4b 2f2e 3c3d 6i7h 2b3c 3i3h 3a2b 3h2g 4a3b 2g2f 1c1d",
    "2g2f 4a3b 2f2e 3c3d 6i7h 2b3c 3i3h 5a4b 3h2g 9c9d 2g2f 5c5d",
    "2g2f 3c3d 2f2e 7a6b 6i7h 2b3c 3i3h 6a5b 3h2g 7c7d 2g2f 3a2b",
    "2g2f 5c5d 2f2e 5a4b 6i7h 6a5b 3i3h 4a3b 3h2g 1c1d 2g2f 3c3d",
    "2g2f 4a3b 2f2e 7c7d 6i7h 6a5b 3i3h 1c1d 3h2g 3c3d 2g2f 2b3c",
    "2g2f 4a3b 2f2e 3c3d 6i7h 2b3c 3i3h 1c1d 3h2g 8c8d 2g2f 7a6b",
    "2g2f 8c8d 2f2e 3c3d 6i7h 4a3b 3i3h 9c9d 3h2g 2b3c 2g2f 3a4b",
    "2g2f 3c3d 2f2e 2b3c 6i7h 4a3b 3i3h 7a6b 3h2g 4c4d 2g2f 7c7d",
    "2g2f 7a6b 2f2e 7c7d 6i7h 3c3d 3i3h 6a5b 3h2g 1c1d 2g2f 4a3b",
  ],
};

const question = (text) => { const moves = text.split(" "); return { moves, safe: silverPaths(positionFrom(moves)) }; };

// 1回分の問題。どちらかが2問、もう一方が3問
export function makeSwitch(random = Math.random) {
  const mix = (list) => list.map((x) => [random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  const n = random() < 0.5 ? 2 : 3;
  return mix([...mix(SHAPES.keep).slice(0, n), ...mix(SHAPES.change).slice(0, QUIZ_COUNT - n)]).map(question);
}

// picked は選んだマス。null なら「どちらも取られる」
export const isRight = ({ safe }, picked) => (picked === null ? safe.length === 0 : safe.includes(picked));

export const PATHS = { "2f": "asked", "1e": "dest", "3e": "dest" };

// 銀を s へ動かしてみせる。取られるなら、どの駒に取られるかも見せる
export function pathSteps(moves, s) {
  const there = [...moves, `2f${s}`], pos = positionFrom(there), name = squareName(s);
  const [from] = guards(pos, s).sort((a, b) => pieceValue(at(pos, a).type) - pieceValue(at(pos, b).type));
  if (!from) return [{ moves: there, marks: { [s]: "hit" }, text: `銀を${name}へ動かしてみます。\nここに来られる相手の駒は、1枚もありません。\nだから、銀は取られません。` }];
  const { type } = at(pos, from), taken = [...there, from + s];
  const back = legalMoves(positionFrom(taken)).some((m) => m.slice(2, 4) === s);
  return [
    { moves: there, marks: { [s]: "pick", [from]: "missed" },
      text: `銀を${name}へ動かしてみます。\n赤い駒は、相手の${squareName(from)}の${NAMES[type]}です。${NAMES[type]}は、${HOW[type]}。\nだから、銀のいるマスへ来られます。` },
    { moves: taken, marks: { [s]: "missed" },
      text: `相手の${NAMES[type]}が、銀を取りました。\n${back ? `取り返せても、銀は5点、${NAMES[type]}は${pieceValue(type)}点です。あなたの損です。` : "取り返せるあなたの駒は、ありません。銀の5点を、まるごと損します。"}` },
  ];
}

// 正解のあとの説明。「だから続ける」「だから変える」と、次の1手
export function why({ moves, safe }, picked) {
  if (safe.length === 0) return [
    { moves, marks: { "2f": "asked", "1e": "missed", "3e": "missed" }, text: "1五も3五も、行くと銀を取られます。\n銀で攻め続けると、損をする形です。" },
    { moves: [...moves, "3g3f"], marks: { "2f": "asked", "3f": "hit" }, text: "だから、変えます。\n銀は2六に置いたまま、となりの3筋の歩を進めます。\nすぐに得はしませんが、銀を損しないで攻め直せます。" },
  ];
  const s = picked ?? safe[0], other = safe.find((x) => x !== s);
  return [{ moves: [...moves, `2f${s}`], marks: { [s]: "asked", "2d": "hit" },
    text: `${squareName(s)}なら、取られません。だから、続けます。${other ? `\n${squareName(other)}へ行っても、取られません。` : ""}\n銀は次に、緑の2四へ進んで、相手の陣地をねらいます。` }];
}

const [KEEP] = SHAPES.keep.map((t) => t.split(" ")), [CHANGE] = SHAPES.change.map((t) => t.split(" "));
// 初めて解く前の説明。続ける形と変える形を1つずつ
export const INTRO = [
  { moves: KEEP, marks: PATHS, text: "青い銀が、2六まで来ました。\n次に進めるのは、丸の付いた1五か3五です。\n行っても取られないかを見て、続けるか変えるかを決めます。" },
  ...pathSteps(KEEP, "1e").map((x) => ({ ...x, text: `${x.text}\nこういうときは、銀の攻めを続けます。` })),
  { moves: CHANGE, marks: PATHS, text: "今度は、別の盤です。相手の駒の場所が違います。\n1五と3五を、1つずつ見てみましょう。" },
  ...pathSteps(CHANGE, "1e"), ...pathSteps(CHANGE, "3e"), ...why({ moves: CHANGE, safe: [] }, null),
  { moves: CHANGE, marks: PATHS, text: "どちらかへ行けるなら、続ける。\nどちらも取られるなら、変える。\n変えるのは、失敗ではありません。損をしないためです。" },
];
