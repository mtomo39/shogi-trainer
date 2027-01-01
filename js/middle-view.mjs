// 中盤の練習の画面。1つの盤で、有利か不利か、今すること、指す手の順に答える。ui は app.mjs の部品
import { reviewMove } from "./analyze.mjs";
import { MIDDLE_COUNT, MIDDLE_TRIES } from "./config.mjs";
import { ACTIONS, pickBoards, planMiddle, SIDES, tellAction, tellFacts, tellSide, usable } from "./middle.mjs";
import { createRound } from "./round.mjs";
import { positionFrom } from "./rules.mjs";
import { paint, SEARCH } from "./tactic.mjs";
import { describe, explain } from "./teach.mjs";

export function createMiddle(ui) {
  const { btn, engine, home, table, playSteps, whatIf } = ui;

  function begin() {
    const boards = pickBoards(ui.state().games), round = createRound("middle", ui.keepQuiz);
    let posed = 0, tries = 0;

    const over = () => ui.quizDone(round.result(), home, [btn("もう一度", begin)]);

    // 答えをはっきり言える盤が見つかるまで、順に調べる
    async function next() {
      const t = table("quiz", home);
      t.say("盤を選んでいます", "少し待ってください");
      while (posed < MIDDLE_COUNT && boards.length > 0 && tries < MIDDLE_TRIES) {
        const [board] = boards;
        let plan;
        try {
          plan = planMiddle(board.moves, (await engine.search(board.moves, SEARCH)).lines);
          // 一度の探索では、すすめる手が悪いこともある。もう一度調べて、悪ければ出さない
          if (plan && (await reviewMove([...board.moves, plan.ways[0].move], engine)).bad) plan = null;
        } catch {
          if (ui.isCurrent(t.id)) t.engineFailed(next);
          return;
        }
        if (!ui.isCurrent(t.id)) return;
        boards.shift();
        tries++;
        if (plan) { posed++; return pose(t, board, plan); }
      }
      if (posed > 0) return over();
      t.say("問題にできる盤がありません");
      t.talk("今の記録には、答えをはっきり言える中盤の盤がありませんでした。もう1局指すと、ふえることがあります。");
      t.buttons(btn("ホームへ", home, "main"));
    }

    function pose(t, { moves, side, seen }, plan) {
      const pos = positionFrom(moves), marks = { ...paint(seen.mine, "hit"), ...paint(seen.theirs, "missed") };
      round.pose({ moves });
      t.side.textContent = `${posed}問目`;
      const view = (more = {}) => t.show({ pos, canMove: false, assist: { attacks: false, threatened: false }, lastMove: moves.at(-1), ...more });
      const answer = (title, sub, text, more, ...buttons) => { t.say(title, sub); t.talk(text); view(more); t.buttons(...buttons); };
      const retry = (ask) => btn("もう一度考える", ask, "main");

      function askSide() {
        answer("今は、有利？ 不利？", "1 どちらが勝ちやすいか", "あなたの対局の盤です。あなたの番です。\n取った駒と、玉へ向かう駒の数をくらべます。\n互角は、同じくらい、ということです。", {},
          ...Object.entries(SIDES).map(([id, name]) => btn(name, () => judgeSide(id))));
      }
      function judgeSide(picked) {
        if (picked !== side) round.miss({ step: "side", answer: side, picked });
        if (picked !== side) return answer("もう一度、くらべてみましょう", "1 どちらが勝ちやすいか", tellFacts(seen), { marks }, retry(askSide));
        answer(`${SIDES[side]}です`, "緑はあなた、赤は相手の、玉へ向かう駒", `${tellFacts(seen).split("\n")[0]}\n玉へ向かう駒は、あなた${seen.mine.length}枚、相手${seen.theirs.length}枚です。\n${tellSide(side)}`, { marks }, btn("次へ", askAction, "main"));
      }
      function askAction() {
        answer("今、することは？", "2 いちばん急ぐこと", "左のボタンから順に、当てはまるかを見ます。\n最初に当てはまったことが、今することです。", {},
          ...Object.entries(ACTIONS).map(([id, name]) => btn(name, () => judgeAction(id))));
      }
      function judgeAction(picked) {
        const way = plan.ways.find((w) => w.action === picked), text = tellAction(moves, plan, picked);
        if (!way) round.miss({ step: "action", answer: plan.ways[0].action, picked });
        if (!way) return answer("今は、それではありません", "2 いちばん急ぐこと", text, {}, retry(askAction));
        const mark = { attack: {}, take: paint(way.squares, "hit") }[picked] ?? paint(way.squares, "missed");
        answer("そのとおりです", "2 いちばん急ぐこと", text, { marks: mark }, btn("手を考える", () => askMove(way), "main"));
      }
      function askMove(way, ...more) {
        t.say("では、どの手？", `3 ${ACTIONS[way.action].replace("\n", "")}手`);
        t.talk(`「${ACTIONS[way.action].replace("\n", "")}」手を、盤で指してください。\n指す前に、その駒が取られないかも見ます。`);
        view({ canMove: true });
        t.ask((usi) => judgeMove(way, usi), ...more);
      }
      async function judgeMove(way, usi) {
        t.say("調べています", "少し待ってください");
        t.show({ pos: positionFrom([...moves, usi]), canMove: false, assist: { attacks: false, threatened: false }, lastMove: usi });
        t.buttons();
        let found = null;
        try {
          if (usi !== plan.ways[0].move) found = await reviewMove([...moves, usi], engine);
        } catch {
          if (ui.isCurrent(t.id)) t.engineFailed(() => judgeMove(way, usi));
          return;
        }
        if (!ui.isCurrent(t.id)) return;
        const go = btn("次の盤へ", next, "main");
        if (found?.bad) round.miss({ step: "move", action: way.action, usi });
        if (found?.bad) {
          const again = () => askMove(way, btn("次の盤へ", next));
          // 相手の手がないときや、詰みを逃したときは、ためす手がないので説明する
          if (found.line.length > 0 && found.kind !== "missedMate") return whatIf(t, moves, found, () => [], { retry: again, title: "不正解" });
          return playSteps(t, moves, explain(moves, found), null, [btn("次の盤へ", next), retry(again)]);
        }
        round.solved();
        t.say("良い手です", "駒の損も、大きな危険もありません");
        t.talk(`${describe(pos, usi)}${usi === way.move ? "" : `\nほかに、こう指すこともできました。\n${describe(pos, way.move, false)}`}`);
        t.buttons(go);
      }
      askSide();
    }
    next();
  }
  return { begin, any: () => usable(ui.state().games).length > 0 };
}
