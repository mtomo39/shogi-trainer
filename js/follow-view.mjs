// 成功の続きの練習の画面。ui は app.mjs の部品
import { FOLLOW_MOVES } from "./config.mjs";
import { FOLLOW, FOLLOW_LAST, followStage } from "./course.mjs";
import { fits, guideFollow, OPENING, pickStart, tellFollow, verdict } from "./follow.mjs";
import { chooseMove } from "./opponent.mjs";
import { positionFrom } from "./rules.mjs";
import { newId } from "./store.mjs";
import { paint, SEARCH } from "./tactic.mjs";
import { createWords, moveHint, moveMarks, playRun } from "./tactic-view.mjs";
import { describe } from "./teach.mjs";

const STAGES = ["1手ずつ教わる", "見る所だけを聞く", "助けなしで勝つ"];
const LEVELS = [2, 2, 3]; // 段階ごとの、相手のレベル

export function createFollow(ui) {
  const { btn, engine, home, table, today } = ui;
  const { withWords } = createWords(ui, "bogin");
  const now = () => followStage(ui.state().practices);

  // first は始まりの盤までの手。again は「もう1回」で、始めの説明を出さない
  function begin(first = pickStart(ui.state().practices), again = false, stage = Math.min(now(), FOLLOW_LAST)) {
    const before = now(), moves = [...first], from = moves.length, label = `段階${stage}`, step = stage === 1;
    const t = table("bogin", home);
    ui.state().firstUsed ??= today();
    const run = { id: newId(), tactic: FOLLOW, startedAt: new Date().toISOString(), stage, from, retry: stage !== before, moves: [], stops: [], result: null };
    const { turn } = playRun(ui, t, { moves, run, label, helped: stage < FOLLOW_LAST, withWords, ask, end,
      over: () => null, // 勝ち負けは、指したときに決まる
      async plan() {
        if (moves.length - from >= FOLLOW_MOVES * 2) return { over: "limit" };
        return { advice: stage < FOLLOW_LAST ? guideFollow(moves, (await engine.search(moves, SEARCH)).lines) : null };
      },
      reply: (lines) => chooseMove(positionFrom(moves), lines, LEVELS[stage - 1]),
      noteOf({ goal }, usi, { score }) {
        if (goal === "mate") return "mate" in score && !score.win ? "" : "さっき、詰ませる手が、ほかにありました。";
        return goal === "defend" || goal === "other" || fits(positionFrom(moves.slice(0, -1)), goal, usi) ? "" : "さっきの手でも、かまいません。";
      },
    });

    function ask({ goal, move }, note, played, view) {
      const pos = positionFrom(moves), told = tellFollow(pos, goal, step || goal === "defend" ? move : undefined), red = goal === "guard" || goal === "defend" || goal === "mate";
      const text = [note, told.why, step && describe(pos, move, false)].filter(Boolean).join("\n");
      withWords(t, moves, text, () => {
        view({ canMove: true, marks: { ...((red || !step) && paint(told.squares, red ? "missed" : "hit")), ...(step && moveMarks(move)) } });
        t.say(told.ask, step ? `${told.name}　${moveHint(move)}` : told.name);
        t.talk(text);
        t.ask(played);
      });
    }

    function end(result) {
      ui.share();
      const after = now(), { title, text } = verdict(result, before, after);
      const king = result === "mate" && tellFollow(positionFrom(moves), "mate").squares;
      const again = btn("もう1回", () => begin(undefined, true, stage), after > before ? "" : "main");
      const next = after > FOLLOW_LAST ? btn("ホームへ", home, "main") : btn("次の段階へ", () => begin(), "main");
      ui.playSteps(t, moves, { title, steps: [{ moves, marks: king ? paint(king, "missed") : {}, text }] }, null, after > before ? [again, next] : [again]);
    }

    if (again) return turn();
    ui.playSteps(t, moves, { title: STAGES[stage - 1], steps: OPENING[stage].map((text) => ({ moves, marks: {}, text })) }, null, [btn("始める", turn, "main")]);
  }
  return { begin: () => begin(), from: (moves) => begin(moves), passed: () => now() > FOLLOW_LAST, stage: () => Math.min(now(), FOLLOW_LAST) };
}
