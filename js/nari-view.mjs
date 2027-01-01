// 成り駒将棋の画面。ui は app.mjs の部品
import { CANDIDATES, OPPONENT_NODES } from "./config.mjs";
import { squareName } from "./board.mjs";
import { judgeLevel } from "./level.mjs";
import { foeMove, judge, openings, pinned, retryFrom } from "./nari.mjs";
import { createRound } from "./round.mjs";
import { passed, positionFrom } from "./rules.mjs";
import { describe } from "./teach.mjs";

const NO_ASSIST = { attacks: false, threatened: false };
const CAMP = Object.fromEntries([..."987654321"].flatMap((f) => [..."abc"].map((r) => [f + r, "hit"])));

export function createNari(ui) {
  const { h, btn, engine, home, table } = ui;

  function begin() {
    const round = createRound("nari", ui.keepQuiz), level = judgeLevel(ui.state().games).level;
    const t = table("quiz", home);
    round.pose({});
    const done = () => ui.quizDone(round.result(), home, [btn("もう一度", begin)]);
    const view = (moves, more = {}) => t.show({ pos: positionFrom(moves), canMove: false, assist: NO_ASSIST, lastMove: moves.at(-1), arrow: true, ...more });

    // 自分の番
    function turn(moves, title, text, marks) {
      t.say(title, "取られない成り駒を、先に作る");
      t.talk(text);
      view(moves, { canMove: true, marks });
      t.buttons();
      t.ask((usi) => {
        const line = [...moves, usi], result = judge(line);
        if (result) return over(line, result);
        reply(line);
      });
    }

    async function reply(moves) {
      t.say("相手が考えています");
      t.talk("");
      view(moves);
      t.buttons();
      let usi;
      try {
        const { lines } = await engine.search(moves, { nodes: OPPONENT_NODES, multipv: CANDIDATES });
        usi = foeMove(positionFrom(moves), lines, level);
      } catch { if (ui.isCurrent(t.id)) t.engineFailed(() => reply(moves)); return; }
      if (!ui.isCurrent(t.id)) return;
      const line = [...moves, usi], result = judge(line), said = describe(positionFrom(moves), usi);
      if (result) return over(line, result);
      const taken = moves.at(-1).endsWith("+") && usi.slice(2, 4) === moves.at(-1).slice(2, 4);
      const threat = usi.endsWith("+");
      turn(line, threat ? "相手が成りました" : "あなたの番です",
        threat ? `${said}\n赤い駒を、今すぐ取らないと負けです。`
          : taken ? `${said}\n成った駒は、取られました。成る前に、そのマスへ来られる相手の駒を見ます。` : said,
        threat ? { [usi.slice(2, 4)]: "missed" } : undefined);
    }

    function over(moves, { winner, square, kind }) {
      const won = winner === "black", lost = winner === "white";
      if (won) round.solved();
      else round.miss({ kind: lost ? kind : "draw", moves });
      t.say(won ? "あなたの勝ちです" : lost ? "相手の勝ちです" : "引き分けです");
      const why = kind === "ignored" ? (won ? "相手は、成った駒を取りませんでした。" : "相手の成り駒を、取りませんでした。")
        : kind === "safe" ? (pinned(positionFrom(moves), square) ? "この成り駒を取ると、玉が取られるので、取れません。" : `この成り駒へ行ける、${won ? "相手" : "あなた"}の駒はありません。`)
        : kind === "mate" ? "玉が詰みました。" : "勝負がつきませんでした。";
      t.talk(`${describe(positionFrom(moves.slice(0, -1)), moves.at(-1))}\n${why}`);
      view(moves, square ? { marks: { [square]: won ? "hit" : "missed" } } : {});
      // 取らなかったときは自分の手の前、ほかは相手の手のさらに前へもどす
      t.buttons(...(lost ? [btn("おわる", done), btn("前の盤から\n指し直す", () => again(moves.slice(0, kind === "ignored" ? -1 : -2), kind, square), "main")]
        : [btn("おわる", done, "main")]));
    }

    function again(before, kind, square) {
      const moves = retryFrom(before), far = moves.length < before.length, pos = positionFrom(moves);
      const marks = {};
      let text = "ちがう手を指します。";
      if (far) text = "さっきの盤では、もう防げませんでした。\nもっと前から指し直します。";
      else if (kind === "ignored") {
        marks[moves.at(-1).slice(2, 4)] = "missed";
        text = "相手の成り駒を、取れる手をさがします。";
      } else if (kind === "safe") {
        for (const s of [square, ...openings(passed(pos)).map((usi) => usi.slice(2, 4))]) marks[s] = "missed";
        text = `さっきは${squareName(square)}で成られました。\n赤いマスに成られないように指します。`;
      }
      turn(moves, "指し直し", text, marks);
    }

    turn([], "成り駒将棋", "緑の3段へ入るか、そこから動くと成れます。\n成った駒が、すぐ取られなければ勝ちです。\n相手に先に作られたら、負けです。", CAMP);
  }
  return { begin };
}
