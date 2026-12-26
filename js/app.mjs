import { ANALYSIS_MS, CANDIDATES, OPPONENT_NODES, PUNISH_PLIES } from "./config.mjs";
import { analyzeGame } from "./analyze.mjs";
import { createBoard, moveName } from "./board.mjs";
import { assistFor, gradeMove, localDate, makeDrills, recordAnswer, studyDrill, todaysDrills } from "./drill.mjs";
import { browserFactory, Engine } from "./engine.mjs";
import { ensureIsolated } from "./isolate.mjs";
import { chooseMove } from "./opponent.mjs";
import { gameEnd, legalMoves, positionFrom } from "./rules.mjs";
import { needsExport, parseImport, Store } from "./store.mjs";

const NO_ASSIST = { attacks: false, threatened: false };
const FULL_ASSIST = { attacks: true, threatened: true };
const KINDS = { mated: "詰まされる手", missedMate: "詰みの見逃し", material: "駒損" };
const RESULTS = { win: "あなたの勝ち", lose: "あなたの負け", draw: "引き分け" };
const REASONS = { mate: "詰み", repetition: "千日手", maxMoves: "手数の上限" };

const app = document.querySelector("#app");
const engine = new Engine(browserFactory);
const today = () => localDate(new Date());
let store;
let visit = 0; // 画面を移るたびに増やす。前の画面で頼んだ処理の結果を捨てるために使う
let notice = ""; // ホームに出す一度きりのお知らせ
let lastAnalysis = Promise.resolve();

class Left extends Error {} // 画面を離れたので処理をやめる

function h(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.filter((c) => c !== null && c !== false));
  return el;
}
const btn = (text, onclick, className = "") => h("button", { type: "button", className, onclick }, text);

function show(name, ...children) {
  visit++;
  if (name !== "home") notice = "";
  app.replaceChildren(h("p", { className: "notice", role: "alert" }), ...children);
  app.dataset.screen = name;
  drawNotice();
  scrollTo(0, 0);
  return visit;
}

// 盤のある画面は高さに余りがないので、保存の失敗は上の行に出す（table の say）
function drawNotice() {
  const el = app.querySelector(".notice");
  const onBoard = ["game", "drill"].includes(app.dataset.screen);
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

// ---- ホーム ----

function home() {
  const { state } = store;
  const pending = state.games.find((g) => g.drops === null);
  const count = todaysDrills(state.drills, today()).length;
  const file = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: () => importFile(file) });
  show("home",
    h("h1", {}, "将棋トレーナー"),
    state.current ? btn("続きから", () => game(), "main") : btn("対局する", startGame, "main"),
    pending ? btn("解析の続き", () => analysis(pending), "main") : null,
    count > 0 ? btn(`今日のドリル（${count}問）`, () => drills(), "main") : h("p", {}, "今日のドリルはありません"),
    needsExport(state, today()) ? h("p", { className: "warn" }, "最後の書き出しから7日以上たっています。書き出しておくと、データが消えても戻せます。") : null,
    h("div", { className: "row" }, btn("書き出し", exportFile), btn("読み込み", () => file.click())),
    file);
}

function startGame() {
  store.state.firstUsed ??= today();
  store.state.current = { id: String(Date.now()), startedAt: new Date().toISOString(), moves: [], assist: false,
    result: null, by: null, evals: [], drops: null };
  if (save()) game();
}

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
  if (!confirm(`対局${next.games.length}局とドリル${next.drills.length}問を読み込みます。今のデータはすべて置き換わります。`)) return;
  setNotice("");
  if (save(() => store.replaceWith(next))) home();
}

// ---- 盤のある画面の共通部分 ----

// 上の行、盤、下のボタンを並べる。操作は返した部品から差し替える
function table(name, onHome) {
  const title = h("div", { className: "title", role: "status" });
  const side = h("div", { className: "side" });
  const area = h("div", { className: "table" });
  const bar = h("div", { className: "bar" });
  const id = show(name, h("div", { className: "top" }, btn("ホーム", onHome), title, side), area, bar);
  let picked = null;
  const go = h("button", { type: "button", className: "main", disabled: true }, "指す");
  const board = createBoard(area, (usi) => { picked = usi; go.disabled = !usi; });
  return {
    id, side,
    say: (main, sub = "") => title.replaceChildren(h("b", {}, main),
      store.full ? h("small", { className: "warn" }, "保存できません。ホームで書き出しを") : h("small", {}, sub)),
    buttons: (...children) => bar.replaceChildren(...children),
    show(view) { picked = null; go.disabled = true; board.show(view); },
    // 「選び直す」「指す」。extra は左に足すボタン
    ask(onMove, extra = null) {
      go.onclick = () => { if (picked) onMove(picked); };
      bar.replaceChildren(...[extra, btn("選び直す", () => { board.clear(); picked = null; go.disabled = true; }), go].filter(Boolean));
    },
    engineFailed(retry) {
      this.say("エンジンが止まりました");
      bar.replaceChildren(btn("もう一度", retry, "main"));
    },
  };
}

// ---- 対局 ----

function game() {
  const current = store.state.current;
  const t = table("game", home);
  let assist = false;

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
    Object.assign(current, { result, by });
    store.state.games.push(current);
    store.state.current = null;
    if (!save()) return false;
    if (by === "resign") { analysis(current); return false; }
    draw(false);
    t.say(RESULTS[result], REASONS[by]);
    t.buttons(btn("振り返る", () => analysis(current), "main"));
    return false;
  }

  function turn() {
    if (current.moves.length % 2 === 1) return reply();
    draw(true);
    t.say(`${current.moves.length + 1}手目・あなたの番`, lastMoveText(current.moves));
    t.ask((usi) => { if (add(usi)) reply(); },
      btn("投了", () => { if (confirm("投了しますか？")) finish({ result: "lose", by: "resign" }); }));
  }

  async function reply() {
    draw(false);
    t.say("相手が考えています");
    t.buttons();
    let usi;
    try {
      const { lines } = await engine.search(current.moves, { nodes: OPPONENT_NODES, multipv: CANDIDATES });
      usi = chooseMove(positionFrom(current.moves), lines);
    } catch {
      if (t.id === visit) t.engineFailed(reply);
      return;
    }
    if (t.id === visit && add(usi)) turn();
  }

  turn();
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

function analysis(g) {
  const progress = h("p", { role: "status" }, "解析の準備中");
  const id = show("result", h("h1", {}, RESULTS[g.result]), progress, h("p", {}, "途中で閉じても、続きから再開できます。"), btn("ホームへ", home));
  let added = [];

  const run = () => keepAwake(() => analyzeGame(g, engine, (done, total) => {
    if (!store.state.games.includes(g)) throw new Left(); // 解析中に別のデータを読み込んだ
    if (g.drops) { // 結果とドリルは一度に保存する
      added = makeDrills(g, store.state.drills, today());
      store.state.drills.push(...added);
    }
    if (id === visit) progress.textContent = `解析中 ${done} / ${total}`;
    if (!save() || (id !== visit && !g.drops)) throw new Left();
  }));

  // 前の解析が止まりきる前に始めると、同じ局面を二重に数えてしまう
  lastAnalysis = lastAnalysis.then(() => (id === visit && !g.drops ? run() : null)).then(
    () => { if (id === visit) result(g, added.length); },
    (e) => {
      if (e instanceof Left || id !== visit) return;
      progress.textContent = "エンジンが止まりました";
      progress.after(btn("もう一度", () => analysis(g), "main"));
    });
}

function result(g, addedCount) {
  const count = (kind) => g.drops.filter((d) => d.kind === kind).length;
  const mistakes = g.drops.filter((d) => d.kind);
  const label = (d) => `${d.ply + 1}手目 ${moveName(positionFrom(g.moves.slice(0, d.ply)), d.move)}：${KINDS[d.kind]}`;
  const ready = todaysDrills(store.state.drills, today()).length;
  show("result",
    h("h1", {}, RESULTS[g.result]),
    g.assist ? h("p", {}, "補助表示を使った対局") : null,
    mistakes.length === 0 ? h("p", {}, "悪手はなかった") : h("ul", {}, ...mistakes.map((d) => h("li", {}, label(d)))),
    h("p", {}, [...Object.keys(KINDS), null].map((k) => `${KINDS[k] ?? "その他の評価落ち"} ${count(k)}`).join("、")),
    addedCount > 0 ? h("p", {}, `ドリルに${addedCount}問加えました`) : null,
    ready > 0 ? btn(`今日のドリル（${ready}問）`, () => drills(), "main") : null,
    btn("ホームへ", home));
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
  t.side.textContent = `${index + 1} / ${queue.length}`;

  const last = index === queue.length - 1;
  const next = () => btn(last ? "おわり" : "次の問題", () => (last ? home() : problem(queue, index + 1)), "main");
  const view = (moves) => t.show({ pos: positionFrom(moves), canMove: false, assist: NO_ASSIST, lastMove: moves.at(-1) });

  function ask() {
    t.show({ pos: positionFrom(drill.moves), canMove: true, assist, lastMove: drill.moves.at(-1) });
    t.say("ここで指す手は？", legend);
    t.ask(judge, missed ? btn("答えを見る", answer) : null);
  }

  // 結果を残すのは最初の答えだけ
  function record(correct) {
    if (missed) return true;
    const list = store.state.drills;
    const i = list.findIndex((d) => d.id === drill.id);
    list[i] = recordAnswer(list[i], correct, today());
    return save();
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
      return punish(moves, after.pv.slice(0, PUNISH_PLIES), 0);
    }
    const now = store.state.drills.find((d) => d.id === drill.id);
    t.say("正解！", now.graduated ? "この問題は卒業です" : `次は${now.due.slice(5).replace("-", "/")}に出ます`);
    t.buttons(next());
  }

  // 相手の咎め方を1手ずつ見せる
  function punish(moves, line, step) {
    view(moves);
    const shown = step === 0 ? "相手の返し方を見よう" : moveName(positionFrom(moves.slice(0, -1)), moves.at(-1));
    t.say("不正解", shown);
    t.buttons(step < line.length
      ? btn("次へ", () => punish([...moves, line[step]], line, step + 1), "main")
      : btn("もう一度指す", ask, "main"));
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
    t.buttons(next());
  }

  ask();
}

// ---- 起動 ----

function start() {
  try {
    store = new Store(localStorage);
  } catch {
    show("blocked", h("h1", {}, "保存できない設定です"), h("p", {}, "プライベートブラウズをやめるか、このサイトのデータ保存を許可してください。"));
    return;
  }
  if (store.recovered) notice = "保存データが壊れていたので、控えを残して新しく始めます。書き出したファイルがあれば読み込んでください。";
  home();
}

const giveUp = () => app.replaceChildren(h("h1", {}, "この端末では動かせません"),
  h("p", {}, "エンジンに必要な機能が使えません。"), h("a", { href: "check.html" }, "くわしく調べる"));

if (ensureIsolated(giveUp)) start();
else app.replaceChildren(h("p", { role: "status" }, "準備中…"));
