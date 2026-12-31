// 「もしこうなったら、どう指す？」の中身。悪かった手のあとを、自分の手は自分で選んで試す
import { LOSS_MIN } from "./config.mjs";
import { balance, exchangeGain, legalMoves, positionFrom, takeable } from "./rules.mjs";
import { captures, describe, points } from "./teach.mjs";

export const TRY_MOVES = 3; // 1回の試しで、自分が指す手の数

const chance = (pos) => Math.max(0, ...takeable(pos, 1).map((s) => exchangeGain(pos, s)));
// before の盤とくらべて、あなたが失った点。moves はあなたの番の盤までの手。次に取り返せる分は引くが、前から取れた分は取り返しに数えない
export function damage(before, moves) {
  const pos = positionFrom(moves), start = positionFrom(before);
  return (balance(start) - balance(pos)) / 2 - Math.max(0, chance(pos) - chance(start));
}

// 試しを終えるか。played は、悪かった手 before.length から今（あなたの番か、終わった盤）までの手。turns は試しで自分が指した数
export function outcome(before, played, turns) {
  const moves = [...before, ...played], pos = positionFrom(moves);
  if (legalMoves(pos).length === 0) return { kind: pos.color === "black" ? "mated" : "won" };
  if (pos.color !== "black") return null;
  const loss = damage(before, moves);
  if (turns > 0 && loss >= LOSS_MIN) return { kind: "loss", loss };
  return turns >= TRY_MOVES ? { kind: "safe" } : null;
}

// 相手の手のあと、あなたに言うこと
export function askText(before, played, turns) {
  const moves = [...before, ...played], pos = positionFrom(moves.slice(0, -1));
  return `${describe(pos, moves.at(-1))}${positionFrom(moves).checked ? "王手です。" : ""}\n${turns === 0 ? "もしこうなったら、あなたはどうしますか？" : "では、次はどうしますか？"}\n盤で、好きな手を指してみてください。`;
}

const BAD = ["mated", "loss"];
// 試した結果。tries はこれまでの結果で、最後が今回。side は、駒の損がなかったときに言う形勢
export function resultText(before, played, tries, side = "") {
  const now = tries.at(-1), { lost, got } = captures(before, played), bad = tries.filter((t) => BAD.includes(t.kind)).length;
  const say = {
    mated: "玉が、どこへ逃げても取られます。詰みです。",
    won: "相手の玉を、詰ませました。",
    loss: `取られた駒は${points(lost)}、取った駒は${points(got)}です。`,
    safe: `駒の大きな損は、しませんでした。${side}`,
  }[now.kind];
  const sum = !BAD.includes(now.kind) ? "もっと良い手が、この前の盤にありました。"
    : bad >= 2 ? `${bad}通りためして、どれも悪くなりました。\n悪いのは受け方ではなく、その前の手です。`
      : "ほかの手なら、助かるでしょうか？";
  return `${say}\n${sum}`;
}
export const resultTitle = ({ kind, loss }) => ({ mated: "こう指すと、詰まされます", won: "詰ませました", loss: `こう指すと、${loss}点の損です`, safe: "駒の損は、ふせげました" })[kind];
