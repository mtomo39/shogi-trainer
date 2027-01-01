// やさしい5手詰の画面。最後まで指させてから、詰んだかと、どの手でまちがえたかを見せる。ui は app.mjs の部品
import { squareName } from "./board.mjs";
import { kingUsi } from "./escape.mjs";
import { createRound } from "./round.mjs";
import { legalMoves } from "./rules.mjs";
import { describe, NAMES } from "./teach.mjs";
import { after, boardOf, canCheck, createDeck, judge, TSUME_LEVELS, tsumeVerdict } from "./tsume.mjs";
import { tsumeStep } from "./understand.mjs";

const NO_ASSIST = { attacks: false, threatened: false };

export function createTsume(ui) {
  const { h, btn, head, show, home, table } = ui, draw = createDeck();

  function choose() {
    const step = Math.min(tsumeStep(ui.state().quizzes), Object.keys(TSUME_LEVELS).length); // 前の結果から、すすめるむずかしさ
    show("coach", head("やさしい5手詰"),
      h("p", {}, "あなたが王手、相手が受ける、をくり返して、あなたの3回目の王手で詰ませます。合っているかは、最後まで指してからわかります。指す前に、詰みまで頭の中で読んでみましょう。"),
      h("p", {}, "盤にない駒は、全部、相手の持ち駒です。1回5問です。"),
      ...Object.entries(TSUME_LEVELS).map(([level, name]) => btn(name, () => begin(Number(level)), Number(level) === step ? "main" : "")));
  }

  function begin(level) {
    const list = draw(level), round = createRound("tsume", ui.keepQuiz, { level }), missed = [];
    let helped = false;

    function over() {
      const detail = h("div", { className: "card" }, h("b", {}, "先生の見立て"), ...tsumeVerdict(missed, helped).map((s) => h("p", {}, s)));
      ui.quizDone(round.result(), home, [btn("次の5問", () => begin(level), "main"), btn("むずかしさを選ぶ", choose)], { detail });
    }

    function pose(index) {
      const q = list[index], answer = q.line.split(" "), start = boardOf(q), t = table("quiz", home);
      let clean = true;
      round.pose({ sfen: q.sfen });
      t.side.textContent = `${index + 1} / ${list.length}`;
      const finish = () => { round.solved(); return index < list.length - 1 ? btn("次の問題へ", () => pose(index + 1), "main") : btn("おわり", over, "main"); };
      const king = (pos) => ({ [kingUsi({ board: pos.board, color: "white" })]: "asked" });
      const view = (pos, more = {}) => t.show({ pos, canMove: false, assist: NO_ASSIST, marks: king(pos), ...more });

      // pos で ply + 1 手目を指させる。合っているかは最後まで言わない。miss は最初にまちがえた手、told は相手の受けの説明
      function ask(pos, ply, { miss = null, told = "", lastMove, hinted = false, note = "" } = {}) {
        t.say(ply === 0 ? "5手で詰ませてください" : ply === 2 ? "次の王手をさがしてください" : "最後の王手です", `${ply + 1}手目`);
        t.talk(note || (hinted ? hint(pos, answer[0]) : ply === 0 ? "青い玉の逃げられるマスを、先に数えましょう。\n次に、王手できる手を全部さがします。取られてもよい王手もあります。" : `${told}\n詰むかどうかは、最後にわかります。`));
        view(pos, { canMove: true, lastMove, marks: { ...king(pos), ...(hinted && answer[0][1] !== "*" ? { [answer[0].slice(0, 2)]: "hit" } : {}) } });
        const again = (more) => ask(pos, ply, { miss, told, lastMove, hinted, ...more });
        t.ask((usi) => {
          const { ok, why, save } = judge(pos, usi, { q, ply }), next = after(pos, usi);
          // 指せない手は、正解かどうかとは別なので、その場で知らせる
          if (why === "quiet") return again({ note: "その手は、王手ではありません。\n詰将棋では、必ず王手をします。王手になる手を選んでください。" });
          if (why === "pawn") return again({ note: "その手は、反則です。\n持ち駒の歩を打って、その場で詰ませることはできません。ほかの王手を選んでください。" });
          const wrong = miss ?? (ok ? null : { pos, usi, save, ply }), replies = legalMoves(next);
          if (replies.length === 0) return won(pos, usi);
          const reply = save ?? (ply === 0 ? answer[1] : ply === 2 && usi === answer[2] && replies.includes(answer[3]) ? answer[3] : replies[0]), at = after(next, reply);
          if (ply === 4 || !canCheck(at)) return failed(at, reply, wrong, ply);
          ask(at, ply + 2, { miss: wrong, told: describe(next, reply), lastMove: reply });
        }, ply === 0 && (hinted ? btn("答えを見る", () => reveal(0)) : btn("ヒント", () => { clean = false; helped = true; round.helped(); again({ hinted: true }); })));
      }
      const hint = (pos, usi) => (usi[1] === "*" ? `持ち駒の${NAMES[pos.createMoveByUSI(usi).pieceType]}を使います。どこに打つと、玉の逃げ道がへりますか？`
        : `緑の、${squareName(usi)}の${NAMES[pos.createMoveByUSI(usi).pieceType]}を使います。どこへ動かすと、王手になりますか？`);

      // 詰まなかったとき。終わりの盤を見せてから、最初にまちがえた手へ戻る
      function failed(at, reply, miss, ply) {
        clean = false;
        missed.push(miss.ply);
        round.miss({ ply: miss.ply, usi: miss.usi });
        if (miss.ply === ply) return review(miss);
        t.say("詰みませんでした", `${ply + 1}手目まで指しました`);
        t.talk(`相手は、${ply === 4 ? "3回の王手を、全部のがれました。" : "王手をのがれました。もう、王手できる手がありません。"}\nどの手がまちがいだったかを、盤で見ます。`);
        view(at, { lastMove: reply, arrow: true });
        t.buttons(btn("まちがえた手を見る", () => review(miss), "main"));
      }
      function review({ pos, usi, save, ply }) {
        const next = after(pos, usi);
        t.say("詰みませんでした", `まちがえたのは${ply + 1}手目です`);
        t.talk(`${ply > 0 ? `${ply - 1}手目までは、合っていました。\n` : ""}${describe(pos, usi)}\n${describe(next, save)}\nこう受けられると、${ply === 4 ? "まだ詰んでいません。" : `残り${3 - ply}手では詰みません。`}`);
        view(after(next, save), { lastMove: save, arrow: true });
        t.buttons(btn("答えを見る", () => reveal(0)), btn("もう一度解く", () => ask(start, 0), "main"));
      }
      function won(pos, usi) {
        const at = after(pos, usi), [first, reply] = answer;
        t.say("詰みました", clean ? "まちがえずに、できました" : "");
        t.talk(`${describe(pos, usi)}\n相手の玉は、どこへ逃げても取られます。${first.slice(2, 4) === reply.slice(2, 4) ? "\nこの問題の1手目は、わざと取らせる王手でした。" : ""}`);
        view(at, { lastMove: usi });
        t.buttons(finish());
      }
      function reveal(i) {
        const boards = [start];
        for (const usi of answer) boards.push(after(boards.at(-1), usi));
        t.say("答え", `${i + 1} / ${answer.length}手目`);
        t.talk(`${describe(boards[i], answer[i])}${i === answer.length - 1 ? "\nこれで、玉はどこへ逃げても取られます。詰みです。" : ""}`);
        view(boards[i + 1], { lastMove: answer[i], arrow: true });
        t.buttons(...(i > 0 ? [btn("戻る", () => reveal(i - 1))] : []), i < answer.length - 1 ? btn("次へ", () => reveal(i + 1), "main") : finish());
      }
      ask(start, 0);
    }
    pose(0);
  }
  return { choose };
}
