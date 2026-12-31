// 対局中に、何をすればよいかわからなくなった所を見つけ、考える順番にもどす説明を作る
import { STUCK_REST, STUCK_SPAN } from "./config.mjs";
import { fits, guideFollow, ORDER, tellFollow } from "./follow.mjs";
import { positionFrom, takeable } from "./rules.mjs";
import { paint } from "./tactic.mjs";
import { describe, explain } from "./teach.mjs";

// 理由を一言で言えない評価落ちを、続けて指したか。ply は今の手。stop は止めるときだけ、その手たち
export function noteSlip({ plies = [], rest = 0 }, ply) {
  if (ply < rest) return { plies, rest, stop: null };
  const near = [...plies.filter((p) => ply - p < STUCK_SPAN * 2), ply];
  return near.length > 1 ? { plies: [], rest: ply + STUCK_REST * 2, stop: near } : { plies: near, rest, stop: null };
}

const REDO = "「指し直す」を押すと、この対局はレベルに数えません。";

// moves は今の手を指す直前まで。found は今の手を調べた答え（spotSlip）、lines はその局面の候補で、良い順
export function explainStuck(moves, found, lines, plies) {
  const pos = positionFrom(moves), usi = found.move, { goal, move } = guideFollow(moves, lines.filter((l) => l.pv[0] !== usi));
  const { ask, why, squares } = tellFollow(pos, goal, move);
  const steps = [
    { moves: [...moves, usi], text: `${plies.map((p) => `${p + 1}手目`).join("と")}は、どちらも、もっと良い手がありました。\n次に何をするか、わからなくなっていませんか？` },
    { moves, marks: {}, text: `1手もどしました。迷ったら、上から順に見ます。\n${ORDER}` }];
  // 見る所に当てはまらないときは、今の手がよくない理由を、振り返りと同じ形で話す
  const reason = goal === "other" ? explain(moves, found) : {};
  if (goal === "other") steps.push({ moves, marks: {}, text: `${ask}\n今すぐできる攻めは、ありません。\nこういうときは、損をしない手を選びます。今の手は、どうだったでしょう。` },
    ...reason.steps.slice(1).filter((s) => !s.answer), { moves, marks: {}, text: `ここから、もう一度考えてみましょう。\n${REDO}` });
  else {
    const met = goal === "defend" ? takeable(positionFrom([...moves, usi])).length === 0 : fits(pos, goal, usi); // 見る所は合っていた
    steps.push({ moves, marks: paint(squares, ["guard", "defend", "mate"].includes(goal) ? "missed" : "hit"), text: `最初に当てはまるのは、これです。\n${ask}\n${why}` },
      // かわりの手は言わない。指し直すときに、自分でさがす
      { moves, marks: {}, text: `${met ? "あなたの手も、これに合っています。\nでも、もっと良い手がありました。" : "これに合う手を、さがしてみましょう。\nわからなければ、「ヒント」を押せます。"}\n${REDO}` });
  }
  return { goal, vague: Boolean(reason.vague), title: "考える順番にもどろう", steps };
}
