// 戦法の練習の画面。ui は app.mjs の部品（盤のある画面、保存、聞き返しなど）、tactic は戦法の中身
import { moveName } from "./board.mjs";
import { BOGIN_EVEN, BOGIN_MOVES, RECHECK_DAYS } from "./config.mjs";
import { CHECK, COURSES, finish, GOAL_ONLY, LAST, LEARN_MAX, pickFoe, status, WON } from "./course.mjs";
import { gameEnd, positionFrom } from "./rules.mjs";
import { toCp } from "./score.mjs";
import { newId } from "./store.mjs";
import { achieved, findStop, foeMove, guide, makePlan, nextGoal, paint, SEARCH, tell, WORDS, wordsIn } from "./tactic.mjs";
import { describe } from "./teach.mjs";

const STAGES = ["守らない相手", "金だけで守る相手", "正しく守る相手", "目標だけを見て指す", "助けなしで3回続ける", "別の日にもう一度"];
const NO_ASSIST = { attacks: false, threatened: false };

export function createPractice(ui, tactic) {
  const { h, btn, engine, home, save, table, today } = ui;
  const { id, label: named } = tactic, name = COURSES[id];
  const course = () => ui.state()[id];
  const setCourse = (next) => { ui.state()[id] = next; return save(); };
  const seen = (word) => Object.keys(COURSES).some((c) => ui.state()[c].words.includes(word)); // ほかの戦法で見た言葉は出さない

  // text に出てくる、まだ見ていない言葉を1つずつ説明してから next に進む
  function withWords(t, moves, text, next) {
    const word = wordsIn(text).find((w) => !seen(w));
    if (!word) return next();
    showWord(t, moves, word, btn("わかった", () => {
      if (setCourse({ ...course(), words: [...course().words, word] })) withWords(t, moves, text, next);
    }, "main"));
  }
  function showWord(t, moves, id, button) {
    const { title, text, marks } = WORDS[id];
    t.say(title, "言葉の説明");
    t.talk(text);
    t.show({ pos: positionFrom(moves), canMove: false, assist: NO_ASSIST, marks: paint(marks, "hit") });
    t.buttons(button);
  }

  const begin = () => { const c = course(); start(status(c, today()) === "check" ? CHECK : c.stage); };
  function card() {
    const c = course(), now = status(c, today()), advice = now === "learn" ? tactic.advice?.(ui.state()) : ""; // advice は、先にほかの戦法をすすめる文
    const [title, text] = {
      learn: [`${named}　段階${c.stage} / ${LAST}`, `${tactic.about}${advice || ""}今の課題は「${STAGES[c.stage - 1]}」です。`],
      wait: [`${named}　段階${c.stage} / ${LAST}`, "続きは明日です。日をあけても指せたら、合格です。"],
      passed: [`${named}　合格`, "いつでも練習できます。"],
      check: [`${name}の確認`, `合格から${RECHECK_DAYS}日たちました。まだ指せるか、確かめましょう。`],
    }[now];
    return h("div", { className: "card" }, h("b", {}, title), h("p", {}, text),
      now === "wait" ? null : btn(now === "check" ? `${name}を確認する` : `${name}を練習する`, begin),
      btn("前の段階・言葉の意味", menu));
  }

  // この戦法とは何か。初めて練習するときと、「言葉の意味」から出す
  const showIntro = (t, back, last) => ui.playSteps(t, [], { title: `${name}ってなに？`, steps: tactic.INTRO }, back, [last]);

  function menu() {
    const c = course();
    const word = (id) => btn(WORDS[id].title, () => showWord(table("bogin", home), [], id, btn("もどる", menu, "main")));
    ui.show("menu", h("h1", {}, named),
      ...STAGES.map((name, i) => {
        const done = i + 1 < c.stage || c.passed;
        return h("div", { className: "card" }, h("b", {}, `段階${i + 1}　${done ? "終わり" : i + 1 === c.stage ? "今ここ" : "これから"}`), h("p", {}, name),
          done ? btn("やり直す", () => start(i + 1)) : null);
      }),
      h("p", {}, "言葉の意味"), h("div", { className: "words" }, btn(`${name}ってなに？`, () => showIntro(table("bogin", home), menu, btn("もどる", menu, "main"))), ...tactic.words.map(word)),
      btn("ホームへ", home));
  }

  // 1回の練習。指した手は記録に残すが、閉じたら最初から。again は「もう1回」で、段階の始めの説明を出さない
  function start(stage, again = false) {
    const real = stage === CHECK || (stage === course().stage && !course().passed); // やり直しなら false
    const foe = pickFoe(stage, real ? course().done : []), plan = makePlan(tactic, foe), moves = [];
    const helped = stage <= GOAL_ONLY; // 段階5からは助けなし
    const label = stage === CHECK ? `${name}の確認` : `段階${stage}`;
    const t = table("bogin", home);
    let stopped = false; // 一度でも手を止めたか
    let advice = null; // この番の案内 { goal, move }
    const taught = new Set(); // この回で説明した目標
    let note = ""; // 次の自分の番に、先頭に付ける文
    ui.state().firstUsed ??= today();
    const run = { id: newId(), tactic: id, startedAt: new Date().toISOString(), stage, foe, retry: !real, moves: [], stops: [], result: null };

    // 自分の1手目から記録に残す
    function keep(more = {}) {
      const { practices } = ui.state();
      Object.assign(run, { moves: [...moves] }, more);
      if (!practices.includes(run)) practices.push(run);
      return save();
    }

    const view = (more = {}) => t.show({ pos: positionFrom(moves), canMove: false, assist: NO_ASSIST, lastMove: moves.at(-1), ...more });
    // エンジンを使う処理。画面を離れたら捨て、止まったら同じ局面からやり直せるようにする
    async function think(message, work, next) {
      view();
      t.say(message, label);
      t.talk(helped ? "少し待ってください。" : ""); // 文があるあいだ盤は小さい。1手ごとに大きさを変えない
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
      const won = achieved(tactic, moves, foe);
      if (won && won !== tactic.shift) return end(won);
      think("考えています", async () => {
        const { lines } = helped || won ? await engine.search(moves, SEARCH) : {};
        if (won && toCp(lines[0].score) >= BOGIN_EVEN) return { over: won };
        if (moves.length >= BOGIN_MOVES * 2) return { over: "limit" };
        return { advice: helped ? await guide(tactic, moves, lines, engine) : null };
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
      const { name, why, squares } = tell(tactic, pos, advice.goal, advice.move), teach = stage <= LEARN_MAX;
      if (teach && advice.goal !== "defend" && !taught.has(advice.goal)) {
        const steps = tactic.lesson(pos, advice.goal).map((s) => ({ ...s, moves })), title = `次の目標：${name}`;
        const go = btn("指してみる", () => { taught.add(advice.goal); ask(); }, "main");
        return withWords(t, moves, title + steps.map((s) => s.text).join(""), () => ui.playSteps(t, moves, { title, steps }, null, [go]));
      }
      const reason = (teach && tactic.goals[advice.goal].moves[advice.move]) || why;
      const text = [note, reason, teach && describe(pos, advice.move, false)].filter(Boolean).join("\n");
      withWords(t, moves, name + text, () => {
        const drop = advice.move[1] === "*";
        view({ canMove: true, marks: { ...(advice.goal === "defend" ? paint(squares, "missed") : teach ? {} : paint(squares, "hit")),
          ...(teach && { ...(!drop && { [advice.move.slice(0, 2)]: "asked" }), [advice.move.slice(2, 4)]: "hit" }) } });
        t.say(`次の目標：${name}`, teach ? `${label}　${drop ? "持ち駒" : "青い駒"}を緑のマスへ` : label);
        t.talk(text);
        t.ask(played);
      });
    }

    function played(usi) {
      note = "";
      moves.push(usi);
      if (!keep()) return;
      const over = gameEnd(moves);
      if (over) return end(over.result === "win" ? "mate" : over.result);
      const guided = advice?.move === usi; // 案内した手は、調べ直しの揺れで止めない
      think("手を見ています", async () => {
        const { lines } = await engine.search(moves, SEARCH);
        return { stop: guided ? null : await findStop(moves, lines[0], engine), reply: foeMove(tactic, moves, foe, plan, lines) };
      }, ({ stop, reply }) => {
        if (stop) {
          moves.pop();
          return halt(stop, usi);
        }
        if (helped && !guided && advice.goal !== "defend" && !(usi in tactic.goals[advice.goal].moves)) note = "さっきの手でも、かまいません。";
        moves.push(reply);
        if (!keep()) return;
        const over = gameEnd(moves);
        if (over) end(over.result);
        else turn();
      });
    }

    // 悪い手を止めて教え、指す前にもどす
    function halt({ quiz, title, steps }, usi) {
      const stop = { ply: moves.length, move: usi };
      if (!keep({ stops: [...run.stops, stop] })) return;
      const first = !stopped;
      stopped = true;
      // 助けなしの段階では、その場で失敗を残す。ホームへ戻っても取り消せない
      if (first && real && !helped && !setCourse(finish(course(), { stage, foe, won: false, stopped }, today()))) return;
      const lost = first && real && stage === GOAL_ONLY + 1 ? "続けた回数は0に戻ります。" : "";
      const again = () => btn("指し直す", ask, "main");
      if (!quiz) {
        return withWords(t, [...moves, usi], title + steps.map((s) => s.text).join(""), () => ui.playSteps(t, moves, { title, steps }, ask, [again()]));
      }
      ui.poseQuiz(t, quiz, { talk: `ちょっと待ってください。${lost}\n今の手のあと、次は相手の番です。相手に取られると損する、あなたの駒を全部さわってください。`,
        onSolved: (_, retry) => ui.showAnswer(t, quiz, retry ? "できました！" : "見えています", "指す前に、同じことを確かめましょう。\n", again()),
        onReveal: () => ui.showAnswer(t, quiz, "答え", "", again()),
        onCause(cause) { stop.cause ??= cause; save(); return 1; } });
    }

    function end(result) {
      if (!keep({ result })) return;
      const won = WON.includes(result);
      const before = course();
      const settled = !helped && stopped; // 止めたときに、もう残した
      if (real && !settled && !setCourse(finish(before, { stage, foe, won, stopped }, today()))) return;
      ui.share();
      const after = course(), now = status(after, today());
      const [title, text] = {
        dragon: ["成功！飛車が入りました"],
        gain: ["成功！駒を得しました"],
        [tactic.shift]: [tactic.shiftTitle],
        mate: ["勝ちました！", "相手の玉は、どこへ逃げても取られます。これを「詰み」といいます。"],
        limit: ["まだ成功していません", `${BOGIN_MOVES}手まで指したので、ここで区切ります。\n残った目標は「${result === "limit" ? tell(tactic, positionFrom(moves), nextGoal(tactic, positionFrom(moves))).name : ""}」です。`],
        lose: ["ここで終わりです", "あなたの玉は、どこへ逃げても取られます。これを「詰み」といいます。"],
        draw: ["ここで終わりです", "同じ形が4回出ました。"],
      }[result];
      const up = real && after.stage > before.stage;
      const news = !real ? "やり直しなので、段階は変わりません。" : stage === CHECK ? (after.checked ? "確認も成功です！" : "段階4から、もう一度練習しましょう。")
        : settled ? "途中で止めたので、今回は数えません。"
        : after.passed ? `合格です！${RECHECK_DAYS}日後に、もう一度確かめます。`
        : up ? `段階${after.stage}に進みました。${now === "wait" ? "続きは明日です。" : ""}`
        : !won && stage === GOAL_ONLY + 1 ? "続けた回数は0に戻ります。"
        : won && stage === GOAL_ONLY ? `3種類の守り方のうち、${after.done.length}種類で成功しました。`
        : won && stage === GOAL_ONLY + 1 ? `続けて${after.done.length}回、成功しました。あと${3 - after.done.length}回です。` : "もう1回、同じ段階をやりましょう。";
      const next = up || (stage === CHECK && now === "learn") ? (now === "wait" ? btn("ホームへ", home, "main") : btn(up ? "次の段階へ" : `段階${after.stage}を始める`, () => start(after.stage), "main"))
        : btn("もう1回", () => start(Math.min(stage, LAST), true), "main");
      const steps = [...tactic.review(moves, result), { moves, marks: {}, text: [text, news].filter(Boolean).join("\n") }];
      withWords(t, moves, title + steps.map((s) => s.text).join(""), () => ui.playSteps(t, moves, { title, steps }, null,
        [!gameEnd(moves) && !ui.state().current && btn("このまま最後まで指す", () => ui.continueGame(moves)), next].filter(Boolean)));
    }

    // 段階の始めに、この戦法とは何か（初めてのとき）と、この段階ですることを話す
    function opening() {
      if (again || !tactic.OPENING[stage]) return turn();
      ui.playSteps(t, moves, { title: STAGES[stage - 1], steps: [{ moves, marks: {}, text: tactic.OPENING[stage] }] }, null, [btn("始める", turn, "main")]);
    }
    if (course().words.includes(id)) return opening();
    showIntro(t, home, btn("わかった", () => { if (setCourse({ ...course(), words: [...course().words, id] })) opening(); }, "main"));
  }
  return { card, begin, passed: () => status(course(), today()) === "passed" };
}
