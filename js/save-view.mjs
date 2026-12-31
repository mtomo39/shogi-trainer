// 駒の助け方を選ぶ練習の画面。選んだ手のあと、相手の次の手を自分でさがし、理由を盤で見る。記録には残さない。ui は app.mjs の部品
import { LOSS_MIN, LOSS_PLIES, REPLY_MATE, SAVE_COUNT, SAVE_GAMES, SAVE_LINES, SAVE_NODES } from "./config.mjs";
import { whyBad } from "./reply.mjs";
import { exchange, playable, positionFrom } from "./rules.mjs";
import { SAVES } from "./save-boards.mjs";
import { gradeSave, rescued, target, unpack, verdict, way } from "./save.mjs";
import { describe, NAMES } from "./teach.mjs";
import { Square } from "../vendor/tsshogi/square.mjs";

const NO_ASSIST = { attacks: false, threatened: false };

export function createSave(ui) {
  const { h, btn, engine, home, table, playSteps } = ui;

  function begin() {
    const startedAt = new Date().toISOString(), rest = [...SAVES], misses = [];
    let posed = 0, right = 0;

    function over() {
      const detail = h("div", { className: "card" }, h("b", {}, "先生の見立て"), ...verdict(misses).map((s) => h("p", {}, s)));
      ui.quizDone({ startedAt, topic: "save", count: posed, right }, home, [btn("もう一度", begin)], { detail, kept: false });
    }

    // 自分の対局で、駒が取られそうな盤で悪手を指した所。良い手はその場で調べ、はっきりしない盤は使わない
    async function own(t) {
      const list = ui.state().games.filter((g) => g.drops).slice(-SAVE_GAMES)
        .flatMap((g) => g.drops.filter((d) => d.line?.length).map((d) => ({ moves: g.moves.slice(0, d.ply), trap: d.move, line: d.line })))
        .filter(({ moves, trap, line }) => target(positionFrom(moves)) && exchange(moves, [trap, ...line], 1 + LOSS_PLIES).loss >= LOSS_MIN)
        .map((q) => [Math.random(), q]).sort(([a], [b]) => a - b).map(([, q]) => q); // 毎回ちがう盤にする
      if (list.length === 0) return null;
      t.say("あなたの対局の盤を調べています", "少し待ってください");
      for (const q of list.slice(0, 3)) { // iPhone で待たせすぎないように、3つまで
        const found = gradeSave(q.moves, (await engine.search(q.moves, { nodes: SAVE_NODES, multipv: SAVE_LINES })).lines);
        if (!ui.isCurrent(t.id)) return null;
        if (found && !found.ok.includes(q.trap)) return { ...q, ...found, own: true };
      }
      return null;
    }

    async function next() {
      if (posed === SAVE_COUNT) return over();
      const t = table("quiz", home);
      let board = null;
      if (posed === SAVE_COUNT - 1) {
        try { board = await own(t); } catch { board = null; } // 調べられなければ、用意した盤を出す
        if (!ui.isCurrent(t.id)) return;
      }
      posed++;
      pose(t, board ?? unpack(rest.splice(Math.floor(Math.random() * rest.length), 1)[0]));
    }

    function pose(t, { moves, square, ok, trap, line, own: mine }) {
      const pos = positionFrom(moves), name = NAMES[pos.board.at(Square.newByUSI(square)).type];
      const foes = pos.listAttackers(Square.newByUSI(square)).filter((s) => pos.board.at(s).color !== pos.color).map((s) => s.usi);
      let missed = 0;
      t.side.textContent = `${posed} / ${SAVE_COUNT}`;
      const go = btn("次の盤へ", next, "main"), last = btn("おわり", next, "main"), forward = () => (posed < SAVE_COUNT ? go : last);
      const answerButton = () => btn("答えを見る", () => good(ok[0], "良い手の1つです"));

      function ask() {
        t.say(`${name}を、どう助ける？`, mine ? "あなたの対局の盤です" : "取られない手をさがします");
        t.talk(`青い${name}を、赤い駒がねらっています。\n逃げる、取る、間に置く、味方で守る。2つ以上くらべて、1つ指しましょう。`);
        t.show({ pos, canMove: true, assist: NO_ASSIST, lastMove: moves.at(-1), marks: { ...Object.fromEntries(foes.map((s) => [s, "missed"])), [square]: "pick" } });
        t.ask(answer, missed > 0 && answerButton());
      }

      async function answer(usi) {
        if (ok.includes(usi)) {
          if (missed === 0) right++;
          return good(usi, "良い手です");
        }
        const after = [...moves, usi];
        let found = usi === trap ? { line } : null;
        if (!found) {
          t.say("調べています", "少し待ってください");
          t.buttons();
          t.show({ pos: positionFrom(after), canMove: false, assist: NO_ASSIST, lastMove: usi });
          try {
            const [{ score, pv }] = (await engine.search(after, { nodes: SAVE_NODES })).lines;
            found = { line: playable(after, pv), mate: "mate" in score && score.win && score.mate <= REPLY_MATE };
          } catch {
            if (ui.isCurrent(t.id)) t.engineFailed(() => answer(usi));
            return;
          }
          if (!ui.isCurrent(t.id)) return;
        }
        const kind = found.mate ? "mated" : exchange(moves, [usi, ...found.line], 1 + LOSS_PLIES).loss >= LOSS_MIN ? "material" : null;
        const saves = rescued(pos, usi, square), miss = { way: way(pos, usi, square), saves, seen: null }; // seen は、相手の次の手を訊かなければ null
        missed++;
        misses.push(miss);
        const retry = [answerButton(), btn("もう一度考える", ask, "main")];
        const why = () => playSteps(t, moves, { title: kind === "mated" ? "この手は、詰まされます" : kind ? "この手は、損です" : saves ? "もっと良い手があります" : `${name}は、まだ取られます`,
          steps: whyBad(moves, usi, { kind, line: found.line }) }, null, retry);
        if (kind !== "material" || !found.line[0]) return why();
        const next = positionFrom(after), goal = found.line[0].slice(2, 4);
        const view = (more) => t.show({ pos: next, canMove: false, assist: NO_ASSIST, lastMove: usi, ...more });
        t.say("相手なら、どこへ指す？", "マスを1つさわってください");
        t.talk(`${describe(pos, usi)}\n${saves ? "" : `${name}は、まだ取られる形です。\n`}でも、この手は損をします。相手の番になったつもりで、次に相手の駒が来るマスをさわりましょう。`);
        const judge = (at) => {
          miss.seen = at === goal;
          t.say(miss.seen ? "見つけました" : "ここです", "緑のマスです");
          t.talk(miss.seen ? "そのとおりです。相手の手を、自分で見つけられました。\nこの1手を、自分が指す前にさがします。" : `${describe(next, found.line[0], false)}\n動かす前に、相手がどこへ来られるかを見ます。`);
          view({ marks: { [goal]: "hit" } });
          t.buttons(btn("この先を見る", why, "main"));
        };
        view({ onTap: judge });
        t.buttons(btn("わからない", () => judge(null)));
      }

      function good(usi, title) {
        const name = way(pos, usi, square);
        t.say(title, name ? `${name}手` : "大きく悪くならない手です");
        t.talk(`${describe(pos, usi)}\n${mine ? "前にこの盤で指した手と、くらべてみましょう。" : "引っかかりやすい手と、くらべてみましょう。"}`);
        t.show({ pos: positionFrom([...moves, usi]), canMove: false, assist: NO_ASSIST, lastMove: usi });
        t.buttons(btn("くらべる", compare), forward());
      }
      function compare() {
        playSteps(t, moves, { title: mine ? "前に指した手" : "もし、こう指していたら",
          steps: [{ moves: [...moves, trap], text: describe(pos, trap, false) }, ...whyBad(moves, trap, { kind: "material", line })] }, null, [forward()]);
      }
      ask();
    }
    next();
  }
  return { begin };
}
