// 飛車先を守る短い対局の画面。ui は app.mjs の部品
import { foeMove, judge, LIMIT, retryFrom, took } from "./file8.mjs";
import { createRound } from "./round.mjs";
import { legalMoves, positionFrom } from "./rules.mjs";
import { describe } from "./teach.mjs";

const NO_ASSIST = { attacks: false, threatened: false };

export function createFile8(ui) {
  const { h, btn, home, table } = ui;

  function begin() {
    const round = createRound("file8", ui.keepQuiz);
    const t = table("quiz", home);
    let losses = 0;
    round.pose({});
    const done = () => ui.quizDone(round.result(), home, [btn("もう一度", begin)]);
    const view = (moves, more = {}) => t.show({ pos: positionFrom(moves), canMove: false, assist: NO_ASSIST, lastMove: moves.at(-1), arrow: true, ...more });

    // 自分の番。相手の手は決まりで返すので、すぐ次の番になる
    function turn(moves, title, text, marks) {
      t.say(title, `あと${LIMIT - moves.length / 2}手、8筋を守る`);
      t.talk(text);
      view(moves, { canMove: true, marks });
      t.buttons();
      t.ask((usi) => {
        let line = [...moves, usi], result = judge(line);
        if (result) return over(line, result);
        const theirs = foeMove(line), said = describe(positionFrom(line), theirs);
        line = [...line, theirs];
        result = judge(line);
        if (result) return over(line, result);
        turn(line, "あなたの番です", said);
      });
    }

    function over(moves, { winner, kind, square }) {
      const won = winner === "black", said = describe(positionFrom(moves.slice(0, -1)), moves.at(-1));
      if (won) {
        round.solved();
        t.say("あなたの勝ちです");
        t.talk(`${kind === "held" ? "8筋を守り切りました。" : "相手の玉を詰ますなどして、勝ちました。"}\n相手の歩が8六へ来たら、取ります。角を7七か、金を7八に置いておくと、取ったあとも守れます。`);
        view(moves);
        return t.buttons(btn("おわる", done, "main"));
      }
      losses++;
      round.miss({ kind: winner === "white" ? kind : "draw", moves });
      const why = kind !== "broken" ? "" : legalMoves(positionFrom(moves)).some((usi) => usi.slice(2, 4) === square) ? "取り返しても、そのあと駒を損します。" : "この駒を取り返せる駒がありません。";
      t.say(winner === "white" ? "相手の勝ちです" : "引き分けです", kind === "broken" ? `${square[0] === "8" ? "8筋" : "左側"}を破られました` : undefined);
      t.talk(`${said}\n${why}`);
      view(moves, square ? { marks: { [square]: "missed" } } : {});
      // 直前の盤がもう守れないこともあるので、2回負けたら始めからも選べる
      t.buttons(btn("おわる", done), ...(losses > 1 ? [btn("始めから", () => again([]))] : []), btn("指し直す", () => again(moves), "main"));
    }

    function again(lost) {
      const moves = retryFrom(lost);
      let text = "始めから指し直します。";
      if (moves.length > 0) {
        text = took(lost) ? "相手の歩が8六へ来る前の盤です。\nさっきは、取ったあとの赤いマスを守る駒が足りませんでした。"
          : "相手の歩が8六へ来る前の盤です。\nさっきは、来た歩を取らず、赤いマスのあたりに入られました。";
        }
      if (losses > 1) text += "\n角を7七へ上がる（先に7六歩）か、金を7八へ置きます。歩が来たら、取ります。";
      turn(moves, "指し直し", text, moves.length > 0 ? { [judge(lost).square ?? "8g"]: "missed" } : undefined);
    }

    turn([], "飛車先を守る", `相手は、飛車の前の歩（赤いマス）を進めて、8筋を破りに来ます。\n${LIMIT}手の間、自分の陣の左側（7〜9筋の下の3段）を破られなければ勝ちです。`, { "8c": "missed", "8b": "missed" });
  }
  return { begin };
}
