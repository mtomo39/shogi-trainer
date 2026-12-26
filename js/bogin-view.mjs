// 棒銀練習の画面。ui は app.mjs の部品（盤のある画面、保存、聞き返しなど）
import { achieved, findStop, foeMove, GOALS, guide, makePlan, nextGoal, SEARCH, tell, WORDS, wordsIn } from "./bogin.mjs";
import { moveName } from "./board.mjs";
import { BOGIN_EVEN, BOGIN_MOVES, RECHECK_DAYS } from "./config.mjs";
import { CHECK, finish, GOAL_ONLY, LAST, LEARN_MAX, pickFoe, status } from "./course.mjs";
import { balance, gameEnd, positionFrom } from "./rules.mjs";
import { toCp } from "./score.mjs";
import { describe } from "./teach.mjs";

const STAGES = ["守らない相手", "金だけで守る相手", "正しく守る相手", "目標だけを見て指す", "助けなしで3回続ける", "別の日にもう一度"];
const NO_ASSIST = { attacks: false, threatened: false };
const mark = (squares, name) => Object.fromEntries(squares.map((s) => [s, name]));

export function createBogin(ui) {
  const { h, btn, engine, home, save, table, today } = ui;
  const course = () => ui.state().bogin;
  const setCourse = (next) => { ui.state().bogin = next; return save(); };

  // text に出てくる、まだ見ていない言葉を1つずつ説明してから next に進む
  function withWords(t, moves, text, next) {
    const id = wordsIn(text).find((w) => !course().words.includes(w));
    if (!id) return next();
    showWord(t, moves, id, btn("わかった", () => {
      if (setCourse({ ...course(), words: [...course().words, id] })) withWords(t, moves, text, next);
    }, "main"));
  }
  function showWord(t, moves, id, button) {
    const { title, text, marks } = WORDS[id];
    t.say(title, "言葉の説明");
    t.talk(text);
    t.show({ pos: positionFrom(moves), canMove: false, assist: NO_ASSIST, marks: mark(marks, "hit") });
    t.buttons(button);
  }

  function card() {
    const c = course(), now = status(c, today());
    const [title, text] = {
      learn: [`棒銀練習　段階${c.stage} / ${LAST}`, `1手目から、棒銀という攻め方を身につけます。今の課題は「${STAGES[c.stage - 1]}」です。`],
      wait: [`棒銀練習　段階${c.stage} / ${LAST}`, "続きは明日です。日をあけても指せたら、合格です。"],
      passed: ["棒銀練習　合格", "いつでも練習できます。"],
      check: ["棒銀の確認", `合格から${RECHECK_DAYS}日たちました。まだ指せるか、確かめましょう。`],
    }[now];
    return h("div", { className: "card" }, h("b", {}, title), h("p", {}, text),
      now === "wait" ? null : btn(now === "check" ? "棒銀を確認する" : "棒銀を練習する", () => start(now === "check" ? CHECK : c.stage), now === "passed" ? "" : "main"),
      btn("前の段階・言葉の意味", menu));
  }

  function menu() {
    const c = course();
    const word = (id) => btn(WORDS[id].title, () => showWord(table("bogin", home), [], id, btn("もどる", menu, "main")));
    ui.show("menu", h("h1", {}, "棒銀練習"),
      ...STAGES.map((name, i) => {
        const done = i + 1 < c.stage || c.passed;
        return h("div", { className: "card" }, h("b", {}, `段階${i + 1}　${done ? "終わり" : i + 1 === c.stage ? "今ここ" : "これから"}`), h("p", {}, name),
          done ? btn("やり直す", () => start(i + 1)) : null);
      }),
      h("p", {}, "言葉の意味"), h("div", { className: "words" }, ...Object.keys(WORDS).map(word)),
      btn("ホームへ", home));
  }

  // 1回の練習。途中は保存しないので、閉じたら最初から
  function start(stage) {
    const real = stage === CHECK || (stage === course().stage && !course().passed); // やり直しなら false
    const foe = pickFoe(stage, real ? course().done : []), plan = makePlan(foe), moves = [];
    const helped = stage <= GOAL_ONLY; // 段階5からは助けなし
    const label = stage === CHECK ? "棒銀の確認" : `段階${stage}`;
    const t = table("bogin", home);
    let stopped = false; // 一度でも手を止めたか
    let advice = null; // この番の案内 { goal, move }
    let note = ""; // 次の自分の番に、先頭に付ける文
    ui.state().firstUsed ??= today();

    const view = (more = {}) => t.show({ pos: positionFrom(moves), canMove: false, assist: NO_ASSIST, lastMove: moves.at(-1), ...more });
    // エンジンを使う処理。画面を離れたら捨て、止まったら同じ局面からやり直せるようにする
    async function think(message, work, next) {
      view();
      t.say(message, label);
      t.talk(stage <= LEARN_MAX ? "少し待ってください。" : ""); // 文があるあいだ盤は小さい。1手ごとに大きさを変えない
      t.buttons();
      let found;
      try {
        found = await work();
      } catch {
        if (ui.isCurrent(t.id)) t.engineFailed(() => think(message, work, next));
        return;
      }
      if (ui.isCurrent(t.id)) next(found);
    }

    function turn() {
      t.side.textContent = `${moves.length + 1}手目`;
      const won = achieved(moves, foe);
      if (won && won !== "file3") return end(won);
      think("考えています", async () => {
        const { lines } = helped || won ? await engine.search(moves, SEARCH) : {};
        if (won && toCp(lines[0].score) >= BOGIN_EVEN) return { over: won };
        if (moves.length >= BOGIN_MOVES * 2) return { over: "limit" };
        return { advice: helped ? await guide(moves, lines, engine) : null };
      }, (found) => {
        if (found.over) return end(found.over);
        ({ advice } = found);
        ask();
      });
    }

    function ask() {
      const pos = positionFrom(moves);
      if (!helped) {
        view({ canMove: true });
        t.say("あなたの番", moves.length > 0 ? `相手: ${moveName(positionFrom(moves.slice(0, -1)), moves.at(-1))}` : label);
        t.talk("");
        return t.ask(played);
      }
      const { name, why, squares } = tell(pos, advice.goal), teach = stage <= LEARN_MAX;
      const text = [note, teach && why, teach && describe(pos, advice.move, false)].filter(Boolean).join("\n");
      withWords(t, moves, name + text, () => {
        const drop = advice.move[1] === "*";
        view({ canMove: true, marks: { ...(advice.goal === "defend" ? mark(squares, "missed") : teach ? {} : mark(squares, "hit")),
          ...(teach && { ...(!drop && { [advice.move.slice(0, 2)]: "asked" }), [advice.move.slice(2, 4)]: "hit" }) } });
        t.say(`次の目標：${name}`, teach ? `${label}　${drop ? "持ち駒" : "青い駒"}を緑のマスへ` : label);
        t.talk(text);
        t.ask(played);
      });
    }

    function played(usi) {
      note = "";
      moves.push(usi);
      const over = gameEnd(moves);
      if (over) return end(over.result === "win" ? "mate" : over.result);
      const guided = advice?.move === usi; // 案内した手は、調べ直しの揺れで止めない
      think("手を見ています", async () => {
        const { lines } = await engine.search(moves, SEARCH);
        return { stop: guided ? null : await findStop(moves, lines[0], engine), reply: foeMove(moves, foe, plan, lines) };
      }, ({ stop, reply }) => {
        if (stop) return halt(stop);
        if (helped && !guided && advice.goal !== "defend" && !GOALS[advice.goal].moves.includes(usi)) note = "さっきの手でも、かまいません。";
        moves.push(reply);
        const over = gameEnd(moves);
        if (over) end(over.result);
        else turn();
      });
    }

    // 悪い手を止めて教え、指す前にもどす
    function halt({ quiz, title, steps }) {
      const first = !stopped;
      stopped = true;
      // 助けなしの段階では、その場で失敗を残す。ホームへ戻っても取り消せない
      if (first && real && !helped && !setCourse(finish(course(), { stage, foe, won: false, stopped }, today()))) return;
      const lost = first && real && stage === GOAL_ONLY + 1 ? "続けた回数は0に戻ります。" : "";
      const redo = () => { moves.pop(); ask(); };
      const again = () => btn("指し直す", redo, "main");
      if (!quiz) {
        return withWords(t, moves, title + steps.map((s) => s.text).join(""), () => ui.playSteps(t, moves.slice(0, -1), { title, steps }, redo, [again()]));
      }
      ui.poseQuiz(t, quiz, { talk: `ちょっと待ってください。${lost}\n今の手のあと、次は相手の番です。相手に取られると損する、あなたの駒を全部さわってください。`,
        onSolved: (_, retry) => ui.showAnswer(t, quiz, retry ? "できました！" : "見えています", "指す前に、同じことを確かめましょう。\n", again()),
        onReveal: () => ui.showAnswer(t, quiz, "答え", "", again()) });
    }

    function end(result) {
      const won = ["dragon", "gain", "file3", "mate"].includes(result);
      const before = course();
      const settled = !helped && stopped; // 止めたときに、もう残した
      if (real && !settled && !setCourse(finish(before, { stage, foe, won, stopped }, today()))) return;
      const after = course(), now = status(after, today()), pos = positionFrom(moves);
      const [title, text] = {
        dragon: ["棒銀が決まりました！", "飛車が成って、龍になりました。"],
        gain: ["棒銀が決まりました！", `駒を${balance(pos) / 2}点、得しました。`],
        file3: ["棒銀が決まりました！", "相手は正しく守りました。それでも、3筋の攻めに切りかえられました。"],
        mate: ["勝ちました！", "相手の玉を詰ませました。"],
        limit: ["まだ決まっていません", `${BOGIN_MOVES}手まで指しました。\n残った目標は「${result === "limit" ? tell(pos, nextGoal(pos)).name : ""}」です。`],
        lose: ["ここで終わりです", "玉が詰まされました。"],
        draw: ["ここで終わりです", "同じ形が4回出ました。"],
      }[result];
      const up = real && after.stage > before.stage;
      const news = !real ? "" : stage === CHECK ? (after.checked ? "確認も成功です！" : "段階4から、もう一度練習しましょう。")
        : settled ? "途中で止めたので、今回は数えません。"
        : after.passed ? `合格です！${RECHECK_DAYS}日後に、もう一度確かめます。`
        : up ? `段階${after.stage}に進みました。${now === "wait" ? "続きは明日です。" : ""}`
        : !won && stage === GOAL_ONLY + 1 ? "続けた回数は0に戻ります。"
        : won && stage === GOAL_ONLY ? `3種類の守り方のうち、${after.done.length}種類で決まりました。`
        : won && stage === GOAL_ONLY + 1 ? `続けて${after.done.length}回、決まりました。あと${3 - after.done.length}回です。` : "";
      view();
      withWords(t, moves, title + text, () => {
        view();
        t.say(title, label);
        t.talk([text, news].filter(Boolean).join("\n"));
        const next = up || (stage === CHECK && now === "learn") ? (now === "wait" ? btn("ホームへ", home, "main") : btn(up ? "次の段階へ" : `段階${after.stage}を始める`, () => start(after.stage), "main"))
          : btn("もう1回", () => start(Math.min(stage, LAST)), "main");
        t.buttons(...[!gameEnd(moves) && !ui.state().current && btn("このまま最後まで指す", () => ui.continueGame(moves)), next].filter(Boolean));
      });
    }
    turn();
  }
  return { card, menu, start };
}
