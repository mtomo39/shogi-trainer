// やさしい5手詰の画面。1手ずつ指し、だめな手には、助かる受けを盤で見せる。記録には残さない。ui は app.mjs の部品
import { squareName } from "./board.mjs";
import { kingUsi } from "./escape.mjs";
import { mateIn1, legalMoves } from "./rules.mjs";
import { describe, NAMES } from "./teach.mjs";
import { after, boardOf, createDeck, judge, TSUME_LEVELS, tsumeVerdict } from "./tsume.mjs";

const NO_ASSIST = { attacks: false, threatened: false };

export function createTsume(ui) {
  const { h, btn, head, show, home, table } = ui, draw = createDeck();

  function choose() {
    show("coach", head("やさしい5手詰"),
      h("p", {}, "あなたが王手、相手が受ける、をくり返して、あなたの3回目の王手で詰ませます。1手目と相手の受けがすむと、残りは3手詰です。"),
      h("p", {}, "盤にない駒は、全部、相手の持ち駒です。1回5問です。"),
      ...Object.entries(TSUME_LEVELS).map(([level, name]) => btn(name, () => begin(Number(level)), level === "1" ? "main" : "")));
  }

  function begin(level) {
    const list = draw(level), startedAt = new Date().toISOString(), missed = [];
    let right = 0, helped = false;

    function over() {
      const detail = h("div", { className: "card" }, h("b", {}, "先生の見立て"), ...tsumeVerdict(missed, helped).map((s) => h("p", {}, s)));
      ui.quizDone({ startedAt, topic: "tsume", count: list.length, right }, home, [btn("次の5問", () => begin(level), "main"), btn("むずかしさを選ぶ", choose)], { detail, kept: false });
    }

    function pose(index) {
      const q = list[index], answer = q.line.split(" "), t = table("quiz", home);
      let clean = true;
      t.side.textContent = `${index + 1} / ${list.length}`;
      const finish = () => { if (clean) right++; return index < list.length - 1 ? btn("次の問題へ", () => pose(index + 1), "main") : btn("おわり", over, "main"); };
      const king = (pos) => ({ [kingUsi({ board: pos.board, color: "white" })]: "asked" });
      const view = (pos, more = {}) => t.show({ pos, canMove: false, assist: NO_ASSIST, marks: king(pos), ...more });

      // pos で ply + 1 手目を指させる。rest はここからの答え、told は相手の受けの説明、hinted はヒントを見たか
      function ask(pos, ply, rest, { told = "", lastMove, hinted = false } = {}) {
        t.say(ply === 0 ? "5手で詰ませてください" : ply === 2 ? "残りは3手詰です" : "次で詰みです", `${ply + 1}手目`);
        t.talk(hinted ? hint(pos, rest[0]) : ply === 0 ? "青い玉の逃げられるマスを、先に数えましょう。\n次に、王手できる手を全部さがします。取られてもよい王手もあります。"
          : `${told}\n${ply === 2 ? "玉の逃げられるマスを数え直して、次の王手をさがします。" : "どこへ逃げても取れる王手で、詰ませてください。"}`);
        view(pos, { canMove: true, lastMove, marks: { ...king(pos), ...(hinted && rest[0][1] !== "*" ? { [rest[0].slice(0, 2)]: "hit" } : {}) } });
        const again = (more) => ask(pos, ply, rest, { told, lastMove, hinted, ...more });
        t.ask((usi) => {
          const { ok, why, save } = judge(pos, usi, { q, ply });
          if (ok) return go(pos, usi, ply, rest);
          clean = false;
          missed.push(ply);
          const next = after(pos, usi);
          view(save ? after(next, save) : next, { lastMove: save ?? usi, arrow: Boolean(save) });
          t.say(why === "quiet" ? "王手ではありません" : why === "pawn" ? "それは反則です" : "その手では、詰みません", "ここを見ます");
          t.talk(`${describe(pos, usi)}\n${why === "quiet" ? "詰将棋では、必ず王手をします。王手でないと、相手は自由に指せます。"
            : why === "pawn" ? "持ち駒の歩を打って、その場で詰ませるのは反則です。" : `${describe(next, save)}\nこう受けられると、${ply === 4 ? "まだ詰んでいません。" : `残り${3 - ply}手では詰みません。`}`}`);
          t.buttons(btn("もう一度考える", () => again(), "main"));
        }, hinted ? btn("答えを見る", () => reveal(pos, rest, 0)) : btn("ヒント", () => { clean = false; helped = true; again({ hinted: true }); }));
      }
      const hint = (pos, usi) => (usi[1] === "*" ? `持ち駒の${NAMES[pos.createMoveByUSI(usi).pieceType]}を使います。どこに打つと、玉の逃げ道がへりますか？`
        : `緑の、${squareName(usi)}の${NAMES[pos.createMoveByUSI(usi).pieceType]}を使います。どこへ動かすと、王手になりますか？`);

      // 合っていた手を進め、相手が受ける。答えと同じ手なら、相手はいちばん長く逃げる
      function go(pos, usi, ply, rest) {
        const next = after(pos, usi), replies = legalMoves(next);
        if (replies.length === 0) return won(pos, usi);
        const same = usi === rest[0], reply = same ? rest[1] : replies[0], at = after(next, reply);
        ask(at, ply + 2, same ? rest.slice(2) : [mateIn1(at)], { told: `合っています。\n${describe(next, reply)}`, lastMove: reply });
      }
      function won(pos, usi) {
        const at = after(pos, usi), [first, reply] = answer;
        t.say("詰みました", clean ? "まちがえずに、できました" : "");
        t.talk(`${describe(pos, usi)}\n相手の玉は、どこへ逃げても取られます。${first.slice(2, 4) === reply.slice(2, 4) ? "\nこの問題の1手目は、わざと取らせる王手でした。" : ""}`);
        view(at, { lastMove: usi });
        t.buttons(finish());
      }
      function reveal(pos, rest, i) {
        const boards = [pos];
        for (const usi of rest) boards.push(after(boards.at(-1), usi));
        t.say("答え", `${i + 1} / ${rest.length}手目`);
        t.talk(`${describe(boards[i], rest[i])}${i === rest.length - 1 ? "\nこれで、玉はどこへ逃げても取られます。詰みです。" : ""}`);
        view(boards[i + 1], { lastMove: rest[i], arrow: true });
        t.buttons(...(i > 0 ? [btn("戻る", () => reveal(pos, rest, i - 1))] : []), i < rest.length - 1 ? btn("次へ", () => reveal(pos, rest, i + 1), "main") : finish());
      }
      ask(boardOf(q), 0, answer);
    }
    pose(0);
  }
  return { choose };
}
