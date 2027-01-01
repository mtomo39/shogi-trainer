// 王手の受けを選ぶ練習の画面。選んだ受けのあと、相手の次の手を自分でさがし、だめな受けと助かる受けを盤でくらべる。
// ui は app.mjs の部品、basics は3つの受け方のおさらい
import { REPLY_COUNT, REPLY_NODES } from "./config.mjs";
import { checkers, kingUsi } from "./escape.mjs";
import { REPLIES } from "./king-boards.mjs";
import { gradeReplies, ownReplies, unpack, verdict, whyBad } from "./reply.mjs";
import { createRound } from "./round.mjs";
import { legalMoves, positionFrom } from "./rules.mjs";
import { describe } from "./teach.mjs";
import { askNext } from "./threat-view.mjs";

const NO_ASSIST = { attacks: false, threatened: false };

export function createReply(ui, basics) {
  const { h, btn, engine, home, table, playSteps } = ui;

  function begin() {
    const round = createRound("reply", ui.keepQuiz), used = new Set(), misses = [];
    let level = 2, posed = 0;

    function over() {
      const detail = h("div", { className: "card" }, h("b", {}, "先生の見立て"), ...verdict(misses).map((s) => h("p", {}, s)));
      ui.quizDone(round.result(), home, [btn("もう一度", begin), btn("3つの受け方のおさらい", basics)], { detail });
    }

    function pick() {
      const rest = REPLIES.filter((b) => !used.has(b)), near = rest.filter((b) => b.level === level);
      const from = near.length > 0 ? near : rest, board = from[Math.floor(Math.random() * from.length)];
      used.add(board);
      return unpack(board);
    }

    // 3手で詰まされる盤から始め、できれば上げ、まちがえたら下げる。最後の1問は、自分の対局でまちがえた盤。答えはその場で調べる
    async function own(t) {
      const list = ownReplies(ui.state().games).map((q) => [Math.random(), q]).sort(([a], [b]) => a - b).map(([, q]) => q); // 毎回ちがう盤にする
      if (list.length === 0) return null;
      t.say("あなたの対局の盤を調べています", "少し待ってください");
      for (const { moves, move } of list) {
        const { lines } = await engine.search(moves, { nodes: REPLY_NODES, multipv: legalMoves(positionFrom(moves)).length });
        if (!ui.isCurrent(t.id)) return null;
        const g = gradeReplies(moves, lines);
        if (g && !g.ok.includes(move) && g.ok.length > 0) return { ...g, moves, own: true };
      }
      return null;
    }

    async function next() {
      if (posed === REPLY_COUNT) return over();
      const t = table("quiz", home);
      let board = null;
      if (posed === REPLY_COUNT - 1) {
        try { board = await own(t); } catch { board = null; } // 調べられなければ、用意した盤を出す
        if (!ui.isCurrent(t.id)) return;
      }
      posed++;
      pose(t, board ?? pick());
    }

    function pose(t, { moves, ok, bad, weak, own: mine, level: hard }) {
      const pos = positionFrom(moves), count = legalMoves(pos).length;
      let missed = 0;
      round.pose({ moves });
      t.side.textContent = `${posed} / ${REPLY_COUNT}`;
      const go = btn("次の盤へ", next, "main"), last = btn("おわり", next, "main"), forward = () => (posed < REPLY_COUNT ? go : last);

      function ask() {
        t.say("どれで受ける？", mine ? "あなたの対局の盤です" : `むずかしさ ${hard} / 3`);
        t.talk(`王手です。受け方は${count}通りありますが、良い受けは${ok.length}通りだけです。\n${mine ? "この盤では、前に受け方を選びまちがえました。\n" : ""}1つ選んだら、「指す」の前に、相手の次の手をさがしましょう。`);
        t.show({ pos, canMove: true, assist: NO_ASSIST, lastMove: moves.at(-1), marks: { [kingUsi(pos)]: "missed", ...Object.fromEntries(checkers(pos).map((s) => [s, "asked"])) } });
        t.ask(answer, missed > 0 ? btn("答えを見る", () => good(ok[0], "良い受けの1つです")) : btn("受け方は3つ", basics));
      }
      function answer(usi) {
        if (ok.includes(usi)) {
          if (missed === 0) level = Math.min(3, level + 1);
          return good(usi, "受けられました");
        }
        const found = bad[usi] ?? weak[usi];
        if (missed++ === 0) level = Math.max(1, level - 1);
        const miss = round.miss({ usi, kind: found.kind, drop: found.line[0]?.[1] === "*", seen: false });
        misses.push(miss);
        const retry = [btn("答えを見る", () => good(ok[0], "良い受けの1つです")), btn("もう一度考える", ask, "main")];
        const why = () => playSteps(t, moves, { title: found.kind === "mated" ? "この受けは、詰まされます" : "この受けは、損です", steps: whyBad(moves, usi, found) }, null, retry);
        if (found.kind !== "mated") return why();
        const next = positionFrom([...moves, usi]);
        askNext(t, btn, { pos: next, lastMove: usi, line: found.line, text: `${describe(pos, usi)}\nでも、この受けだと、相手に${found.line.length}手で詰まされます。` },
          (seen) => { miss.seen = seen; why(); });
      }
      function good(usi, title) {
        const wrong = Object.keys(bad).sort((a, b) => (bad[b].kind === "mated") - (bad[a].kind === "mated"))[0];
        round.solved();
        t.say(title, "大きく悪くならない受けです");
        t.talk(`${describe(pos, usi)}\n${ok.length > 1 ? `良い受けは、全部で${ok.length}通りありました。` : "良い受けは、これだけでした。"}`);
        t.show({ pos: positionFrom([...moves, usi]), canMove: false, assist: NO_ASSIST, lastMove: usi });
        t.buttons(...(wrong ? [btn("くらべる", () => compare(wrong))] : []), forward());
      }
      function compare(usi) {
        playSteps(t, moves, { title: "もし、こう受けていたら", steps: [{ moves: [...moves, usi], text: describe(pos, usi, false) }, ...whyBad(moves, usi, bad[usi])] }, null, [forward()]);
      }
      ask();
    }
    next();
  }
  return { begin };
}
