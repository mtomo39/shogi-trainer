import assert from "node:assert/strict";
import test from "node:test";
import { exchange, legalMoves, positionFrom } from "../js/rules.mjs";
import { gradeSave, rescued, target, unpack, verdict, way } from "../js/save.mjs";
import { SAVES } from "../js/save-boards.mjs";
import { LOSS_MIN, LOSS_PLIES, SAVE_LINES } from "../js/config.mjs";

test("次に取られる自分の駒をさがす。なければ null", () => {
  assert.equal(target(positionFrom([])), null);
  assert.equal(target(positionFrom("7g7f 3c3d 6i7h 2b8h+".split(" "))), "8i"); // 馬が8九の桂をねらう
});

const HIT = SAVES[0].moves.split(" ");
const TOKIN = "1g1f 8c8d 9g9f 4a3b 2g2f 3c3d 1f1e 7a6b 6i7h 9c9d 5i4h 7c7d 7g7f 6a5b 8h7g 4c4d 6g6f 3a4b 4i5h 8b7b 7i6h 6c6d 6h5i 4d4e 6f6e 2a3c 1i1f 6d6e 5h6h 5a4a 2f2e 6b7c 7f7e 7d7e 1e1d 7c7d 1d1c+ 1a1c 7g5e 1c1f 5e9a+ 8a7c L*6d 4b4c 5i5h P*1g 7h7i 4a4b 9a8a 1g1h+ 8a7b 1h2h".split(" ");

test("助かる手と、その助け方の名前", () => {
  const pos = positionFrom(HIT), square = target(pos);
  const saves = legalMoves(pos).filter((m) => rescued(pos, m, square));
  assert.ok(saves.length > 0 && saves.length < legalMoves(pos).length);
  for (const m of saves) assert.ok([null, "逃げる", "取る", "間に置く", "味方で守る"].includes(way(pos, m, square)), m);
  // 3九の銀で2八のと金を取る手は、逃げる手ではなく、取る手。4一に飛車を打つ王手は、助ける手ではない
  const tokin = positionFrom(TOKIN);
  assert.equal(target(tokin), "3i");
  assert.equal(way(tokin, "3i2h", "3i"), "取る");
  assert.equal(way(tokin, "R*4a", "3i"), null);
});

test("良い手が候補の全部を占める盤と、いちばん良い手が駒を助けない盤は、出さない", () => {
  const pos = positionFrom(HIT), square = target(pos), legal = legalMoves(pos);
  const saves = legal.filter((m) => way(pos, m, square)), idle = legal.find((m) => !rescued(pos, m, square));
  const line = (usi, cp) => ({ score: { cp }, pv: [usi] });
  const spread = (first) => [line(first, 0), ...legal.filter((m) => m !== first).slice(0, SAVE_LINES - 1).map((m) => line(m, -900))];
  assert.equal(gradeSave(HIT, legal.slice(0, SAVE_LINES).map((m) => line(m, 0))), null);
  assert.equal(gradeSave(HIT, spread(idle)), null);
  assert.deepEqual(gradeSave(HIT, spread(saves[0])), { square, ok: [saves[0]] });
});

test("用意した盤は、良い手で駒が助かるか受けられ、引っかかる手は駒を損する", () => {
  assert.ok(SAVES.length >= 12);
  for (const board of SAVES) {
    const { moves, square, ok, trap, line } = unpack(board), pos = positionFrom(moves), legal = legalMoves(pos);
    assert.equal(target(pos), square, board.moves);
    assert.ok(ok.length >= 1 && ok.every((m) => legal.includes(m)) && way(pos, ok[0], square), board.moves);
    assert.ok(legal.includes(trap) && !ok.includes(trap) && way(pos, trap, square), board.moves);
    assert.ok(exchange(moves, [trap, ...line], 1 + LOSS_PLIES).loss >= LOSS_MIN, board.moves);
  }
});

test("見立ては、多かった助け方を言う", () => {
  assert.match(verdict([])[0], /5つとも/);
  assert.match(verdict([{ way: "逃げる", saves: true, seen: false }, { way: "逃げる", saves: true, seen: true }]).join(""), /逃げる手.*2回/);
  // 訊いていなければ、相手の手を見つけたかは言わない。駒が助かる手を「助けない手」と言わない
  const said = verdict([{ way: null, saves: true, seen: null }]).join("");
  assert.doesNotMatch(said, /相手の次の手|助けない/);
});
