import test from "node:test";
import assert from "node:assert/strict";
import { askText, damage, outcome, resultText, resultTitle, TRY_MOVES } from "../js/whatif.mjs";
import { legalMoves, positionFrom } from "../js/rules.mjs";

const split = (text) => text.split(" ").filter(Boolean);
const OPEN = split("7g7f 3c3d"), LOST = ["8h4d", "2b4d"]; // 角をただで取られた
const rows = (text) => text.split("\n").reduce((n, l) => n + Math.ceil([...l].length / 25), 0);

test("失った点は、悪かった手の前とくらべ、次に取り返せる分を引く", () => {
  assert.equal(damage(OPEN, [...OPEN, ...LOST]), 8);
  const swap = [...OPEN, "8h2b+", "3a2b"]; // 角の交換
  assert.equal(damage(OPEN, swap), 0);
  assert.equal(damage(OPEN, [...OPEN, "2g2f", "2b8h+"]), 0); // 7九の銀で取り返せる
  // 前から取れた馬がまだ残っていても、別の駒の損は消えない
  const open = split("7g7f 3c3d 2g2f 2b8h+");
  assert.equal(damage(open, [...open, "2h2g", "8h9i"]), 3);
});
test("自分が指すまでは終わらず、指したあとに損が残れば「損」", () => {
  assert.equal(outcome(OPEN, LOST, 0), null); // まず、自分で受けてもらう
  assert.equal(outcome(OPEN, [...LOST, "2g2f"], 1), null); // 相手の番
  assert.deepEqual(outcome(OPEN, [...LOST, "2g2f", "8c8d"], 1), { kind: "loss", loss: 8 });
});
test("決めた手数まで大きな損がなければ「うまく受けた」", () => {
  const calm = split("2g2f 8c8d 2f2e 8d8e 9g9f 9c9d 1g1f 1c1d");
  assert.equal(outcome(OPEN, calm.slice(0, 4), 1), null);
  assert.equal(outcome([], calm, TRY_MOVES).kind, "safe");
});
test("詰まされたら、そこで終わる", () => {
  const before = split("5g5f 4a3b 7i7h 3c3d 6i5h 2b7g 5h6h 1a1b 5i5h 8b9b 4g4f 7g8h+ 6h5g 8h7h 2h4h B*2e");
  const played = ["5h5i", "2e6i+"];
  assert.equal(legalMoves(positionFrom([...before, ...played])).length, 0);
  assert.deepEqual(outcome(before, played, 0), { kind: "mated" });
});
test("2通りためしてどれも悪ければ、悪いのはその前の手だと言う", () => {
  const played = [...LOST, "2g2f", "8c8d"], bad = { kind: "loss", loss: 8 };
  assert.match(resultText(OPEN, played, [bad]), /取られた駒は角8点、取った駒はなしです。\nほかの手なら、助かるでしょうか/);
  assert.match(resultText(OPEN, played, [bad, bad]), /2通りためして、どれも悪くなりました。\n悪いのは受け方ではなく、その前の手です/);
  assert.match(resultText(OPEN, played, [bad, { kind: "safe" }], "今は、相手が有利です。"), /駒の大きな損は、しませんでした。今は、相手が有利です/);
  assert.equal(resultTitle(bad), "こう指すと、8点の損です");
});
test("自分の手を、アプリが決めて言わない。文は4行に収まる", () => {
  const text = askText(OPEN, LOST, 0);
  assert.match(text, /^相手は、2二の角で、あなたの4四の角を取りました。\nもしこうなったら、あなたはどうしますか？/);
  assert.doesNotMatch(text, /あなたは、[1-9]/);
  assert.ok(rows(text) <= 5);
});
