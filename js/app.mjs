import { BACK_FAILS, CANDIDATES, CAUSES_MAX, FAILS_SHOWN, GOAL_MOVES, HABIT_RUNS, LEVEL_GAMES, MIDDLE_EDGE, OPPONENT_NODES, QUIZ_COUNT, YET_MAX } from "./config.mjs";
import { analyzeGame, fillLines, reviewMove, spotSlip } from "./analyze.mjs";
import { pickForReview } from "./blunder.mjs";
import { createBoard, moveName } from "./board.mjs";
import { BOGIN } from "./bogin.mjs";
import { Position } from "../vendor/tsshogi/position.mjs";
import { COURSES, FOLLOW, FOLLOW_LAST } from "./course.mjs";
import { assistFor, clue, gradeMove, localDate, makeDrills, recordAnswer, studyDrill, todaysDrills, wrongKind } from "./drill.mjs";
import { browserFactory, Engine } from "./engine.mjs";
import { ORDER } from "./follow.mjs";
import { createFollow } from "./follow-view.mjs";
import { createFile8 } from "./file8-view.mjs";
import { createNari } from "./nari-view.mjs";
import { createMiddle } from "./middle-view.mjs";
import { createRace } from "./race-view.mjs";
import { createTsume } from "./tsume-view.mjs";
import { createReply } from "./reply-view.mjs";
import { createSave } from "./save-view.mjs";
import { TSUME_LEVELS } from "./tsume.mjs";
import { createThreat } from "./threat-view.mjs";
import { habits, stopTrend } from "./habits.mjs";
import { AIMS, askJudge, gradeAim, planTurn, serves, tacticOn, tellJudge, tellOnce, tellWait } from "./goal.mjs";
import { makeHint, sideText } from "./hint.mjs";
import { createHistory } from "./history-view.mjs";
import { checkers, ESCAPES, kingUsi, safe, WAYS, wayOf } from "./escape.mjs";
import { castleSlip, CONCEPTS, makeQuiz, makeReach, targetQuiz } from "./coach.mjs";
import { diagnose } from "./diagnose.mjs";
import { judgeLevel, LEVEL_MAX } from "./level.mjs";
import { MIGI } from "./migi.mjs";
import { chooseMove } from "./opponent.mjs";
import { gameEnd, legalMoves, passed, playable, positionFrom, takeable } from "./rules.mjs";
import { toCp } from "./score.mjs";
import { ROUNDS, trendText } from "./round.mjs";
import { createShare } from "./share.mjs";
import { note, undone } from "./log.mjs";
import { explainStuck, noteSlip } from "./stuck.mjs";
import { createSwitch, SWITCH } from "./switch-view.mjs";
import { guide, SEARCH } from "./tactic.mjs";
import { createPractice, moveHint, moveMarks } from "./tactic-view.mjs";
import { needsExport, newId, parseImport, Store } from "./store.mjs";
import { describe, explain, hint, NAMES } from "./teach.mjs";
import { causeName, check, conclude, hasReach, tally } from "./tutor.mjs";
import { changes, nextUp, settle, tsumeStep, understand } from "./understand.mjs";
import { createWhatIf } from "./whatif-view.mjs";
import { versionLine, VERSIONS } from "./versions.mjs";

const TACTICS = [BOGIN, MIGI];
const NO_ASSIST = { attacks: false, threatened: false };
const FULL_ASSIST = { attacks: true, threatened: true };
const GOOD = { material: "この手なら、大きな駒損はありません。", mated: "この手なら、すぐには詰まされません。", missedMate: "この手から、相手の玉を詰ませられます。" };
const OFFER = { material: "今の手は、駒を損しそうです。", mated: "今の手だと、あなたの玉が詰まされそうです。", missedMate: "今、相手の玉を詰ませる手がありました。" };
const RESULTS = { win: "あなたの勝ち", lose: "あなたの負け", draw: "引き分け" };
const REASONS = { mate: "詰み", repetition: "千日手", maxMoves: "手数の上限" };

const app = document.querySelector("#app");
const engine = new Engine(browserFactory);
const today = () => localDate(new Date());
let store;
let visit = 0; // 画面を移るたびに増やす。前の画面で頼んだ処理の結果を捨てるために使う
let notice = ""; // ホームに出す一度きりのお知らせ
let lastAnalysis = Promise.resolve();
let hinting = null; // ヒントを出したままにしている対局
let nudged = ""; // 見分けどきだと知らせた盤。同じ形で二度知らせない
let judgedAt = {}; // 今の対局で、続けるか変えるかを最後に見分けた盤。同じ形で二度訊かない
let slips = {}; // 今の対局で続いている評価落ち。shortcut: 保存しないので、開き直すと数え直す

class Left extends Error {} // 画面を離れたので処理をやめる

function h(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.filter((c) => c !== null && c !== false));
  return el;
}
const btn = (text, onclick, className = "") => h("button", { type: "button", className, onclick }, text);
// 盤のない画面の一番上の行。画面が長くても、開いてすぐホームへ戻れる
const head = (title, extra = null) => h("div", { className: "top" }, btn("ホームへ", home), h("h1", {}, title), extra);

function show(name, ...children) {
  visit++;
  if (name !== "home") notice = "";
  app.replaceChildren(h("p", { className: "notice", role: "alert" }), ...children.filter(Boolean));
  app.dataset.screen = name;
  drawNotice();
  scrollTo(0, 0);
  return visit;
}

// 盤のある画面は高さに余りがないので、保存の失敗は上の行に出す（table の say）
function drawNotice() {
  const el = app.querySelector(".notice");
  const onBoard = ["game", "drill", "teach", "quiz", "bogin"].includes(app.dataset.screen);
  el.textContent = onBoard ? "" : [store?.full && "保存できませんでした。書き出してください", notice].filter(Boolean).join(" ");
  el.hidden = !el.textContent;
}

function setNotice(text) {
  notice = text;
  drawNotice();
}

// 続けてよければ true。容量不足なら知らせて続け、別のタブが更新していたら止める
function save(write = () => store.save()) {
  try {
    write();
    drawNotice();
    return true;
  } catch (e) {
    if (e.code === "stale") {
      show("stale", h("h1", {}, "別のタブで更新されました"), h("p", {}, "このタブの内容は古くなっています。"),
        btn("読み直す", () => location.reload(), "main"));
      return false;
    }
    if (e.code !== "full") throw e;
    drawNotice();
    return true;
  }
}

// ---- レベル ----

const level = () => judgeLevel(store.state.games);

function levelCard() {
  const now = level();
  const bar = h("div", { className: "steps" }, ...Array.from({ length: LEVEL_MAX }, (_, i) => h("i", { className: i < now.level ? "on" : "" })));
  bar.setAttribute("aria-hidden", "true");
  const goal = now.cleared ? "いちばん強い相手に勝ちました！"
    : `レベル${now.level}の相手に勝つと、${now.level < LEVEL_MAX ? `レベル${now.level + 1}に上がります` : "全部クリアです"}。${now.lost > 0 && now.level > 1 ? "次も負けると1つ下がります。" : ""}`;
  return h("div", { className: "card" },
    h("b", {}, `あなたのレベル：${now.level} / ${LEVEL_MAX}${now.games < LEVEL_GAMES ? "（仮）" : ""}`), bar,
    h("p", {}, goal),
    store.state.games.some((g) => g.drops) ? btn("前とくらべる", compare) : null,
    now.games < LEVEL_GAMES ? h("small", {}, `あと${LEVEL_GAMES - now.games}局指すと、仮の判定が終わります。`) : null);
}

// ---- 前とくらべる ----

// 玉の囲いは棒銀に合格してから教えるので、それまでは数えない
const counted = () => ({ castle: store.state.bogin.passed !== null });
const weaknesses = () => diagnose(store.state.games, counted());

// 相手の強さや対局の長さでも回数は変わるので、強くなったとは言わず、回数だけを伝える
function compared() {
  const { need, recent, before, list, better } = habits(store.state.games, counted());
  const said = need ? [`あと${need}局で、癖を調べられます。`] : [
    ...better.map((x) => `「${CONCEPTS[x.id].name}」は、前の${before}局で${x.before}回、最近の${recent}局で${x.count}回です。へっています。`),
    ...list.map((x) => `「${CONCEPTS[x.id].name}」は、最近の${recent}局のうち${x.games}局で出ています。`)];
  if (said.length === 0) said.push("くり返し出ている失敗は、見つかりませんでした。");
  for (const [id, name] of Object.entries(COURSES)) {
    const stops = stopTrend(store.state.practices.filter((p) => (p.tactic ?? "bogin") === id));
    if (stops) said.push(`${name}の練習で止められた手は、前の${HABIT_RUNS}回で${stops.before}手、最近の${HABIT_RUNS}回で${stops.count}手です。`);
  }
  return h("div", { className: "card" }, h("b", {}, "前とくらべて"), ...said.map((s) => h("p", {}, s)));
}

function compare() {
  show("coach", head("前とくらべる"), compared());
}

// ---- 今のあなた ----

const playButton = () => (store.state.current ? btn("続きから", () => game(), "main") : btn(`レベル${level().level}の相手と対局する`, chooseGuide, "main"));

// 判定の元にした回数。強くなったとは言わず、数えたものだけを伝える
function evidence({ id, status, scene, ok, count, quizzed, often }) {
  if (Object.hasOwn(COURSES, id)) return status === "back" ? "合格のあとの確認で、失敗しました。" : "まだ合格していません。";
  if (id === FOLLOW) return `${FOLLOW_LAST}段階のうち、今は段階${follow.stage()}です。`;
  if (id === "tsume") return `${Object.keys(TSUME_LEVELS).length}つのむずかしさのうち、次は「${TSUME_LEVELS[tsumeStep(store.state.quizzes)]}」です。${trendText(store.state.quizzes, id)}`;
  if (ROUNDS.includes(id)) return trendText(store.state.quizzes, id);
  if (often) return `最近の${LEVEL_GAMES}局のうち、${BACK_FAILS}局以上で見落としました。`;
  if (id === "king" || id === SWITCH) return `問題${count}問のうち、${ok}問できました。`;
  return quizzed ? `対局の場面と問題を合わせて${count}回のうち、${ok}回できました。` : `${scene}が${count}回あり、${ok}回できました。`;
}

// 失敗した手を新しいほうから。居玉は1手の失敗ではないので、40手目の盤を見せる
function failsOf({ id, fails }, back) {
  const recent = fails.slice(-FAILS_SHOWN);
  if (id === "castle") return recent.length === 0 ? null : () => {
    const moves = recent.at(-1).game.moves.slice(0, recent.at(-1).ply);
    playSteps(table("teach", home), moves, { title: "玉が動いていません", steps: [{ moves, marks: { "5i": "missed" },
      text: `${moves.length}手目の盤です。赤いマスの玉が、始めの場所のままです。\nまん中の玉は、左右から攻められやすくなります。` }] }, null, [btn("もどる", back, "main")]);
  };
  const shown = recent.map(({ game: g, ply }) => ({ g, drop: g.drops.find((d) => d.ply === ply) })).filter((x) => x.drop).reverse();
  return shown.length === 0 ? null : () => lesson(shown, 0, back);
}

// 玉を安全な所へ動かす手順の説明。終わりから、自分で動かす練習へ進める
function castleDemo(back) {
  const { demo } = CONCEPTS.castle;
  playSteps(table("teach", home), demo.moves, demo, back, [btn("もどる", back), btn("自分で動かしてみる", () => tryCastle(back), "main")]);
}

// 同じ手順を、自分の番だけ指す。1回目の間違いは思いちがいを言い、2回目からは答えの駒とマスに色を付ける
function tryCastle(back) {
  const t = table("teach", home), { title, moves, asks, steps } = CONCEPTS.castle.demo;
  function turn(i, missed = 0) {
    if (i >= moves.length) {
      t.say("できました！", title);
      t.side.textContent = "";
      t.show({ pos: positionFrom(moves), canMove: false, assist: NO_ASSIST, marks: steps.at(-1).marks });
      t.talk(steps.at(-1).text.split("\n").slice(1).join("\n")); // 1行目は、指す前の言い方
      return t.buttons(btn("もう一度", () => turn(0)), btn("もどる", back, "main"));
    }
    const done = moves.slice(0, i), pos = positionFrom(done), want = moves[i];
    t.say(title, missed > 1 ? moveHint(want) : "自分で動かす");
    t.side.textContent = `${i / 2 + 1} / ${asks.length}`;
    t.talk(asks[i / 2]);
    t.show({ pos, canMove: true, assist: NO_ASSIST, lastMove: done.at(-1), ...(missed > 1 && { marks: moveMarks(want) }) });
    t.ask((usi) => {
      if (usi === want) { // 自分の手を見せてから、相手の手を出す
        t.say(title, "合っています");
        t.show({ pos: positionFrom([...done, usi]), canMove: false, assist: NO_ASSIST, lastMove: usi });
        t.buttons();
        return setTimeout(() => { if (t.id === visit) turn(i + 2); }, 700);
      }
      t.say(title, "ちがう手です");
      t.talk(castleSlip(pos, want, usi));
      t.show({ pos: positionFrom([...done, usi]), canMove: false, assist: NO_ASSIST, lastMove: usi });
      t.buttons(btn("もどる", back), btn("もう一度", () => turn(i, missed + 1), "main"));
    }, btn("もどる", back));
  }
  turn(0);
}

// 王手の受け方3つのおさらい。1つずつ指す。違う受け方でも王手は消えるので、どれを指したかを言う。2回目からは答えに色を付ける。記録には残さない
function tryEscape(i = 0, missed = 0) {
  const t = table("teach", home), title = "王手の受け方";
  if (i >= ESCAPES.length) {
    t.say(title, "3つ指せました");
    t.show({ pos: new Position(), canMove: false, assist: NO_ASSIST });
    t.talk("王手されたら、取る・間に置く・逃げるの3つを全部さがします。\nそれから、駒の損がいちばん小さい手を選びます。");
    return t.buttons(btn("もう一度", () => tryEscape()), btn("選ぶ練習へ", reply.begin, "main"));
  }
  const q = ESCAPES[i], { way, sfen, title: sub, answer, ask, done, bad } = q, pos = Position.newBySFEN(sfen);
  const marks = { [kingUsi(pos)]: "missed", [checkers(pos)[0]]: "asked" };
  t.say(title, missed > 1 ? moveHint(answer) : sub);
  t.side.textContent = `${i + 1} / ${ESCAPES.length}`;
  t.talk(ask);
  t.show({ pos, canMove: true, assist: NO_ASSIST, marks: missed > 1 ? moveMarks(answer) : marks }); // 答えを見せるときは、同じ色を使う王手の印を外す
  t.ask((usi) => {
    const next = pos.clone(), got = wayOf(pos, usi);
    next.doMove(next.createMoveByUSI(usi));
    t.show({ pos: next, canMove: false, assist: NO_ASSIST, lastMove: usi });
    if (got === way && safe(q, usi)) {
      t.say(title, "受けられました");
      t.talk(done);
      return t.buttons(btn("次へ", () => tryEscape(i + 1), "main"));
    }
    t.say(title, got === way ? "そこでは取られます" : "ちがう受け方です");
    t.talk(got === way ? bad : `今の手でも、王手は消えます。ただ、それは「${WAYS[got]}」です。\nここでは「${WAYS[way]}」をやってみます。`);
    t.buttons(btn("もう一度", () => tryEscape(i, missed + 1), "main"));
  });
}

// わかった所と、まだの所。before があれば、変わったことも知らせる
function youCard(back, before = null) {
  const list = understand(store.state), known = list.filter((x) => x.status === "known"), unsure = list.filter((x) => x.status === "unsure");
  const yet = [...list.filter((x) => x.status === "back"), ...list.filter((x) => x.status === "yet")];
  if (unsure.length === list.length) return null;
  const castle = list.find((x) => x.id === "castle").status !== "known"; // 判定が出る前でも、手順は見られる
  const item = (x) => {
    const see = failsOf(x, back);
    return h("li", {}, x.name, h("small", {}, `${x.status === "back" ? "前はできていました。" : ""}${evidence(x)}`), see ? btn("どの手？", see) : null);
  };
  return h("div", { className: "card you" }, h("b", {}, "今のあなた"),
    ...(before ? changes(before, list) : []).map((x) => h("p", {}, h("strong", {}, `「${x.name}」が、「${{ known: "わかった", yet: "まだ", back: "戻る" }[x.status]}」に変わりました。`))),
    known.length > 0 ? h("p", {}, "わかった") : null, known.length > 0 ? h("ul", {}, ...known.map((x) => h("li", {}, x.name))) : null,
    yet.length > 0 ? h("p", {}, "まだ") : null, yet.length > 0 ? h("ul", {}, ...yet.slice(0, YET_MAX).map(item)) : null,
    yet.length > YET_MAX ? h("small", {}, `ほかに${yet.length - YET_MAX}つあります。`) : null,
    unsure.length > 0 ? h("small", {}, `場面が少なくて、まだ判断できないもの：${unsure.length}つ`) : null,
    castle ? btn(CONCEPTS.castle.demo.label, () => castleDemo(back)) : null);
}

// 次にやることを1つだけ出す
function nextCard() {
  const x = nextUp(store.state, today());
  const card = (name, text, button) => h("div", { className: "card" }, h("b", {}, "次はこれ"), h("p", {}, h("strong", {}, name)), h("p", {}, text), button);
  if (!x) return card("1局指す", "指した手から、次に練習することを決めます。", playButton());
  const start = { ...rounds, [SWITCH]: beyond.quiz, [FOLLOW]: beyond.follow, ...Object.fromEntries(TACTICS.map(({ id }, i) => [id, { about: "1手目から練習します。", begin: lessons[i].begin }])) }[x.id];
  if (start) return card(x.name, x.status === "unsure" ? start.about : evidence(x), btn("はじめる", start.begin, "main"));
  if (x.status !== "unsure") return card(x.name, evidence(x), btn("直し方を見る", () => coach(x.id), "main"));
  return makeQuiz(x.concepts[0], store.state.games, 1).length > 0
    ? card(x.name, "対局の場面が少なくて、まだ判断できません。問題で確かめます。", btn("問題で確かめる", () => practice(x.concepts[0], x.id), "main"))
    : card(x.name, "まだ判断できません。1局指すと、わかってきます。", playButton());
}

// 1つのことの直し方。topic は understand.mjs の TOPICS の id
function coach(topic) {
  const x = understand(store.state).find((t) => t.id === topic), here = () => coach(topic);
  const times = (id) => x.fails.slice(-FAILS_SHOWN).filter((f) => f.id === id).length;
  const id = x.concepts.reduce((a, b) => (times(b) > times(a) ? b : a)); // 最近いちばん多い失敗の直し方
  const [root] = tally(store.state.causes ?? []).filter((c) => c.n > 1);
  const { name, why, steps, demo } = CONCEPTS[id], see = failsOf(x, here);
  show("coach",
    head(x.name),
    h("div", { className: "card" }, h("b", {}, name), x.status === "unsure" ? null : h("p", {}, evidence(x)), h("p", {}, why)),
    h("div", { className: "card" }, h("b", {}, "指すたびに、これをやる"), h("ol", {}, ...steps.map((s) => h("li", {}, s)))),
    root ? h("div", { className: "card" }, h("b", {}, "練習でわかった、つまずきの元"),
      h("p", {}, `「${causeName(root)}」が、まだわかっていません。最近の練習で${root.n}回、ここで間違えました。`),
      canReach(root) ? btn(`${NAMES[root.type]}の動きを練習する`, () => practiceReach(root.type, topic)) : null) : null,
    makeQuiz(id, store.state.games, 1).length > 0 ? btn("基礎練習をする", () => practice(id, topic), "main") : playButton(),
    see ? btn("自分の失敗を盤で見る", see) : null,
    demo ? btn(demo.label, () => castleDemo(here)) : null,
    h("small", {}, "盤とエンジンの点数から決めた推定です。"));
}

// 自分の対局の局面で、1つの見方だけを練習する。結果は topic の判定に使う。駒の動きだけの練習は残さない
const practice = (id, topic) => runQuiz(() => makeQuiz(id, store.state.games, QUIZ_COUNT), topic, true);
const practiceReach = (type, topic) => runQuiz(() => makeReach(type, store.state.games, QUIZ_COUNT), topic, false);
const canReach = (c) => hasReach(c) && makeReach(c.type, store.state.games, 1).length > 0;

// 盤のマスをさわって答える問題を1つ出す。間違えたら答えを出さず、1つ聞き返して原因を決め、教えてから考え直させる。
// onSolved(picked, retry) は正解、onReveal() は「答えを見る」で呼ぶ。onCause(cause) は、同じ原因が今日何回目かを返す
function poseQuiz(t, quiz, { talk = "", onSolved, onReveal, onCause = () => 1 }) {
  let retry = false, kept = []; // kept は前の答えで合っていたマス。押し直させない
  // マスをさわって選ばせる画面。buttons は選んだマスの配列を受け取る
  function choose(pos, marks, fixed, buttons, start = []) {
    const picked = new Set(start);
    const draw = () => t.show({ pos, canMove: false, assist: NO_ASSIST, onTap: tap,
      marks: { ...marks, ...Object.fromEntries([...picked].map((p) => [p, "chosen"])) } });
    function tap(s) {
      if (s === fixed) return;
      if (!picked.delete(s)) picked.add(s);
      draw();
    }
    t.buttons(...buttons(() => [...picked]));
    draw();
  }

  function ask() {
    const { from } = quiz;
    t.say(quiz.ask, retry ? "もう一度、全部さわって答え合わせ" : "全部さわって、答え合わせ");
    t.talk(talk || (kept.length > 0 ? "合っていたマスは、選んだままです。" : "")); // 文がある画面には足さない。5行になってかくれる
    choose(quiz.pos, from ? { [from]: "asked" } : {}, from, (picked) => [btn("答え合わせ", () => judge(picked()), "main")], kept);
  }

  function judge(picked) {
    const right = picked.filter((s) => quiz.answers.includes(s) || quiz.also?.includes(s));
    kept = picked.length - right.length <= 2 ? right : []; // まちがいが多いときは残さない。全部押して当てられないように
    const result = check(quiz, picked);
    if (result?.cause) return teach(result.cause);
    if (result) return probe(result.probe);
    onSolved(picked, retry);
  }

  function probe(p) {
    t.say(p.ask, "先生からの質問");
    t.talk(p.talk);
    choose(p.pos, { [p.s]: "asked" }, p.s, (picked) => [btn("いない", () => teach(conclude(p, []))),
      btn("これで答える", () => { if (picked().length > 0) teach(conclude(p, picked())); }, "main")]);
  }

  function teach(cause) {
    const { id, type } = cause;
    store.state.causes = [...(store.state.causes ?? []), { key: newId(), date: today(), id, ...(type && { type }) }].slice(-CAUSES_MAX);
    if (!save()) return;
    const n = onCause({ id, type });
    t.say(causeName(cause), n > 1 ? `今日${n}回目。ここがわかっていません` : "たぶん、ここがわかっていません");
    t.talk(cause.text);
    t.show({ pos: cause.pos, canMove: false, assist: NO_ASSIST, marks: cause.marks });
    t.buttons(btn("答えを見る", onReveal), btn("もう一度考える", () => { retry = true; ask(); }, "main"));
  }
  ask();
}

// 答えのマスを緑で見せる
function showAnswer(t, { pos, from, reach, answers, why }, title, note, ...buttons) {
  t.say(title, "緑が答えです");
  t.talk(note + (reach ? "緑のマスが、動けるマスの全部です。" : answers.map(why).join("\n")));
  t.show({ pos, canMove: false, assist: NO_ASSIST, marks: { ...(from && { [from]: "asked" }), ...Object.fromEntries(answers.map((s) => [s, "hit"])) } });
  t.buttons(...buttons);
}

function runQuiz(make, topic, kept) {
  const quizzes = make(), found = [], startedAt = new Date().toISOString();
  let right = 0;

  function ask(index) {
    const quiz = quizzes[index], { also = [] } = quiz;
    const t = table("quiz", () => coach(topic));
    t.side.textContent = `${index + 1} / ${quizzes.length}`;
    const next = () => (index < quizzes.length - 1 ? btn("次の問題", () => ask(index + 1), "main") : btn("おわり", done, "main"));
    poseQuiz(t, quiz, {
      onSolved(picked, retry) {
        if (!retry) right++;
        showAnswer(t, quiz, retry ? "できました！" : "正解！", also.some((s) => picked.includes(s)) ? "点の小さい駒も、よく見つけました。\n" : "", next());
      },
      onReveal: () => showAnswer(t, quiz, "答え", "", next()),
      onCause({ id, type }) {
        found.push({ id, type });
        return tally(found).find((c) => c.id === id && (c.type === type || id === "facing")).n;
      },
    });
  }

  function done() {
    const [top] = tally(found);
    const detail = top ? h("div", { className: "card" }, h("b", {}, "先生の見立て"),
      h("p", {}, top.n > 1 ? `わかっていないのは「${causeName(top)}」です。今日は${top.n}回、ここで間違えました。` : `間違いの原因は「${causeName(top)}」のようです。1回だけなので、まだはっきりしません。`),
      canReach(top) ? btn(`${NAMES[top.type]}の動きを練習する`, () => practiceReach(top.type, topic), "main") : null)
      : h("p", {}, "全部見えています。対局でも、指すたびに同じところを見ましょう。");
    quizDone({ startedAt, topic, count: quizzes.length, right }, () => coach(topic),
      [btn("もう一度", () => runQuiz(make, topic, kept)), btn("直し方へ", () => coach(topic))], { detail, kept });
  }
  ask(0);
}

// 練習の1回を記録に入れる。1問ごとに呼ばれ、同じ回は上書きする
function keepQuiz(quiz) {
  const list = store.state.quizzes, i = list.findIndex((q) => q.id === quiz.id);
  if (i < 0) list.push(quiz);
  else list[i] = quiz;
  return save();
}

// 問題の終わり。結果を残し、判定がどう変わったかと、次にやることを出す。back は証拠の手から戻る先、kept が false なら残さない
function quizDone(quiz, back, rest, { detail = null, kept = true } = {}) {
  const { quizzes } = store.state, before = understand({ ...store.state, quizzes: quizzes.filter((q) => q.id !== quiz.id) });
  if (kept) {
    if (!keepQuiz({ id: newId(), ...quiz })) return;
    share.run();
  }
  const past = ROUNDS.includes(quiz.topic) && quizzes.filter((q) => q.topic === quiz.topic).length > 1 ? trendText(quizzes, quiz.topic) : "";
  show("coach", head(`${quiz.count}問のうち、${quiz.right}問を1回で正解`), detail,
    past ? h("div", { className: "card" }, h("b", {}, "前の回と合わせると"), ...past.split("\n").map((s) => h("p", {}, s))) : null, youCard(back, before), nextCard(), ...rest);
}

// ---- ホーム ----

function home() {
  drawHome();
  share.run();
}

// 受け取った記録で描き直すときは、見ている場所を動かさない
function redrawHome() {
  const y = scrollY;
  drawHome();
  scrollTo(0, y);
}

function drawHome() {
  const { state } = store;
  const pending = state.games.find((g) => g.drops === null);
  const count = todaysDrills(state.drills, today()).length;
  const file = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: () => importFile(file) });
  const cards = (passed) => { const list = [...lessons, beyond, migiBeyond].filter((l) => l.passed() === passed); return list.length > 0 ? [h("h2", {}, "戦法の練習"), ...list.map((l) => l.card())] : []; };
  const you = youCard(home);
  show("home",
    h("h1", {}, "将棋トレーナー", h("small", { className: "version" }, versionLine().join("　"))),
    nextCard(),
    you ? h("details", {}, h("summary", {}, "わかった所と、まだの所"), you) : null,
    ...cards(false),
    levelCard(),
    playButton(),
    h("h2", {}, "短い対局"),
    btn("成り駒将棋を指す", nari.begin),
    btn("飛車先を守る対局を指す", file8.begin),
    h("h2", {}, "受け方の練習"),
    btn("王手の受けを選ぶ練習をする", reply.begin),
    btn("詰めろに気づく練習をする", threat.begin),
    btn("取られそうな駒を助ける練習をする", rescue.begin),
    h("h2", {}, "終盤の練習"),
    btn("どちらの玉が先に詰むかをくらべる", race.begin),
    btn("やさしい5手詰を解く", tsume.choose),
    ...(middle.any() ? [h("h2", {}, "中盤の練習"), btn("次に何をするかを考える", middle.begin)] : []),
    ...cards(true),
    pending ? btn("解析の続き", () => analysis(pending), "main") : null,
    count > 0 ? btn(`今日のドリル（${count}問）`, () => drills(), "main") : null,
    history.any() ? btn("過去の対局", history.open) : null,
    h("details", { open: !history.any() }, h("summary", {}, "使い方"), h("ol", {},
      h("li", {}, "対局する。負けてもかまいません。"),
      h("li", {}, "終わると、悪かった手を盤で1手ずつ説明します。勝つとレベルが上がり、相手も強くなります。"),
      h("li", {}, "悪かった手の直前から、ドリルで指し直します。日をあけてまた出ます。")),
      h("p", {}, "「4四」は、盤の上の数字4と、右の漢字の四が交わるマスです。")),
    share.card(),
    needsExport(state, today()) && !share.settled() ? h("p", { className: "warn" }, "最後の書き出しから7日以上たっています。書き出しておくと、データが消えても戻せます。") : null,
    h("div", { className: "row" }, btn("書き出し", exportFile), btn("読み込み", () => file.click())),
    btn("改変履歴", versions),
    file);
}

function versions() {
  show("history", head("改変履歴"),
    ...VERSIONS.map(({ changes }, i) => h("div", { className: "card" }, h("b", {}, versionLine(i)[0]), h("p", {}, versionLine(i)[1]), h("ul", {}, ...changes.map((c) => h("li", {}, c))))));
}

// 序盤の案内を出す戦法。最後に練習したもので、合格するまで。なければ null
const guided = () => {
  const tactic = TACTICS.find((x) => x.id === (store.state.practices.at(-1)?.base ?? store.state.practices.at(-1)?.tactic)) ?? BOGIN;
  return store.state[tactic.id].passed === null ? tactic : null;
};

// 対局の前に、案内を出すかを選ぶ。まだ練習していない人には訊かず、これまでどおり出す
function chooseGuide() {
  const tactic = guided();
  if (!tactic || store.state.practices.length === 0) return startGame();
  const name = COURSES[tactic.id];
  show("coach", head("対局を始める"), h("div", { className: "card" }, h("b", {}, `${name}の案内を出しますか？`),
    h("p", {}, `${name}は、最後に練習した攻め方です。案内を出すと、始めの${GOAL_MOVES}手まで、次に動かす場所を緑の枠で見せます。`),
    h("p", {}, "案内なしなら、好きなように指せます。")),
    btn(`${name}の案内つきで始める`, () => startGame(), "main"),
    btn("案内なしで始める", () => startGame([], { level: level().level, guide: false })));
}

function startGame(moves = [], rated = { level: level().level }) {
  store.state.firstUsed ??= today();
  store.state.current = { id: newId(), startedAt: new Date().toISOString(), moves, assist: false,
    ...rated, result: null, by: null, evals: [], drops: null, log: [] };
  if (save()) game();
}

// 練習の局面から、ふつうの対局として続ける。途中から始めるので level を付けず、レベルの判定に数えない
const continueGame = (moves) => startGame(moves, {});

function exportFile() {
  let text;
  if (!save(() => { text = store.exportText(today()); })) return;
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  h("a", { href: url, download: `shogi-trainer-${today()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  home();
}

async function importFile(input) {
  const [file] = input.files;
  input.value = "";
  if (!file) return;
  let next;
  try {
    next = parseImport(await file.text());
  } catch (e) {
    return setNotice(e.message);
  }
  const count = `対局${next.games.length}局とドリル${next.drills.length}問`, linked = share.linked();
  if (!confirm(linked ? `${count}のうち、足りない分だけを足します。` : `${count}を読み込みます。今のデータはすべて置き換わります。`)) return;
  setNotice("");
  if (save(() => store.replaceWith(linked ? share.merged(next) : next))) home();
}

// ---- 盤のある画面の共通部分 ----

// 上の行、盤、下のボタンを並べる。操作は返した部品から差し替える
function table(name, onHome) {
  const title = h("div", { className: "title", role: "status" });
  const side = h("div", { className: "side" });
  const talk = h("p", { className: "talk", role: "status" });
  const area = h("div", { className: "table" });
  const bar = h("div", { className: "bar" });
  const id = show(name, h("div", { className: "top" }, btn("ホーム", onHome), title, side), talk, area, bar);
  let picked = null, extras = [];
  const go = h("button", { type: "button", className: "main", disabled: true }, "指す");
  const reset = btn("選び直す", () => { board.clear(); pick(null); });
  const askBar = () => bar.replaceChildren(...(picked || extras.length === 0 ? [reset] : extras), go);
  function pick(usi) {
    picked = usi;
    go.disabled = !usi;
    askBar();
  }
  const board = createBoard(area, pick);
  return {
    id, side,
    say: (main, sub = "") => title.replaceChildren(h("b", {}, main),
      store.full ? h("small", { className: "warn" }, "保存できません。ホームで書き出しを") : h("small", {}, sub)),
    talk: (text) => { talk.classList.remove("short"); talk.textContent = text; talk.scrollTop = 0; }, // 文章があるあいだ、盤は小さくなる
    buttons(...children) { bar.classList.remove("choices"); bar.replaceChildren(...children); },
    choices(...children) { this.buttons(...children); bar.classList.add("choices"); talk.classList.add("short"); }, // 6つまで。2段に並べる
    show(view) { picked = null; go.disabled = true; board.show(view); },
    mark: board.mark,
    // 「指す」を広くとるため、左のボタンは入れ替える。手を選ぶ前は extra、選んだ後は「選び直す」
    ask(onMove, ...extra) {
      go.onclick = () => { if (picked) onMove(picked); };
      extras = extra.filter(Boolean);
      askBar();
    },
    engineFailed(retry) {
      this.say("エンジンが止まりました");
      bar.replaceChildren(btn("もう一度", retry, "main"));
    },
  };
}

// ---- 対局 ----

// asked は、説明を見るかをもう訊いた手数。同じ手で二度訊かない。first があれば、すぐにその手を指す
function game(asked = 0, first = null) {
  const current = store.state.current;
  const strength = current.level ?? current.foe ?? level().level; // 練習の続きには level がない
  const t = table("game", home);
  let assist = false;
  const tactic = current.guide === false ? null : guided();
  let told = null; // この番で案内する目標と、調べたときの手数
  let ready = null; // 自分の番のあいだに調べておく、今の局面の候補。指した手とくらべる
  if (slips.id !== current.id) slips = { id: current.id };

  const toggle = btn("", () => {
    assist = !assist;
    if (assist && !current.assist) {
      current.assist = true;
      if (!save()) return;
    }
    turn();
  });
  t.side.append(toggle);

  function draw(canMove) {
    toggle.textContent = `補助 ${assist ? "オン" : "オフ"}`;
    toggle.disabled = !canMove;
    t.show({ pos: positionFrom(current.moves), canMove, assist: canMove && assist ? FULL_ASSIST : NO_ASSIST, lastMove: current.moves.at(-1) });
  }

  // 指し手を加える。続けられるなら true
  function add(usi) {
    current.moves.push(usi);
    const end = gameEnd(current.moves);
    if (end) return finish(end);
    return save();
  }

  function finish({ result, by }) {
    delete current.guide; // 対局のあいだだけ使う
    Object.assign(current, { result, by });
    store.state.games.push(current);
    store.state.current = null;
    if (!save()) return false;
    share.run();
    if (by === "resign") { analysis(current); return false; }
    draw(false);
    t.say(RESULTS[result], REASONS[by]);
    t.buttons(btn("振り返る", () => analysis(current), "main"));
    return false;
  }

  function turn() {
    if (current.moves.length % 2 === 1) return reply();
    draw(true);
    t.talk("");
    t.say(`${current.moves.length + 1}手目・あなたの番`, lastMoveText(current.moves));
    askMove(btn("投了", resign), current.moves.length > 1 && btn("今の手\nを解説", reviewLast), btn("ヒント", () => { hinting = current.id; showHint(); }));
    const n = current.moves.length;
    ready = { n, top: null, lines: engine.search([...current.moves], SEARCH).then((r) => r.lines, () => null) };
    const mine = ready;
    mine.lines.then((lines) => { mine.top = lines?.[0].score ?? null; });
    if (hinting === current.id) return showHint();
    if (!tactic || n > GOAL_MOVES * 2) return;
    if (n < GOAL_MOVES * 2) return showGoal();
    t.say(`${n + 1}手目・あなたの番`, `${COURSES[tactic.id]}の案内は終わり`);
    t.talk(`案内はここまでです。ここからは、上から順に見ます。\n${ORDER}`);
  }

  const askMove = (...extra) => t.ask((usi) => {
    if (assist) note(current, { t: "help", ply: current.moves.length });
    if (add(usi)) reply();
  }, ...extra);

  // 勝っているのに、次の手がわからなくて投了することがある。そのときは、先に知らせる
  function resign() {
    const good = ready?.top && toCp(ready.top) >= MIDDLE_EDGE;
    if (confirm(good ? `${sideText(ready.top)}\n「ヒント」を見ながら、続けることもできます。\nそれでも投了しますか？` : "投了しますか？")) finish({ result: "lose", by: "resign" });
  }

  // 対局を moves の盤までもどす。usi があれば、もどした盤でその手を指す
  // found は、もどす手を調べた答え。もどした手も記録に残し、分析に使う
  function takeBack(moves, found, usi) {
    const { move, kind, drop, best, line, bad, scores: [before, after] } = found, ply = moves.length;
    note(current, { t: "undo", ply, moves: current.moves.slice(0, ply + 1), ...(bad && { drop: { move, kind, drop, best, line }, before, after }) });
    note(current, { t: "help", ply });
    current.foe ??= strength;
    delete current.level; // やり直した対局は、レベルの判定に数えない
    Object.assign(current, { moves: [...moves], assist: true });
    if (save()) game(usi ? moves.length + 1 : 0, usi);
  }
  const redoNote = () => (current.level ? "指し直すと、レベルに数えません。前の手は記録に残ります。" : "");
  const redoButton = (moves, found, usi) => btn("この手で\n指し直す", () => takeBack(moves, found, usi), "main");
  const log = (event) => { note(current, event); save(); };

  // 戦法の案内、続けるかの見分け、次の目標。lines は今の盤の候補
  async function planNow(moves, lines, isLeft) {
    const pos = positionFrom(moves), n = moves.length, now = tacticOn(pos, n < GOAL_MOVES * 2 ? tactic : null);
    if (now && (told?.n !== n || told.tactic !== now)) {
      const search = (...args) => { if (isLeft()) throw new Left(); return engine.search(...args); };
      told = { n, tactic: now, ...await guide(now, moves, lines, { search }) };
    }
    return { ...planTurn(moves, lines, now, told), tactic: now };
  }
  const judgeKey = (v) => `${current.id} ${v.file} ${v.go}`;

  // 手を評価する前に、何をねらったかを訊く。ねらいが盤に合うか、手がねらいに合うかを話してから、then のボタンを出す
  function askAim(teach, moves, usi, work, then) {
    const answer = work(); // 答えを選んでいるあいだに調べる
    answer.catch(() => {});
    teach.show({ pos: positionFrom([...moves, usi]), canMove: false, assist: NO_ASSIST, lastMove: usi });
    teach.say("何をねらって指しましたか？", `${moves.length + 1}手目`);
    teach.talk(describe(positionFrom(moves), usi));
    teach.choices(...Object.entries(AIMS).map(([aim, name]) => btn(name, async () => {
      teach.say("調べています", "少し待ってください");
      teach.buttons();
      let found, plan;
      try { ({ found, plan } = await answer); } catch {
        if (teach.id === visit) teach.engineFailed(() => askAim(teach, moves, usi, work, then));
        return;
      }
      if (teach.id !== visit) return;
      const served = serves(moves, usi, aim, plan.tactic), { title, text } = gradeAim(aim, served, plan.aim, found.bad);
      log({ t: "aim", ply: moves.length, aim, ok: served.ok, goal: plan.aim.id });
      teach.show({ pos: positionFrom(moves), canMove: false, assist: NO_ASSIST, lastMove: moves.at(-1), marks: plan.aim.marks });
      teach.say(title, "指す前の盤です");
      teach.talk(text);
      teach.buttons(...then(found, served));
    })));
  }
  const planFor = async (moves, lines, teach) => planNow(moves, lines ?? (await engine.search(moves, SEARCH)).lines, () => teach.id !== visit);

  // 何をすればよいかを、1段ずつくわしく出す。盤はそのまま指せる。閉じるまで、次の番にも1段目を出す
  async function showHint() {
    const n = current.moves.length, moves = [...current.moves], left = () => t.id !== visit || current.moves.length !== n || hinting !== current.id;
    const close = btn("ヒントを\n閉じる", () => { hinting = null; turn(); });
    t.say(`${n + 1}手目・あなたの番`, "ヒントを調べています");
    t.talk("この盤で何をすればよいか、調べています。\n待たずに指すこともできます。");
    askMove(close);
    const lines = await ready.lines;
    if (left()) return;
    let plan = null;
    try { if (lines) plan = await planNow(moves, lines, left); } catch { /* 下で知らせる */ }
    if (left()) return;
    if (!plan) return t.talk("調べられませんでした。「ヒントを閉じる」を押して、もう一度「ヒント」を押してください。");
    const { aim, verdict } = plan, steps = makeHint(moves, aim), side = sideText(lines[0].score).replace("今は、", "").replace("。", "");
    const put = (sub, { text, marks }, ...buttons) => {
      t.say(`${n + 1}手目・あなたの番`, sub);
      t.talk(text);
      t.mark(marks);
      askMove(close, ...buttons);
    };
    const step = (i) => {
      const last = i === steps.length - 1;
      if (last) current.assist = true; // 指す手まで見た対局は、レベルに数えない
      note(current, { t: "hint", ply: n, goal: aim.goal, step: i + 1 });
      if (!save()) return;
      put(`ヒント ${i + 1} / ${steps.length}　${last ? "レベルに数えません" : side}`, steps[i], !last && btn(i === 0 ? "そのための\n一手は？" : "指す手を\n見る", () => step(i + 1)));
    };
    const was = judgedAt[current.id], next = btn("次の目標\nを見る", () => step(0));
    if (verdict) judgedAt = { [current.id]: { ...was, push: verdict.push } };
    // 前の番に攻める手をすすめて、今はすすめないとき。だまって目標を変えない
    if (verdict?.wait && was?.push) return put("先に、することがあります", { text: tellWait(verdict, moves, aim), marks: {} }, next);
    if (verdict?.once) return put("この1手だけ、進みます", tellOnce(verdict), next);
    if (!verdict?.ask || (was?.key === judgeKey(verdict) && (verdict.push || !was.push))) return step(0);
    // 続けるか変えるかを、先に自分で見分けてもらう
    const told2 = (sub) => { judgedAt = { [current.id]: { key: judgeKey(verdict), verdict, push: verdict.push } }; put(sub, tellJudge(verdict, was?.verdict), next); };
    if (was?.key === judgeKey(verdict)) return told2("続けるか、変えるか"); // 一度進んだあと、また足りない。同じ問いは出さずに言う
    const pick = (go) => btn(go ? "続ける" : "変える", () => {
      const right = go === verdict.go;
      note(current, { t: "judge", ply: n, right });
      if (save()) told2(right ? "正解です" : `答えは「${verdict.go ? "続ける" : "変える"}」です`);
    });
    put("続けるか、変えるか", askJudge(verdict), pick(true), pick(false));
  }

  // 序盤は次の目標を出す。待たずに指せるように、わかってから足す
  async function showGoal() {
    const n = current.moves.length, moves = [...current.moves];
    const left = () => t.id !== visit || current.moves.length !== n;
    let plan;
    try {
      const lines = await ready.lines;
      if (left() || !lines) return;
      plan = await planNow(moves, lines, left);
    } catch {
      return; // 目標が出なくても対局は続けられる
    }
    if (left() || hinting === current.id) return;
    const { aim, verdict } = plan;
    t.say(`${n + 1}手目・あなたの番`, `${plan.tactic?.goals[aim.goal] && !aim.urgent ? `${COURSES[plan.tactic.id]}の` : ""}次の目標：${aim.name}`);
    if (verdict?.ask && ![judgedAt[current.id]?.key, nudged].includes(judgeKey(verdict))) {
      nudged = judgeKey(verdict);
      t.talk(`${verdict.file}の攻めを、続けるか変えるかの、見分けどきです。\n「ヒント」を押すと、いっしょに数えられます。`);
    }
    t.mark(aim.marks);
  }

  // 自分が最後に指した手を調べて、どこが悪かったかを説明する。相手はもう指し返している
  function reviewLast() {
    const upTo = current.moves.slice(0, -1), moves = upTo.slice(0, -1);
    const back = () => game();
    const teach = table("teach", home);
    teach.side.append(btn("対局へ", back));
    askAim(teach, moves, upTo.at(-1), async () => {
      const found = await reviewMove(upTo, engine);
      return { found, plan: await planFor(moves, null, teach) };
    }, (found, served) => [btn("もどさず\n続ける", back, found.bad || !served.ok ? "" : "main"),
      ...(found.bad ? [btn("ためしてみる", () => whatIf(teach, moves, found, (usi) => [btn("もどさず\n続ける", back), ...(usi ? [redoButton(moves, found, usi)] : [])], { note: redoNote(), log }), "main")]
        : served.ok ? [] : [btn("1手もどす", () => takeBack(moves, found), "main")])]);
  }

  async function reply() {
    draw(false);
    t.talk(hinting === current.id ? "相手の手を待っています。" : ""); // ヒントのあいだ、盤の大きさを1手ごとに変えない
    t.say("相手が考えています");
    t.buttons();
    const ply = current.moves.length - 1;
    let usi, drop = null, options = null;
    try {
      const { lines } = await engine.search(current.moves, { nodes: OPPONENT_NODES, multipv: CANDIDATES });
      usi = chooseMove(positionFrom(current.moves), lines, strength);
      if (ready?.n === ply) options = await ready.lines;
      if (asked !== current.moves.length) drop = await spotSlip(current.moves, lines[0], engine, options?.[0]);
    } catch {
      if (t.id === visit) t.engineFailed(reply);
      return;
    }
    if (t.id !== visit) return;
    const go = () => { t.talk(""); if (add(usi)) turn(); };
    if (drop?.kind) return offer(drop, options, go);
    if (drop && options) slips = { id: current.id, ...noteSlip(slips, ply) };
    const lost = drop && options && slips.stop ? explainStuck(current.moves.slice(0, -1), drop, options, slips.stop) : null;
    if (lost && !lost.vague) stuck(lost, drop, go); // 理由を見せられないときは、止めない
    else go();
  }

  // 続けて悪くなったら止めて、見る順番を教える。駒が取られそうだったときは、先に盤をさわって見つけてもらう
  function stuck({ goal, title, steps }, drop, go) {
    const moves = current.moves.slice(0, -1), pos = positionFrom(moves);
    const resume = () => game(current.moves.length);
    const redo = () => takeBack(moves, drop);
    t.say("ちょっと待ってください", "相手はまだ指していません");
    t.talk("この何手か、もっと良い手が続けてありました。\n何をすればよいか、いっしょに見ますか？ 見たあと、続きから指せます。");
    t.buttons(btn("このまま続ける", go), btn("いっしょに見る", () => {
      const teach = table("teach", home);
      const rest = () => playSteps(teach, moves, { title, steps: steps.slice(2) }, null, [btn("続きを指す", resume), btn("指し直す", redo, "main")]);
      const quiz = goal === "defend" && !pos.checked && takeable(passed(pos)).length > 0 ? targetQuiz(pos) : null;
      const look = () => poseQuiz(teach, quiz, { talk: "見る所3です。次に相手に取られると損する、あなたの駒を全部さわってください。",
        onSolved: (_, retry) => showAnswer(teach, quiz, retry ? "できました！" : "見えています", "", btn("次へ", rest, "main")),
        onReveal: () => showAnswer(teach, quiz, "答え", "", btn("次へ", rest, "main")) });
      playSteps(teach, moves, { title, steps: steps.slice(0, 2) }, resume, [btn("次へ", quiz ? look : rest, "main")]);
    }, "main"));
  }

  // 終局を待たずに説明を見るか訊く
  function offer(drop, options, go) {
    t.say("ちょっと待ってください", "相手はまだ指していません");
    t.talk(`${OFFER[drop.kind]}\n盤で、ためしてみますか？ そのあと、指し直せます。\n${redoNote()}`);
    const moves = current.moves.slice(0, drop.ply);
    t.buttons(btn("このまま\n続ける", go), btn("1手もどす", () => takeBack(moves, drop)), btn("ためしてみる", () => {
      const teach = table("teach", home);
      const resume = () => game(current.moves.length);
      teach.side.append(btn("対局へ", resume));
      askAim(teach, moves, drop.move, async () => ({ found: drop, plan: await planFor(moves, options, teach) }), () => [btn("次へ", () => whatIf(teach, moves, drop, (usi) => [
        btn("終わる\n（負け）", () => finish({ result: "lose", by: "resign" })), btn("もどさず\n続ける", resume), ...(usi ? [redoButton(moves, drop, usi)] : [])], { note: redoNote(), log }), "main")]);
    }, "main"));
  }

  if (!first) turn();
  else if (add(first)) reply();
}

function lastMoveText(moves) {
  if (moves.length === 0) return "";
  return `相手: ${moveName(positionFrom(moves.slice(0, -1)), moves.at(-1))}`;
}

// ---- 解析と結果 ----

// 解析中は画面に触らないので、端末が自動でロックして止まるのを防ぐ。使えない端末ではそのまま進める
async function keepAwake(work) {
  const lock = await navigator.wakeLock?.request("screen").catch(() => null);
  try { return await work(); } finally { lock?.release().catch(() => {}); }
}

// back があれば、過去の対局の一覧から開いた
function analysis(g, back) {
  const progress = h("p", { role: "status" }, "解析の準備中");
  const id = show("result", head(RESULTS[g.result]), progress, h("p", {}, "途中で閉じても、続きから再開できます。"));
  let added = [];

  const run = () => keepAwake(() => analyzeGame(g, engine, (done, total) => {
    if (!store.state.games.includes(g)) throw new Left(); // 解析中に別のデータを読み込んだ
    if (g.drops) { // 結果とドリルは一度に保存する
      added = makeDrills(g, store.state.drills, today(), CONCEPTS[weaknesses()[0]?.id]?.kind);
      store.state.drills.push(...added);
    }
    if (id === visit) progress.textContent = `解析中 ${done} / ${total}`;
    if (!save() || (id !== visit && !g.drops)) throw new Left();
  }));

  // 前の解析が止まりきる前に始めると、同じ局面を二重に数えてしまう
  lastAnalysis = lastAnalysis.then(() => (id === visit && !g.drops ? run() : null)).then(
    () => { share.run(); if (id === visit) result(g, added.length, back); },
    (e) => {
      if (e instanceof Left || id !== visit) return;
      progress.textContent = "エンジンが止まりました";
      progress.after(btn("もう一度", () => analysis(g, back), "main"));
    });
}

function result(g, addedCount = 0, back) {
  // 理由を盤で見せられない手は、言わない。手順を残していない前の版の対局は、開いたときに調べる
  const picked = pickForReview(g.drops.filter((d) => !d.line || !explain(g.moves.slice(0, d.ply), d).vague));
  const teach = (i) => lesson(picked.map((drop) => ({ g, drop })), i, () => result(g, 0, back));
  // この対局が最後なら、その前と比べてレベルの上がり下がりを知らせる
  const { games } = store.state;
  const now = level().level, before = games.at(-1) === g ? judgeLevel(games.slice(0, -1)).level : now;
  const ready = todaysDrills(store.state.drills, today()).length;
  const changed = games.at(-1) === g ? understand({ ...store.state, games: games.slice(0, -1) }) : null;
  const label = (d) => explain(g.moves.slice(0, d.ply), { best: [], line: [], ...d }).title;
  const items = picked.map((d, i) => {
    const el = btn("", () => teach(i));
    el.append(h("b", {}, label(d)), h("small", {}, `${d.ply + 1}手目 ${moveName(positionFrom(g.moves.slice(0, d.ply)), d.move)}`));
    return el;
  });
  show("result",
    head(RESULTS[g.result], back && btn("過去の対局へ", back)),
    now === before ? null : h("p", { className: "card" }, h("b", {}, now > before ? `レベル${now}に上がりました！` : `レベル${now}に下がりました`),
      now > before ? "次は、もう少し強い相手です。" : "次は、もう少し弱い相手です。ドリルで弱点を直してから、また上がりましょう。"),
    picked.length === 0 ? h("p", {}, g.drops.length > 0 ? "1手か2手先を見ればわかる、悪い手はありませんでした。" : "大きく悪い手はありませんでした。") : h("p", {}, "この対局で悪かった手です。盤で、自分で指しながら確かめます。"),
    picked.length > 0 ? h("div", { className: "list" }, ...items) : null,
    picked.length > 0 ? btn("ためしてみる", () => teach(0), "main") : null,
    undone(g).length > 0 ? h("p", {}, `対局中にもどした悪い手は、${undone(g).length}手です。これも、苦手な所をさがすのに使います。`) : null,
    youCard(() => result(g, 0, back), changed),
    nextCard(),
    levelCard(),
    addedCount > 0 ? h("p", {}, `ドリルに${addedCount}問加えました。`) : null,
    ready > 0 ? btn(`今日のドリル（${ready}問）`, () => drills()) : null);
}

// 説明を1画面ずつ見せる。back は最初の画面の「戻る」、ending は最後の画面のボタン
function playSteps(t, moves, { title, steps }, back, ending) {
  function step(i) {
    const { moves: at, text, marks } = steps[i];
    t.show({ pos: positionFrom(at), canMove: false, assist: NO_ASSIST, lastMove: at.at(-1), arrow: !marks && at.length !== moves.length, marks });
    t.say(title, `説明 ${i + 1} / ${steps.length}`);
    t.talk(text);
    if (i === steps.length - 1) t.buttons(...ending);
    else t.buttons(...(i > 0 || back ? [btn("戻る", () => (i === 0 ? back() : step(i - 1)))] : []), btn("次へ", () => step(i + 1), "main"));
  }
  step(0);
}

// 悪かった手を1つずつ、盤を動かしながら説明する
function lesson(items, index, back) {
  const t = table("teach", home);
  const { g, drop } = items[index];
  const moves = g.moves.slice(0, drop.ply);
  t.side.append(btn("もどる", back));

  async function start() {
    t.show({ pos: positionFrom(moves), canMove: false, assist: NO_ASSIST, lastMove: moves.at(-1) });
    if (!drop.line) {
      t.say("手順を調べています…");
      t.buttons();
      let filled;
      try {
        filled = await fillLines(g, drop, engine);
      } catch {
        if (t.id === visit) t.engineFailed(start);
        return;
      }
      if (t.id !== visit) return;
      Object.assign(drop, filled);
      if (!save()) return;
    }
    whatIf(t, moves, drop, () => [btn("もどる", back),
      index < items.length - 1 ? btn("次の悪かった手", () => lesson(items, index + 1, back), "main") : btn("おわり", home, "main")], { log: (event) => { note(g, event); save(); } });
  }
  start();
}

// ---- ドリル ----

function drills() {
  const queue = todaysDrills(store.state.drills, today());
  if (queue.length === 0) return home();
  problem(queue, 0);
}

function problem(queue, index) {
  const drill = queue[index];
  const t = table("drill", home);
  const assist = assistFor(drill.stage);
  const legend = [assist.threatened && "赤: 取られる駒", assist.attacks && "薄い赤: 相手の利き"].filter(Boolean).join("　");
  let missed = false;
  let studied = null; // 問題の局面を調べ直した結果。判定と答えで同じものを使う
  let look = null; // 間違えたあとに見る所
  t.side.textContent = `${index + 1} / ${queue.length}`;

  const last = index === queue.length - 1;
  const next = () => btn(last ? "おわり" : "次の問題", () => (last ? home() : problem(queue, index + 1)), "main");
  const view = (moves) => t.show({ pos: positionFrom(moves), canMove: false, assist: NO_ASSIST, lastMove: moves.at(-1), arrow: true });
  const drop = store.state.games.flatMap((g) => [g, ...undone(g)]).find((g) => `${g.id}-${drill.moves.length}` === drill.id)?.drops?.find((d) => d.ply === drill.moves.length);
  const talkMove = (moves) => describe(positionFrom(moves.slice(0, -1)), moves.at(-1));

  function ask() {
    t.talk(look?.text ?? hint(level().level, drill, drop)); // 読みながら、すぐ指せる
    t.show({ pos: positionFrom(drill.moves), canMove: true, assist, lastMove: drill.moves.at(-1), ...(look && { marks: look.marks }) });
    t.say("ここで指す手は？", legend);
    t.ask(judge, missed ? btn("答えを見る", answer) : null);
  }

  // 結果を残すのは最初の答えだけ
  function record(correct) {
    if (missed) return true;
    const list = store.state.drills;
    const i = list.findIndex((d) => d.id === drill.id);
    list[i] = recordAnswer(list[i], correct, today());
    if (!save()) return false;
    share.run();
    return true;
  }

  const study = async () => (studied ??= await studyDrill(engine, drill));

  async function judge(usi) {
    const moves = [...drill.moves, usi];
    view(moves);
    t.say("判定中…");
    t.buttons();
    let correct = true, after = null;
    if (legalMoves(positionFrom(moves)).length > 0) { // なければ詰ませたので正解
      try {
        ({ correct, after } = await gradeMove(engine, drill, await study(), usi));
      } catch {
        if (t.id === visit) t.engineFailed(() => judge(usi));
        return;
      }
      if (t.id !== visit) return;
    }
    if (!record(correct)) return;
    if (!correct) {
      missed = true;
      return showWhy(usi, after);
    }
    const now = store.state.drills.find((d) => d.id === drill.id);
    t.talk(`${talkMove(moves)}\n${GOOD[drill.kind]}`);
    t.say("正解！", now.graduated ? "この問題は卒業です" : `次は${now.due.slice(5).replace("-", "/")}に出ます`);
    t.buttons(next());
  }

  // 相手の手だけを見せて、自分の手を選んでためす。指し直すと、問題の盤へ戻る。答えは言わない
  function showWhy(usi, after) {
    const line = playable([...drill.moves, usi], after.pv);
    const wrong = { ply: drill.moves.length, move: usi, kind: wrongKind(drill, [usi, ...line], after), best: [], line, hide: true };
    // 手順だけで理由が言えないときは、答えの手とくらべて言う。答えは見せない
    if (explain(drill.moves, wrong).vague) wrong.best = playable(drill.moves, studied.top.pv);
    look = clue(drill.moves, studied.top, drill.kind);
    if (line.length > 0 && wrong.kind !== "missedMate") return whatIf(t, drill.moves, wrong, () => [], { retry: ask, title: "不正解" });
    const why = explain(drill.moves, wrong); // 相手の手がないときや、詰みを逃したときは、ためす手がないので説明する
    why.steps.push({ moves: drill.moves, ...look });
    playSteps(t, drill.moves, { ...why, title: `不正解：${why.title}` }, ask, [btn("もう一度指す", ask, "main")]);
  }

  async function answer() {
    t.say("答えを調べています…");
    t.buttons();
    let best;
    try {
      best = (await study()).top.pv[0];
    } catch {
      if (t.id === visit) t.engineFailed(answer);
      return;
    }
    if (t.id !== visit) return;
    view([...drill.moves, best]);
    t.say(`答えは ${moveName(positionFrom(drill.moves), best)}`);
    t.talk(`${talkMove([...drill.moves, best])}\n${GOOD[drill.kind]}`);
    t.buttons(next());
  }

  ask();
}

// ---- 戦法の練習 ----

const practiceUi = { h, btn, head, show, table, playSteps, poseQuiz, showAnswer, save, home, engine, today, continueGame,
  keepQuiz, state: () => store.state, isCurrent: (id) => id === visit, share: () => share.run(), quizDone, follow: (moves, id) => (id === "migi" ? migiFollow : follow).from(moves) };
const lessons = TACTICS.map((tactic) => createPractice(practiceUi, tactic));
const follow = createFollow(practiceUi);
const migiFollow = createFollow(practiceUi, "migi");
const whatIf = createWhatIf(practiceUi);
const middle = createMiddle({ ...practiceUi, whatIf });
const threat = createThreat(practiceUi);
const race = createRace(practiceUi);
const tsume = createTsume(practiceUi);
const reply = createReply(practiceUi, () => tryEscape());
const rescue = createSave(practiceUi);
const nari = createNari(practiceUi);
const file8 = createFile8(practiceUi);
// 「次はこれ」から始める練習。鍵は understand.mjs の TOPICS の id
const rounds = {
  save: { about: "取られそうな駒を、どう助けるか。5問で選びます。", begin: rescue.begin },
  threat: { about: "放っておくと詰まされる盤かを見分けて、受けます。5問です。", begin: threat.begin },
  reply: { about: "王手の受けを、何通りかの中から選びます。5問です。", begin: reply.begin },
  middle: { about: "あなたの対局の盤で、有利か不利か、何をするかを考えます。", begin: middle.begin },
  race: { about: "詰ます、受ける、攻めるのどれかを、5問で決めます。", begin: race.begin },
  nari: { about: "始めの盤から、取られない成り駒を先に作る短い対局です。", begin: nari.begin },
  file8: { about: "相手が8筋を攻めてくる短い対局です。破られずに守ります。", begin: file8.begin },
  tsume: { about: "あなたの3回の王手で詰ませる問題を、5問解きます。", begin: tsume.choose },
};

// 右四間飛車を覚えたあとの1つ
const migiBeyond = {
  passed: migiFollow.passed,
  card: () => h("div", { className: "card" }, h("b", {}, "右四間飛車のその先"),
    h("p", {}, `右四間飛車が成功した盤から、相手の玉を詰ますまで指します。${migiFollow.passed() ? "合格しています。" : `今は段階${migiFollow.stage()} / ${FOLLOW_LAST}です。`}`),
    btn("右四間の続きを指す", migiFollow.begin)),
};

// 棒銀を覚えたあとの2つ。合格の前でも、自分で選んで練習できる
const beyond = {
  quiz: { about: "銀で攻め続けるか、攻め方を変えるか。5問で見分けます。", begin: createSwitch(practiceUi).begin },
  follow: { about: "棒銀が成功した盤から、相手の玉を詰ますまで指します。", begin: follow.begin },
  passed: () => follow.passed() && settle([], store.state.quizzes.filter((q) => q.topic === SWITCH)).status === "known",
  card: () => h("div", { className: "card" }, h("b", {}, "棒銀のその先"),
    h("p", {}, beyond.quiz.about), btn("続けるか変えるかを見分ける", beyond.quiz.begin),
    h("p", {}, `${beyond.follow.about}${follow.passed() ? "合格しています。" : `今は段階${follow.stage()} / ${FOLLOW_LAST}です。`}`), btn("成功の続きを指す", beyond.follow.begin)),
};

const share = createShare({ h, btn, show, home, redraw: redrawHome, isHome: () => app.dataset.screen === "home", save, setNotice, store: () => store });

const history = createHistory({ h, btn, head, show, home, table, playSteps, state: () => store.state, result, analysis });

// ---- 起動 ----

function start() {
  try {
    store = new Store(localStorage);
  } catch {
    show("blocked", h("h1", {}, "保存できない設定です"), h("p", {}, "プライベートブラウズをやめるか、このサイトのデータ保存を許可してください。"));
    return;
  }
  if (store.recovered) notice = "保存データが壊れていたので、控えを残して新しく始めます。書き出したファイルがあれば読み込んでください。";
  share.open();
  home();
}

// ホーム画面から開くと、iOS 26 では時計の帯がページに重なる。帯の高さ（env）は0と返る不具合の報告があるので、決めた高さを空ける
const TOP = navigator.standalone || matchMedia("(display-mode: standalone)").matches ? 32 : 0;
document.body.style.paddingTop = `${TOP}px`;

// 画面は375×553に収まるように作ってあるので、iPad では収まる範囲で全体を大きくする
const fit = () => { app.style.zoom = innerWidth >= 700 ? Math.max(1, Math.min(innerWidth / 375, (innerHeight - TOP) / 553)) : 1; };
addEventListener("resize", fit);
fit();

start();
