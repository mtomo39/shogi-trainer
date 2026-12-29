// 続けるか変えるかの見分けの画面。ui は app.mjs の部品
import { positionFrom } from "./rules.mjs";
import { INTRO, isRight, makeSwitch, PATHS, pathSteps, why } from "./switch.mjs";
import { createWords } from "./tactic-view.mjs";

export const SWITCH = "switch";

export function createSwitch(ui) {
  const { btn, home, table, playSteps } = ui;
  const { withWords } = createWords(ui, "bogin");

  function begin() {
    if (ui.state().quizzes.some((q) => q.topic === SWITCH)) return run();
    const t = table("quiz", home), title = "続けるか、変えるか";
    const show = () => playSteps(t, [], { title, steps: INTRO }, null, [btn("問題を解く", run, "main")]);
    withWords(t, INTRO[0].moves, title + INTRO.map((s) => s.text).join(""), show);
  }

  function run() {
    const list = makeSwitch(), startedAt = new Date().toISOString();
    let right = 0;

    function pose(index) {
      const q = list[index], { moves } = q, t = table("quiz", home);
      let missed = false;
      t.side.textContent = `${index + 1} / ${list.length}`;
      const next = btn(index < list.length - 1 ? "次の問題" : "おわり", () => (index < list.length - 1 ? pose(index + 1)
        : ui.quizDone({ topic: SWITCH, startedAt, count: list.length, right }, home, [btn("もう一度", run)])), "main");
      const explain = (title, steps, ending) => withWords(t, moves, title + steps.map((s) => s.text).join(""), () => playSteps(t, moves, { title, steps }, null, ending));

      function ask() {
        t.say("銀が取られないマスは？", missed ? "もう一度" : "続けるか、変えるか");
        t.talk("青い銀が次に進めるのは、丸の付いた1五と3五です。\n行っても取られないマスを、さわってください。\nどちらもだめなら、下のボタンを押します。");
        t.show({ pos: positionFrom(moves), canMove: false, assist: { attacks: false, threatened: false }, marks: PATHS, onTap: (s) => { if (s === "1e" || s === "3e") answer(s); } });
        t.buttons(btn("どちらも取られる", () => answer(null)));
      }
      function answer(picked) {
        if (isRight(q, picked)) {
          if (!missed) right++;
          return explain(missed ? "できました！" : "正解！", why(q, picked), [next]);
        }
        missed = true;
        explain(picked ? "そこは取られます" : "行けるマスがあります", pathSteps(moves, picked ?? q.safe[0]),
          [btn("答えを見る", () => explain("答え", why(q, null), [next])), btn("もう一度考える", ask, "main")]);
      }
      ask();
    }
    pose(0);
  }
  return { begin };
}
