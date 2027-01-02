// アプリを Chrome で通しで確かめる。
//   node run-app-check.js            手元のファイルを確かめる
//   node run-app-check.js <URL>      公開ページを確かめる
//   ONLY=文字 node run-app-check.js  名前がその文字（正規表現）に合う確認だけ
//   LIST=1 node run-app-check.js     名前だけを出す
//   ROOT=フォルダ node run-app-check.js  そのフォルダのアプリを確かめる（公開前の検査で使う）
const { spawn } = require("child_process");
const http = require("http");
const net = require("net");
const path = require("path");
const assert = require("assert/strict");
const puppeteer = require("puppeteer-core");

const checks = [];
const check = (name, run) => checks.push({ name, run });

// 公開ページを短い間に何千回も読むと、GitHub Pages がしばらく返事を断る。間をあけ、断られている（429）あいだだけ待つ
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const local = (url) => /^http:\/\/localhost[:/]/.test(url);
async function breathe(url, gap = 4000, retry = 20000) {
  if (local(url)) return;
  await wait(gap);
  for (let i = 0; i < 20; i++) {
    if ((await fetch(new URL("js/app.mjs", url))).status !== 429) return;
    console.log("公開ページが、読みすぎを理由に断っている（429）。待つ");
    await wait(retry);
  }
}

async function open(context, url, prepare) {
  const page = await context.newPage();
  page.problems = [];
  page.refused = new Set();
  page.on("response", (r) => { if (r.status() >= 400) page.refused.add(`${r.status()} ${r.url()}`); });
  page.on("pageerror", (e) => page.problems.push(e.message));
  page.on("console", (m) => { if (/Content Security Policy/.test(m.text())) page.problems.push(m.text()); });
  await page.setViewport({ width: 375, height: 553 });
  await prepare?.(page);
  await page.goto(url);
  await ready(page);
  return page;
}
// 初回は Service Worker のために自動で読み直される
// 公開ページでは、通信の失敗でアプリの部品を受け取れないことがある。そのときだけ2回まで読み直す
const LOST = /^Failed to fetch dynamically imported module/;
async function ready(page, left = local(page.url()) ? 0 : 2) {
  const end = Date.now() + 20000; // パソコンが混んでいると、止まっていなくても7秒近くかかる
  while (Date.now() < end) {
    if (await page.evaluate(() => crossOriginIsolated && !!document.querySelector("#app")?.dataset.screen).catch(() => false)) return;
    if (page.problems?.some((p) => LOST.test(p))) {
      if (left === 0) break;
      console.log(`ファイルを受け取れなかったので、読み直す（あと${left}回）`);
      page.problems = page.problems.filter((p) => !LOST.test(p));
      await wait(2000);
      await page.reload();
      return ready(page, left - 1);
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  const state = await page.evaluate(() => ({ isolated: crossOriginIsolated, controlled: !!navigator.serviceWorker.controller,
    retry: sessionStorage.getItem("coi-retry"), screen: document.querySelector("#app")?.dataset.screen, load: document.readyState })).catch((e) => e.message);
  throw new Error(`アプリが始まらない ${JSON.stringify(state)} ${page.problems} ${[...page.refused ?? []].slice(0, 3)}`);
}
const tap = async (page, selector) => { await page.waitForSelector(selector, { timeout: 5000 }); await page.$eval(selector, (e) => e.click()); };
const sq = (s) => `[data-sq="${s}"]`;
const list = (page, selector) => page.$$eval(selector, (es) => es.map((e) => e.dataset.sq));

const button = async (page, text, timeout = 5000) => {
  const handle = await page.waitForFunction((t) => [...document.querySelectorAll("button")].find((b) => !b.disabled && b.textContent.trim() === t), { timeout }, text)
    .catch(async () => { throw new Error(`ボタンがない: ${text}。画面: ${(await page.evaluate(() => document.querySelector("#app").innerText + [...document.querySelectorAll(".sel, .to, .asked, .hit")].map((e) => e.className + e.ariaLabel))).replace(/\s+/g, " ")}`); });
  await handle.evaluate((b) => b.click());
};
// 一覧の行を、含まれる文字で選ぶ
const row = (page, text) => page.waitForFunction((t) => [...document.querySelectorAll(".list button")].find((b) => b.textContent.includes(t)), { timeout: 5000 }, text)
  .then((el) => el.evaluate((b) => b.click()), () => { throw new Error(`一覧にない: ${text}`); });
const see = (page, text, timeout = 5000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text)
  .catch(async () => { throw new Error(`「${text}」が出ない。画面: ${(await page.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(0, 200)}`); });
const screen = (page, name) => page.waitForSelector(`#app[data-screen="${name}"]`, { timeout: 5000 });
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("shogi-trainer")));
const seed = async (page, state) => {
  await page.evaluate((s) => localStorage.setItem("shogi-trainer", JSON.stringify(s)), {
    version: 1, rev: 0, current: null, games: [], drills: [], firstUsed: null, lastExport: null, ...state });
  await page.reload();
  await ready(page);
};
const play = async (page, from, to) => { await tap(page, sq(from)); await tap(page, sq(to)); await button(page, "指す"); };
// 説明を最後の画面まで進める
const toEnd = async (page) => {
  while (await page.evaluate(() => [...document.querySelectorAll("button")].some((b) => b.textContent === "次へ"))) await button(page, "次へ");
};
// 悪かった手の試し指しを、良い手を指す所まで進める。3手目に8八の角を4四へ動かした盤で使う
const tryOut = async (page) => {
  await see(page, "相手がどう来るか、考えてから", 15000);
  await button(page, "次へ");
  await see(page, "もしこうなったら、あなたはどうしますか？");
  await play(page, "9g", "9f");
  await see(page, "こう指すと、", 15000);
  await button(page, "前の盤から\n指し直す");
  await see(page, "どう指せばよかった？");
  await play(page, "2g", "2f");
  await see(page, "良い手です", 15000);
};
const fits = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollHeight) <= 553, "縦にはみ出す");
async function startGame(context, url) {
  const page = await open(context, url);
  await button(page, "レベル2の相手と対局する");
  await screen(page, "game");
  return page;
}
const localDate = (offset = 0) => { const d = new Date(); d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const DRILL = { id: "g-2", moves: ["7g7f", "3c3d"], key: "k", kind: "material", bestScore: { cp: 30 }, stage: 0, due: "2026-01-01", graduated: false, history: [] };

// 21手目に、8八へ来た馬を7九の銀で取れる対局
const MIDDLE = () => ({ ...GAME("m"), moves: [..."7g7f 3c3d".split(" "), ...Array(4).fill(["2h3h", "8b7b", "3h2h", "7b8b"]).flat(), "2g2f", "2b8h+", "7i8h"],
  evals: Array(22).fill({ score: { cp: -900 }, pv: [] }) });
// USI の手を盤で指す。持ち駒と成りにも使う
const HANDS = { P: "pawn", L: "lance", N: "knight", S: "silver", G: "gold", B: "bishop", R: "rook" };
async function playUsi(page, usi) {
  await tap(page, usi[1] === "*" ? `[data-hand="black-${HANDS[usi[0]]}"]` : sq(usi.slice(0, 2)));
  await tap(page, sq(usi.slice(2, 4)));
  if (await page.$(".promote")) await button(page, usi.endsWith("+") ? "成る" : "成らない");
  await button(page, "指す");
}
const boards = () => import("../js/king-boards.mjs");
const first = (page) => page.evaluateOnNewDocument(() => { Math.random = () => 0; }); // いつも先頭の盤を出す
check("詰めろ: 相手の最初の王手をさがし、3手の手順を見て、受ける。途中でやめても、そこまでが記録に残る", async ({ context, url }) => {
  const page = await open(context, url), [{ save }] = (await boards()).DANGER;
  await first(page);
  await page.reload();
  await ready(page);
  const shot = async (n) => { await fits(page); if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/threat${n}.png` }); };
  await button(page, "詰めろに気づく練習をする");
  await see(page, "放っておくと、詰まされる？");
  await shot(1);
  await button(page, "詰まされる");
  await see(page, "相手なら、どこへ指す？");
  await shot(2);
  await button(page, "わからない");
  await see(page, "ここです");
  await shot(3);
  await button(page, "この先を見る");
  await see(page, "1 / 3手目");
  await button(page, "次へ");
  await button(page, "次へ");
  await see(page, "放っておけない形が「詰めろ」です。");
  await shot(4);
  await button(page, "受ける手を考える");
  await shot(5);
  await playUsi(page, save);
  await see(page, "受けられました", 20000);
  await shot(6);
  await button(page, "次の盤へ");
  await button(page, "まだ大丈夫");
  await see(page, "いいえ、詰まされます。");
  const next = (await boards()).DANGER[1].line.split(" ")[0].slice(2, 4);
  await tap(page, sq(next));
  await see(page, "見つけました");
  await button(page, "この先を見る");
  await button(page, "次へ");
  await button(page, "次へ");
  await button(page, "受ける手を考える");
  await button(page, "答えを見る");
  await see(page, "受けの1つです");
  const { quizzes } = await saved(page);
  assert.deepEqual(quizzes.map((q) => [q.topic, q.count, q.right, q.misses.map((m) => [m.q, m.step])]), [["threat", 2, 0, [[1, "see"], [2, "judge"]]]]);
});
check("詰めろ: 受けにならない手は、詰みまで見せて考え直せる。5つで終わる", async ({ context, url }) => {
  const page = await open(context, url);
  await button(page, "詰めろに気づく練習をする");
  for (let i = 1; i <= 5; i++) {
    await see(page, `${i} / 5`);
    await button(page, "まだ大丈夫");
    if (await page.evaluate(() => document.body.innerText.includes("いいえ、詰まされます。"))) {
      await button(page, "わからない");
      await button(page, "この先を見る");
      await button(page, "次へ");
      await button(page, "次へ");
      await button(page, "受ける手を考える");
      await button(page, "答えを見る");
      await see(page, "受けの1つです");
    } else {
      await see(page, "詰みません。");
      await fits(page);
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/threat7.png` });
    }
    await button(page, i < 5 ? "次の盤へ" : "おわり");
  }
  await see(page, "5問のうち、2問を1回で正解");
});
check("速さ: 詰ます・受ける・攻めるを選び、盤で指す。間違えると理由を見る。結果とまちがいが記録に残る", async ({ context, url }) => {
  const page = await open(context, url), { MATE, GUARD, ATTACK } = await import("../js/race-boards.mjs");
  const { compare } = await import("../js/race.mjs"), { positionFrom, mateIn1 } = await import("../js/rules.mjs");
  await first(page); // 詰ます2つ、受ける2つ、攻める1つの順になる
  await page.reload();
  await ready(page);
  const shot = async (n) => { await fits(page); if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/race${n}.png` }); };
  await button(page, "どちらの玉が先に詰むかをくらべる");
  await see(page, "今、することは？");
  await shot(1);
  const m = MATE[0].moves.split(" "), { win } = compare(positionFrom(m));
  await button(page, "詰ます");
  await shot(2);
  await button(page, "詰ます手を考える");
  await shot(3);
  await playUsi(page, win[0]);
  await see(page, "次で詰みです");
  await shot(4);
  await playUsi(page, mateIn1(positionFrom([...m, win[0], win[1]])));
  await see(page, "詰みました");
  await shot(5);
  await button(page, "次の盤へ");
  await button(page, "受ける");
  await see(page, "ここは「詰ます」です");
  await button(page, "詰ます手を考える");
  await button(page, "答えを見る");
  await toEnd(page);
  await shot(6);
  await button(page, "次の盤へ");
  await button(page, "攻める");
  await see(page, "相手なら、どこへ指す？");
  await shot(7);
  await button(page, "わからない");
  await button(page, "この先を見る");
  await button(page, "答えを見る");
  await see(page, "受けの1つです");
  await button(page, "次の盤へ");
  await button(page, "受ける");
  await shot(8);
  await button(page, "受ける手を考える");
  await playUsi(page, GUARD[1].save);
  await see(page, "受けられました", 20000);
  await button(page, "次の盤へ");
  await button(page, "攻める");
  await shot(9);
  await button(page, "攻める手を考える");
  await shot(10);
  await playUsi(page, ATTACK[0].move);
  await see(page, "詰めろになりました");
  await shot(11);
  await button(page, "おわり");
  await see(page, "5問のうち、3問を1回で正解");
  await see(page, "先に詰まされると負けます");
  assert.deepEqual((await saved(page)).quizzes.map((q) => [q.topic, q.count, q.right, q.misses.map((m) => [m.q, m.step, m.plan, m.picked])]), [["race", 5, 3, [[2, "plan", "mate", "guard"], [3, "plan", "guard", "attack"]]]]);
});
check("5手詰: 最後まで指してから、詰んだかと、まちがえた手がわかる。王手でない手は選び直す。結果が記録に残る", async ({ context, url }) => {
  const page = await open(context, url), { TSUME } = await import("../js/tsume-boards.mjs"), { legalMoves } = await import("../js/rules.mjs");
  const { after, boardOf, canCheck, judge } = await import("../js/tsume.mjs");
  await first(page);
  await page.reload();
  await ready(page);
  const shot = async (n) => { await fits(page); if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/tsume${n}.png` }); };
  const silent = async () => assert.doesNotMatch(await page.evaluate(() => document.querySelector("#app").innerText), /合ってい|まちがえ|詰みません/, "途中で正解がわかる");
  const solve = async (q) => { const m = q.line.split(" "); for (const i of [0, 2, 4]) { await see(page, `${i + 1}手目`); await silent(); await playUsi(page, m[i]); } await see(page, "詰みました"); };
  await button(page, "やさしい5手詰を解く");
  await shot(1);
  await button(page, "いちばんやさしい");
  const list = TSUME.filter((q) => q.level === 1).slice(0, 5), q = list[0], line = q.line.split(" ");
  await playUsi(page, legalMoves(boardOf(q)).find((m) => !after(boardOf(q), m).checked));
  await see(page, "その手は、王手ではありません");
  await shot(2);
  // 1手目をまちがえても、王手が続くかぎり指させる
  const [bad, save] = q.wrong.split(",").map((w) => w.split(" ")).find(([m, s]) => canCheck(after(after(boardOf(q), m), s)));
  await playUsi(page, bad);
  let pos = after(after(boardOf(q), bad), save), ply = 2;
  for (; ply <= 4 && canCheck(pos); ply += 2) {
    await see(page, `${ply + 1}手目`);
    await silent();
    if (ply === 2) await shot(3);
    const usi = legalMoves(pos).find((m) => ["saved", undefined].includes(judge(pos, m, { q, ply }).why)), next = after(pos, usi);
    await playUsi(page, usi);
    pos = after(next, judge(pos, usi, { q, ply }).save);
  }
  await see(page, "詰みませんでした");
  await shot(4);
  await button(page, "まちがえた手を見る");
  await see(page, "まちがえたのは1手目です");
  await shot(5);
  await button(page, "もう一度解く");
  await button(page, "ヒント");
  await button(page, "答えを見る");
  await toEnd(page);
  await see(page, "詰みです");
  await shot(6);
  await button(page, "次の問題へ");
  for (const [i, p] of list.slice(1).entries()) {
    await solve(p);
    if (i === 0) await shot(7);
    await button(page, i < 3 ? "次の問題へ" : "おわり");
  }
  await see(page, "5問のうち、4問を1回で正解");
  await see(page, "1手目で、1回まちがえました");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/tsume8.png`, fullPage: true }); // 結果の画面は、縦に送って読む
  assert.deepEqual((await saved(page)).quizzes.map((q) => [q.topic, q.level, q.count, q.right, q.misses.map((m) => [m.q, m.ply, m.usi, m.sfen])]), [["tsume", 1, 5, 4, [[1, 0, bad, q.sfen]]]]);
  await button(page, "むずかしさを選ぶ");
  assert.equal(await page.$eval("button.main", (b) => b.textContent), "やさしい"); // 4問できたので、次をすすめる
  await button(page, "いちばんやさしい");
  await see(page, "5手で詰ませてください");
  await button(page, "ホーム");
  await button(page, "やさしい5手詰を解く");
  await button(page, "いちばんやさしい");
  await see(page, "5手で詰ませてください");
});
check("受け方: だめな受けを選ぶと、相手の次の手をさがしてから理由を見る。最後に見立てを出し、結果が記録に残る", async ({ context, url }) => {
  const page = await open(context, url), { REPLIES } = await boards(), used = new Set();
  await first(page);
  await page.reload();
  await ready(page);
  const shot = async (n) => { await fits(page); if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/reply${n}.png` }); };
  const take = (level) => { const q = REPLIES.find((x) => x.level === level && !used.has(x)); used.add(q); return q; };
  await button(page, "王手の受けを選ぶ練習をする");
  await see(page, "どれで受ける？");
  await shot(1);
  const one = take(2), [bad, text] = Object.entries(one.bad).find(([, t]) => t.startsWith("mated"));
  await playUsi(page, bad);
  await see(page, "相手なら、どこへ指す？");
  await shot(2);
  await tap(page, sq(text.split(" ")[1].slice(2, 4)));
  await see(page, "見つけました");
  await shot(3);
  await button(page, "この先を見る");
  await see(page, "この受けは、詰まされます");
  await shot(4);
  await toEnd(page);
  await shot(5);
  await button(page, "もう一度考える");
  await playUsi(page, one.ok.split(" ")[0]);
  await see(page, "受けられました");
  await shot(6);
  await button(page, "くらべる");
  await see(page, "もし、こう受けていたら");
  await toEnd(page);
  for (const [i, level] of [1, 2, 3, 3].entries()) { // 1回でできるたびに、むずかしくなる
    await button(page, "次の盤へ");
    await see(page, `むずかしさ ${level} / 3`);
    if (i === 2) await shot(7);
    const q = take(level);
    if (i === 3) {
      const [m] = Object.keys(q.bad);
      await playUsi(page, m);
      await see(page, "この受けは、損です");
      await shot(8);
      await toEnd(page);
      await shot(9);
      await button(page, "答えを見る");
    } else await playUsi(page, q.ok.split(" ")[0]);
  }
  await button(page, "おわり");
  await see(page, "5問のうち、3問を1回で正解");
  await see(page, "先生の見立て");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/reply10.png` });
  assert.deepEqual((await saved(page)).quizzes.map((q) => [q.topic, q.count, q.right, q.misses.map((m) => [m.q, m.kind, m.seen])]), [["reply", 5, 3, [[1, "mated", true], [5, "material", false]]]]);
});
check("受け方: 最後の1問は、自分の対局で受けをまちがえた盤にする", async ({ context, url }) => {
  const page = await open(context, url), { REPLIES } = await boards(), q = REPLIES[0], moves = q.moves.split(" "), [move] = Object.keys(q.bad);
  await seed(page, { games: [{ ...GAME("r"), moves: [...moves, move], drops: [{ ply: moves.length, move, kind: "mated", drop: 900, best: [q.ok.split(" ")[0]], line: [] }], evals: Array(moves.length + 2).fill({ score: { cp: 0 }, pv: [] }) }] });
  await button(page, "王手の受けを選ぶ練習をする");
  for (let i = 1; i < 5; i++) {
    await see(page, `${i} / 5`);
    const pos = await page.evaluate(() => [...document.querySelectorAll("[data-sq] .black, [data-sq] .white")].map((e) => e.parentElement.dataset.sq + e.className + ";").join(""));
    const board = await onBoard(pos, REPLIES);
    await playUsi(page, board.ok.split(" ")[0]);
    await button(page, "次の盤へ");
  }
  await see(page, "あなたの対局の盤です", 30000);
  await fits(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/reply11.png` });
});
// 画面の駒の並びから、どの盤が出ているかをさがす
async function onBoard(seen, list) {
  const { positionFrom } = await import("../js/rules.mjs");
  return list.find((q) => { const pos = positionFrom(q.moves.split(" "));
    return pos.board.listNonEmptySquares().every((s) => { const p = pos.board.at(s); return seen.includes(s.usi + p.color + (p.type !== p.unpromoted().type ? " promoted" : "") + ";"); }); });
}
check("中盤: 有利不利、すること、手の順に答え、悪い手は自分で次の手をためして考え直せる。結果とまちがいが記録に残る", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [MIDDLE()] });
  const shot = async (n) => { await fits(page); if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/middle${n}.png` }); };
  await button(page, "次に何をするかを考える");
  await see(page, "今は、有利？ 不利？", 20000);
  await shot(1);
  await button(page, "有利");
  await see(page, "相手が8点多いです");
  await shot(2);
  await button(page, "もう一度考える");
  await button(page, "不利");
  await see(page, "だから、あなたが不利です。");
  await shot(3);
  await button(page, "次へ");
  await see(page, "今、することは？");
  await shot(4);
  await button(page, "攻める駒\nを増やす");
  await see(page, "今は、それではありません");
  await shot(5);
  await button(page, "もう一度考える");
  await button(page, "駒を\n助ける");
  await see(page, "そのとおりです");
  await shot(6);
  await button(page, "手を考える");
  await shot(7);
  await play(page, "9g", "9f");
  await see(page, "相手がどう来るか、考えてから", 20000);
  await shot(8);
  await button(page, "次へ");
  await see(page, "盤で、好きな手を指してみてください。");
  await shot("8b");
  await button(page, "理由を\n見る");
  await see(page, "説明 1 /");
  await toEnd(page);
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /1手か2手先を見ても、わかりません/);
  await shot("8d");
  await button(page, "前の盤から\n指し直す");
  await see(page, "手を、盤で指してください。");
  await shot("8c"); // 指し直した盤からは、次の盤へも進める
  assert.ok((await page.evaluate(() => [...document.querySelectorAll("button")].map((b) => b.textContent))).includes("次の盤へ"));
  await play(page, "7i", "8h");
  await see(page, "良い手です", 20000);
  await shot(9);
  await button(page, "次の盤へ");
  await see(page, "1問のうち、0問を1回で正解");
  assert.deepEqual((await saved(page)).quizzes.map((q) => [q.topic, q.count, q.right, q.misses.map((m) => m.step)]), [["middle", 1, 0, ["side", "action", "move"]]]);
  await button(page, "ホームへ");
  await screen(page, "home");
});
check("中盤: 解析の終わった長い対局がなければ、ホームに出さない", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [GAME("1")] });
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /中盤の練習/);
});
check("助け方: 損な手を選ぶと相手の次の手をさがして理由を見る。くらべる。5つで終わり、結果が記録に残る。2回目は、前の回と合わせた数を出す", async ({ context, url }) => {
  const page = await open(context, url), { SAVES } = await import("../js/save-boards.mjs");
  await first(page);
  await page.reload();
  await ready(page);
  const shot = async (n) => { await fits(page); if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/save${n}.png` }); };
  const rest = [...SAVES];
  await button(page, "取られそうな駒を助ける練習をする");
  await see(page, "どう助ける？");
  await shot(1);
  const one = rest.shift();
  await playUsi(page, one.trap);
  await see(page, "相手なら、どこへ指す？");
  await shot(2);
  await tap(page, sq(one.line.slice(2, 4)));
  await see(page, "見つけました");
  await shot(3);
  await button(page, "この先を見る");
  await see(page, "この手は、損です");
  await shot(4);
  await toEnd(page);
  await shot(5);
  await button(page, "もう一度考える");
  await playUsi(page, one.ok.split(" ")[0]);
  await see(page, "良い手です");
  await shot(6);
  await button(page, "くらべる");
  await see(page, "もし、こう指していたら");
  await toEnd(page);
  for (let i = 2; i <= 5; i++) {
    await button(page, "次の盤へ");
    await see(page, `${i} / 5`);
    await playUsi(page, rest.shift().ok.split(" ")[0]);
  }
  await button(page, "おわり");
  await see(page, "5問のうち、4問を1回で正解");
  await see(page, "先生の見立て");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/save7.png`, fullPage: true });
  assert.deepEqual((await saved(page)).quizzes.map((q) => [q.topic, q.count, q.right, q.misses.map((m) => [m.usi, m.kind, m.seen])]), [["save", 5, 4, [[one.trap, "material", true]]]]);
  await button(page, "もう一度");
  await playUsi(page, one.trap);
  await button(page, "わからない");
  await button(page, "この先を見る");
  await toEnd(page);
  await button(page, "答えを見る");
  for (let i = 2; i <= 5; i++) {
    await button(page, "次の盤へ");
    await see(page, `${i} / 5`);
    await playUsi(page, SAVES[i - 1].ok.split(" ")[0]);
  }
  await button(page, "おわり");
  await see(page, "これまで2回、10問のうち8問を1回で正解。");
  await see(page, "いちばん多いまちがいは");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/save8.png`, fullPage: true });
});
check("助け方: 選んだ手がエンジンで調べる手でも理由が出る。最後の1問は、自分の対局の盤", async ({ context, url }) => {
  const page = await open(context, url), { SAVES } = await import("../js/save-boards.mjs");
  const { positionFrom, legalMoves } = await import("../js/rules.mjs"), { rescued, unpack } = await import("../js/save.mjs");
  const q = unpack(SAVES[0]);
  await seed(page, { games: [{ ...GAME("s"), moves: [...q.moves, q.trap], drops: [{ ply: q.moves.length, move: q.trap, kind: "material", drop: 900, best: [q.ok[0]], line: q.line }], evals: Array(q.moves.length + 2).fill({ score: { cp: 0 }, pv: [] }) }] });
  await page.evaluate(() => { Math.random = () => 0.99; }); // 盤を後ろから出す
  await button(page, "取られそうな駒を助ける練習をする");
  const rest = [...SAVES];
  for (let i = 1; i < 5; i++) {
    await see(page, `${i} / 5`);
    const board = unpack(rest.pop());
    if (i === 1) {
      const wrong = unpack(SAVES.at(-1)), p = positionFrom(wrong.moves);
      await playUsi(page, legalMoves(p).find((m) => m[1] !== "*" && !m.endsWith("+") && !rescued(p, m, wrong.square)));
      await page.waitForFunction(() => /どこへ指す？|もっと良い手|この手は、/.test(document.body.innerText), { timeout: 30000 });
      if (await page.evaluate(() => document.body.innerText.includes("どこへ指す？"))) { await button(page, "わからない"); await button(page, "この先を見る"); }
      await toEnd(page);
      await button(page, "もう一度考える");
    }
    await playUsi(page, board.ok[0]);
    await button(page, "次の盤へ");
  }
  await see(page, "あなたの対局の盤です", 30000);
  await fits(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/save8.png` });
});
check("受け方: 3つのおさらいで、王手を、取る・間に置く・逃げるで受ける", async ({ context, url }) => {
  const page = await open(context, url);
  const shot = (n) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/escape${n}.png` });
  await button(page, "王手の受けを選ぶ練習をする");
  await button(page, "受け方は3つ");
  await see(page, "角を取ってください。");
  await shot(1);
  await fits(page);
  await play(page, "5i", "5h");
  await see(page, "それは「逃げる」です。");
  await shot(2);
  await fits(page);
  await button(page, "もう一度");
  await play(page, "7g", "3g");
  await button(page, "次へ");
  await see(page, "次は「間に置く」です。");
  await shot(3);
  await fits(page);
  await tap(page, '[data-hand="black-pawn"]');
  await tap(page, sq("5d"));
  await button(page, "指す");
  await see(page, "飛車にただで取られます。");
  await fits(page);
  await button(page, "もう一度");
  await tap(page, '[data-hand="black-pawn"]');
  await tap(page, sq("5h"));
  await button(page, "指す");
  await see(page, "安い歩で止められると");
  await shot(4);
  await button(page, "次へ");
  await see(page, "残りは「逃げる」です。");
  await shot(5);
  await fits(page);
  await play(page, "5i", "5h");
  await button(page, "次へ");
  await see(page, "3つ指せました");
  await shot(6);
  await fits(page);
  await button(page, "選ぶ練習へ");
  await see(page, "どれで受ける？");
});

check("盤: 駒を選ぶと行き先が出る", async ({ context, url }) => {
  const page = await startGame(context, url);
  await tap(page, sq("7g"));
  assert.deepEqual(await list(page, ".dest"), ["7f"]);
  await tap(page, sq("7f"));
  assert.deepEqual(await list(page, ".to"), ["7f"]);
});
check("盤: 指す駒、動かす先、自分が選んだものは、色が違う", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, course({ words: ["bogin", "square", "file2"] }));
  await button(page, "棒銀を練習する");
  await button(page, "始める");
  for (;;) { // 説明を読み終えるまで
    const next = await page.waitForFunction(() => ["次へ", "わかった", "指してみる"].find((t) => [...document.querySelectorAll("button")].some((b) => b.textContent === t))
      ?? (document.querySelector(".cell.asked") && "done"), { timeout: 20000 }).then((v) => v.jsonValue());
    if (next === "done") break;
    await button(page, next);
  }
  const [from] = await list(page, ".cell.asked"), [to] = await list(page, ".cell.hit");
  const color = (s) => page.$eval(sq(s), (e) => getComputedStyle(e).backgroundColor);
  const shot = (n) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/mark${n}.png` });
  const seen = [await color(from), await color(to)];
  await shot(1);
  await tap(page, sq(from));
  seen.push(await color(from));
  assert.equal(await color(to), seen[1]);
  await shot(2);
  await tap(page, sq(to));
  assert.equal(await color(to), seen[2]);
  await shot(3);
  assert.equal(new Set(seen).size, 3);
  await fits(page);
});
check("盤: 1手進むたびに、駒の音が1回出る", async ({ context, url }) => {
  const page = await startGame(context, url);
  await page.evaluate(() => { window.sounds = 0; const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...a) { window.sounds++; return start.apply(this, a); }; });
  const click = (s) => page.click(s); // 本物のクリックでないと、音を使えるようにならない
  await click(sq("7g"));
  await click(sq("7f"));
  assert.equal(await page.evaluate(() => window.sounds), 0);
  await click(".bar .main");
  await see(page, "3手目・あなたの番", 20000);
  assert.equal(await page.evaluate(() => window.sounds), 2);
});
check("盤: 相手の駒は選べない", async ({ context, url }) => {
  const page = await startGame(context, url);
  await tap(page, sq("3c"));
  assert.deepEqual(await list(page, ".sel, .dest"), []);
});
check("盤: 1マス40px", async ({ context, url }) => {
  const page = await startGame(context, url);
  const box = await page.$eval(sq("5e"), (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
  assert.deepEqual(box, [40, 40]);
});

check("対局: 指すと相手が指し、読み直しても続きから指せる", async ({ context, url }) => {
  const page = await startGame(context, url);
  await fits(page);
  await play(page, "7g", "7f");
  await see(page, "3手目・あなたの番", 15000);
  const before = await saved(page);
  assert.equal(before.current.moves.length, 2);
  assert.equal(before.current.moves[0], "7g7f");
  await page.reload();
  await ready(page);
  await button(page, "続きから");
  await see(page, "3手目・あなたの番");
  assert.equal(await page.$eval(sq("7f"), (e) => e.textContent), "歩");
});
check("対局: 相手の番で閉じても、開き直すと相手が指す", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { current: { id: "g", startedAt: "", moves: ["7g7f"], assist: false, result: null, by: null, evals: [], drops: null } });
  await button(page, "続きから");
  await see(page, "3手目・あなたの番", 15000);
});
check("対局: 補助表示を使った対局に印が付く", async ({ context, url }) => {
  const page = await startGame(context, url);
  assert.equal((await saved(page)).current.assist, false);
  await button(page, "補助 オフ");
  await page.waitForSelector(".attacked");
  await button(page, "補助 オン");
  assert.equal((await saved(page)).current.assist, true);
});
check("解析: 投了から結果まで。途中で読み直しても続く", async ({ context, url }) => {
  const page = await open(context, url);
  page.on("dialog", (d) => d.accept());
  const moves = ["7g7f", "3c3d", "8h4d", "2b4d", "2h7h", "4d9i+"]; // 角をタダで取らせる
  await seed(page, { current: { id: "g", startedAt: "", moves, assist: false, result: null, by: null, evals: [], drops: null } });
  await button(page, "続きから");
  await button(page, "投了");
  await see(page, "解析中 2 / 7", 15000);
  await page.reload();
  await ready(page);
  const kept = (await saved(page)).games[0].evals.length;
  assert.ok(kept >= 2, `残った評価 ${kept}`);
  await button(page, "解析の続き");
  await see(page, "角をただで取られた", 20000);
  await see(page, "3手目");
  const { games, drills, current } = await saved(page);
  assert.equal(current, null);
  assert.equal(games[0].result, "lose");
  assert.ok(drills.some((d) => d.moves.length === 2 && d.kind === "material"));
});
const EV = { score: { cp: 0 }, pv: [] };
const BAD_GAME = { id: "g", startedAt: "", moves: ["7g7f", "3c3d", "8h4d", "2b4d"], assist: false, result: "lose", by: "resign",
  evals: Array(5).fill(EV), drops: [{ ply: 2, move: "8h4d", drop: 800, kind: "material" }] }; // 手順のない前の版の記録
check("振り返り: 前の版の対局でも、自分で受けをためし、前の盤から指し直せる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [BAD_GAME] });
  await button(page, "過去の対局");
  await row(page, "負け");
  await button(page, "ためしてみる");
  await see(page, "あなたは、8八の角を4四に動かしました。", 10000);
  await fits(page);
  await shoot(page, "what1");
  await button(page, "次へ");
  await see(page, "相手は、2二の角で、あなたの4四の角を取りました。");
  await see(page, "もしこうなったら、あなたはどうしますか？");
  assert.equal(await page.$$eval(".arrow line", (e) => e.length), 1);
  await fits(page);
  await shoot(page, "what2");
  await play(page, "9g", "9f"); // 自分の手は、自分で選ぶ
  await see(page, "点の損です", 15000);
  await see(page, "ほかの手なら、助かるでしょうか？");
  await fits(page);
  await shoot(page, "what3");
  await button(page, "ちがう手を\nためす");
  await play(page, "1g", "1f");
  await see(page, "2通りためして、どれも悪くなりました。", 15000);
  await see(page, "悪いのは受け方ではなく、その前の手です。");
  await fits(page);
  await shoot(page, "what4");
  await button(page, "前の盤から\n指し直す");
  await see(page, "どう指せばよかった？");
  await fits(page);
  await shoot(page, "what5");
  await play(page, "8h", "4d");
  await see(page, "さっきと同じ手です");
  await play(page, "2g", "2f");
  await see(page, "良い手です", 15000);
  await fits(page);
  await shoot(page, "what6");
  await see(page, "おわり");
  // 理由の説明も、1画面ずつ見られる
  await page.evaluate(() => [...document.querySelectorAll(".bar button")].find((b) => b.textContent === "もどる").click());
  await screen(page, "result");
  await button(page, "ためしてみる");
  await button(page, "次へ");
  await button(page, "理由を\n見る");
  await see(page, "これが、3手目の、あなたの手です。");
  await toEnd(page);
  await button(page, "前の盤から\n指し直す");
  await see(page, "悪かった手の、前の盤です。"); // 押した印が、文の代わりに出ない
  await button(page, "もどる");
  await screen(page, "result");
  await button(page, "ためしてみる");
  await button(page, "次へ");
  await button(page, "理由を\n見る");
  await button(page, "次へ");
  await see(page, "角は、ななめに、何マスでも進めます。");
  assert.deepEqual([await list(page, ".missed"), await list(page, ".pick")], [["2b"], ["4d"]]);
  await toEnd(page);
  await see(page, "次からの合言葉です");
  await button(page, "前の盤から\n指し直す");
  await button(page, "答えを\n見る");
  await see(page, "こう指せました");
  await button(page, "もどる");
  await screen(page, "result");
  assert.ok((await saved(page)).games[0].drops[0].line.length > 0);
});
// 何をねらったかの問いに答える
const aimed = async (page, name, next) => {
  await see(page, "何をねらって指しましたか？", 15000);
  await fits(page);
  await shoot(page, "aim1");
  await button(page, name);
  await see(page, "指す前の盤です", 15000);
  await fits(page);
  await shoot(page, "aim2");
  if (next) await button(page, next);
};
const PLAYING = { id: "c", startedAt: "", moves: ["7g7f", "3c3d"], assist: false, level: 1, result: null, by: null, evals: [], drops: null };
check("途中の説明: 訊かれて、ためして、見つけた手で対局を指し直せる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { current: PLAYING });
  await button(page, "続きから");
  await play(page, "8h", "4d");
  await see(page, "ためしてみますか？", 15000);
  await fits(page);
  assert.equal((await saved(page)).current.moves.length, 3); // 相手はまだ指していない
  await button(page, "ためしてみる");
  await aimed(page, "相手を攻める", "次へ");
  await tryOut(page);
  await fits(page);
  await see(page, "指し直すと、レベルに数えません。前の手は記録に残ります。");
  await shoot(page, "back1");
  await button(page, "この手で\n指し直す");
  await see(page, "5手目・あなたの番", 15000);
  await fits(page);
  const { moves, level, assist, log } = (await saved(page)).current;
  assert.deepEqual(log.filter((e) => ["aim", "undo"].includes(e.t)).map((e) => e.aim ?? e.moves.at(-1)), ["attack", "8h4d"]); // ねらいも、もどした手も、記録に残る
  assert.deepEqual([moves.slice(0, 3), moves.length, level, assist], [["7g7f", "3c3d", "2g2f"], 4, undefined, true]);
  // ためさずに、すぐもどすこともできる
  await seed(page, { current: PLAYING });
  await button(page, "続きから");
  await play(page, "8h", "4d");
  await see(page, "ためしてみますか？", 15000);
  await shoot(page, "back2");
  await button(page, "1手もどす");
  await see(page, "3手目・あなたの番");
  assert.deepEqual((await saved(page)).current.moves, ["7g7f", "3c3d"]);
  page.once("dialog", (d) => d.accept());
  await button(page, "投了");
  await see(page, "対局中にもどした悪い手は、1手です", 20000);
  assert.ok((await saved(page)).drills.some((d) => d.id === "c-u0-2")); // もどした手も、ドリルになる
  // もどさずに続けることもできる。同じ手では二度訊かない
  await seed(page, { current: PLAYING });
  await button(page, "続きから");
  await play(page, "8h", "4d");
  await button(page, "ためしてみる", 15000);
  await aimed(page, "駒を取る", "次へ");
  await tryOut(page);
  await button(page, "もどさず\n続ける");
  await see(page, "5手目・あなたの番", 15000);
});
check("途中の説明: 見ないで続けることも、説明のあと終わることもできる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { current: PLAYING });
  await button(page, "続きから");
  await play(page, "8h", "4d");
  await see(page, "ためしてみますか？", 15000);
  await button(page, "このまま\n続ける");
  await see(page, "5手目・あなたの番", 15000);
  await seed(page, { current: PLAYING });
  await button(page, "続きから");
  await play(page, "8h", "4d");
  await button(page, "ためしてみる", 15000);
  await aimed(page, "駒を取る", "次へ");
  await tryOut(page);
  await button(page, "終わる\n（負け）");
  await screen(page, "result");
  await see(page, "角をただで取られた", 15000);
  const s = await saved(page);
  assert.deepEqual([s.current, s.games[0].result, s.games[0].by], [null, "lose", "resign"]);
});
check("今の手の解説: 自分の番に、さっきの手のどこが悪いかを見て、その手の前へもどせる", async ({ context, url }) => {
  const page = await startGame(context, url);
  assert.equal(await page.evaluate(() => document.body.innerText.includes("を解説")), false); // まだ指していない
  await seed(page, { current: { ...PLAYING, moves: ["7g7f", "3c3d", "8h4d", "2b4d"] } });
  await button(page, "続きから");
  await see(page, "5手目・あなたの番");
  await fits(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/review.png` });
  await button(page, "今の手\nを解説");
  await aimed(page, "なんとなく", "ためしてみる");
  await tryOut(page);
  await fits(page);
  await button(page, "もどさず\n続ける");
  await see(page, "5手目・あなたの番");
  assert.equal((await saved(page)).current.moves.length, 4);
  await button(page, "今の手\nを解説");
  await aimed(page, "なんとなく", "ためしてみる");
  await tryOut(page);
  await shoot(page, "back3");
  await button(page, "この手で\n指し直す");
  await see(page, "5手目・あなたの番", 15000);
  assert.deepEqual((await saved(page)).current.moves.slice(0, 3), ["7g7f", "3c3d", "2g2f"]);
  await seed(page, { current: { ...PLAYING, moves: ["7g7f", "3c3d", "2g2f", "8c8d"] } });
  await button(page, "続きから");
  await button(page, "今の手\nを解説");
  await aimed(page, "玉を守る");
  await see(page, "玉の場所も、となりの守りの数");
  await button(page, "1手もどす");
  await see(page, "3手目・あなたの番");
  assert.equal((await saved(page)).current.log.at(-2).t, "undo");
});
check("ヒント: 攻めを続けるか変えるかを、駒を数えて見分けてから、次の目標へ進む", async ({ context, url }) => {
  const page = await open(context, url);
  const at = async (moves) => {
    await seed(page, { ...course({ passed: localDate(-1), stage: 6, day: localDate(-2) }), current: { ...PLAYING, level: 5, moves: moves.split(" ") } });
    await button(page, "続きから");
    await button(page, "ヒント");
    await see(page, "見分けどきです", 20000);
    await fits(page);
  };
  await at("2g2f 3c3d 2f2e 2b3c 6i7h 3a2b 3i3h 4a3b 3h2g 8c8d 2g2f 8d8e");
  await shoot(page, "judge1");
  await button(page, "続ける");
  await see(page, "答えは「変える」です");
  assert.ok((await list(page, ".cell.missed")).length >= 3);
  await fits(page);
  await shoot(page, "judge2");
  await button(page, "次の目標\nを見る");
  await see(page, "目標：");
  await fits(page);
  assert.deepEqual((await saved(page)).current.log.map((e) => e.t), ["judge", "hint"]);
  await button(page, "ヒントを\n閉じる");
  await button(page, "ヒント");
  await see(page, "ヒント 1 / 3", 15000); // 同じ形では、二度訊かない
  await at("2g2f 8c8d 2f2e 4a3b 6i7h 8d8e 3i3h 7a6b 3h2g 5c5d 2g2f 6a5b");
  await button(page, "続ける");
  await see(page, "正解です");
  await button(page, "次の目標\nを見る");
  await see(page, "目標：銀と飛車で2筋を攻める");
  await fits(page);
  // 青も赤も4枚。数が足りないと教えた番に、4筋へ進む手をすすめない。すすめるときは、1手だけだと断る
  await seed(page, { ...course({ passed: localDate(-1), stage: 6, day: localDate(-2) }), current: { ...PLAYING, level: 5,
    moves: "4g4f 7a6b 2h4h 3a3b 6i7h 8b7b 7g7f 1c1d 3i3h 1d1e 3h4g 5c5d 4g5f 6a5b 4f4e 6b5c 7i6h 2c2d 5i6i 5a6b 8h6f 6b5a 3g3f 5b4b".split(" ") } });
  await button(page, "続きから");
  await button(page, "ヒント");
  await page.waitForFunction(() => /見分けどきです|この1手だけ、4筋へ/.test(document.body.innerText), { timeout: 20000 });
  await fits(page);
  const asked = /見分けどきです/.test(await words(page));
  if (asked) {
    await button(page, "変える");
    await see(page, "正解です");
    await fits(page);
  }
  await button(page, "次の目標\nを見る");
  await see(page, "ヒント 1 / 3");
  if (asked) assert.doesNotMatch(await words(page), /目標：4筋を攻める/);
  await fits(page);
});
check("ヒント: 目標、動かす駒、指す手の順に出て、次の番にも出る。指す手まで見たときだけ、レベルに数えない", async ({ context, url }) => {
  const page = await open(context, url);
  const asked = [];
  page.on("dialog", (d) => { asked.push(d.message()); d.dismiss(); });
  const shot = (n) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/hint${n}.png` });
  await seed(page, { ...course({ passed: localDate(-1), stage: 6, day: localDate(-2) }), current: { ...PLAYING, level: 5, moves: ["7g7f", "3c3d", "2g2f", "2b8h+"] } });
  await button(page, "続きから");
  await see(page, "5手目・あなたの番");
  await fits(page);
  await shot(0);
  await tap(page, sq("7i"));
  await button(page, "ヒント");
  await see(page, "ヒント 1 / 3", 15000);
  assert.deepEqual(await list(page, ".sel"), ["7i"]); // 選んでいた駒は、そのまま
  await see(page, "目標：駒を取る");
  await fits(page);
  await shot(1);
  await button(page, "そのための\n一手は？");
  await see(page, "ヒント 2 / 3");
  assert.equal((await list(page, ".cell.asked")).length, 1);
  assert.equal((await list(page, ".cell.goal")).length, 1); // 目標のマスは、点線で残す
  await fits(page);
  await shot(2);
  assert.equal((await saved(page)).current.assist, false);
  await button(page, "指す手を\n見る");
  await see(page, "レベルに数えません");
  assert.equal((await list(page, ".cell.hit")).length, 1);
  assert.equal((await saved(page)).current.assist, true);
  await fits(page);
  await shot(3);
  await tap(page, sq("8h")); // 駒は選んだまま
  await button(page, "指す");
  await see(page, "7手目・あなたの番", 20000);
  await see(page, "ヒント 1 / 3", 15000);
  await button(page, "ヒントを\n閉じる");
  await see(page, "7手目・あなたの番");
  await page.waitForFunction(() => document.querySelector(".talk").textContent === "");
  await seed(page, { current: { ...PLAYING, level: 5, moves: ["7g7f", "3c3d", "8h2b+", "9c9d"] } }); // 角をただで取った盤
  await button(page, "続きから");
  const until = Date.now() + 20000;
  do { // 今の形勢がわかるまでは、ふつうの訊き方になる
    await new Promise((r) => setTimeout(r, 1000));
    await button(page, "投了");
  } while (!asked.at(-1).includes("有利です") && Date.now() < until);
  assert.match(asked.at(-1), /あなたが.*有利です.*「ヒント」を見ながら、続けることもできます/s);
  assert.equal((await saved(page)).current.moves.length, 4); // やめたので、続いている
});
check("止めて教える: 理由を盤で見せられない手なら、続いても止めない", async ({ context, url }) => {
  const page = await open(context, url);
  await fakeEngine(page);
  await seed(page, { ...course({ passed: localDate(-1), stage: 6, day: localDate(-2) }), current: { ...PLAYING, level: 5 } });
  await button(page, "続きから");
  await play(page, "2g", "2f");
  await see(page, "5手目・あなたの番");
  await play(page, "2f", "2e");
  await see(page, "7手目・あなたの番");
});
check("途中の説明: いちばん上のレベルでも訊く", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { current: { ...PLAYING, level: 5 } });
  await button(page, "続きから");
  await play(page, "8h", "4d");
  await see(page, "ためしてみますか？", 15000);
});
// 返事の決まったエンジンの代役。自分のどの手も、700点下がったと答える
const fakeEngine = (page) => page.evaluateOnNewDocument(() => {
  let count = 0, listen;
  const reply = (command) => {
    if (command === "usi") return ["usiok"];
    if (command === "isready") return ["readyok"];
    if (command.startsWith("position")) count = command.split(" ").length - (command.includes("moves") ? 3 : 2);
    if (!command.startsWith("go")) return [];
    const usi = count % 2 === 0 ? "6i7h" : { 3: "8c8d", 5: "9c9d" }[count] ?? "1c1d";
    return [`info depth 9 multipv 1 score cp ${count % 2 === 0 ? 500 : 200} pv ${usi}`, `bestmove ${usi}`];
  };
  Object.defineProperty(window, "YaneuraOu_K_P", { set() {}, get: () => async () => ({ terminate() {}, addMessageListener(f) { listen = f; },
    postMessage: (command) => setTimeout(() => reply(command).forEach((l) => listen(l))) }) });
});
check("止めて教える: 続けて悪い手を指すと止まり、取られそうな駒を自分で見つけて、指し直せる", async ({ context, url }) => {
  const page = await open(context, url);
  await fakeEngine(page);
  await seed(page, { ...course({ passed: localDate(-1), stage: 6, day: localDate(-2) }), current: { ...PLAYING, level: 5 } });
  await button(page, "続きから");
  await play(page, "8h", "4d");
  await see(page, "5手目・あなたの番"); // 1回だけなら止めない
  await play(page, "2g", "2f");
  await see(page, "いっしょに見ますか？");
  await fits(page);
  const shot = (n) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/stuck${n}.png` });
  await shot(1);
  await button(page, "いっしょに見る");
  await see(page, "3手目と5手目は、どちらも、もっと良い手がありました");
  await fits(page);
  await button(page, "次へ");
  await see(page, "上から順に見ます");
  await fits(page);
  await shot(2);
  await button(page, "次へ");
  await see(page, "見る所3です");
  await fits(page);
  await shot(3);
  await tap(page, sq("4d"));
  await button(page, "答え合わせ");
  await see(page, "見えています");
  await button(page, "次へ");
  await see(page, "見る所3：取られそうな駒は？");
  assert.deepEqual(await list(page, ".cell.missed"), ["4d"]);
  await fits(page);
  await shot(4);
  await button(page, "次へ");
  await see(page, "「指し直す」を押すと、この対局はレベルに数えません");
  await fits(page);
  await shot(5);
  await button(page, "指し直す");
  await see(page, "5手目・あなたの番");
  const { current } = await saved(page);
  assert.deepEqual(current.moves, ["7g7f", "3c3d", "8h4d", "8c8d"]);
  assert.deepEqual([current.assist, "level" in current], [true, false]); // レベルにも理解にも数えない
});
check("止めて教える: 見ないで続けられて、すぐにはまた止まらない", async ({ context, url }) => {
  const page = await open(context, url);
  await fakeEngine(page);
  await seed(page, { ...course({ passed: localDate(-1), stage: 6, day: localDate(-2) }), current: { ...PLAYING, level: 5 } });
  await button(page, "続きから");
  await play(page, "8h", "4d");
  await see(page, "5手目・あなたの番");
  await play(page, "2g", "2f");
  await button(page, "このまま続ける");
  await see(page, "7手目・あなたの番");
  await fits(page);
  await play(page, "1g", "1f");
  await see(page, "9手目・あなたの番");
  assert.equal((await saved(page)).current.level, 5);
});
check("レベル: 勝つと上がり、弱点と次の目標が出る", async ({ context, url }) => {
  const page = await open(context, url);
  await see(page, "あなたのレベル：2 / 5（仮）");
  // 相手の玉を G*5b で詰ませる直前
  const moves = "2h4h 5c5d 2g2f 6a6b 4h1h 2c2d 5i5h 4c4d 7g7f 8b9b 8h4d 4a3b 6i7h 1c1d 4d6b+ 5a4a".split(" ");
  await seed(page, { games: [BAD_GAME], current: { id: "c", startedAt: "", moves, assist: false, level: 2, result: null, by: null, evals: Array(16).fill(EV), drops: null } });
  await button(page, "続きから");
  await tap(page, '[data-hand="black-gold"]');
  await tap(page, sq("5b"));
  await button(page, "指す");
  await see(page, "あなたの勝ち");
  await button(page, "振り返る");
  await see(page, "レベル3に上がりました！", 15000);
  await button(page, "ホームへ");
  await see(page, "レベル3の相手と対局する");
});
// 4四の角を取られるまま放っておく。10手目からの局面で基礎練習を作れる
const WEAK_MOVES = "7g7f 3c3d 8h4d 9c9d 9g9f 9d9e 9f9e 1c1d 1g1f 1d1e 1f1e 2b4d".split(" ");
const WEAK_GAME = { ...BAD_GAME, moves: WEAK_MOVES, evals: WEAK_MOVES.concat("").map((_, i) => (i % 2 === 1 ? { score: { cp: 900 }, pv: [] } : EV)),
  drops: [{ ply: 10, move: "1f1e", drop: 900, kind: "material" }] };
check("弱点: 診断、直し方、基礎練習、自分の失敗", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [WEAK_GAME] });
  await see(page, "次はこれ");
  await button(page, "直し方を見る");
  await see(page, "ねらわれている駒に気づいていない");
  await button(page, "基礎練習をする");
  await see(page, "取られると損する自分の駒は？");
  await fits(page);
  await tap(page, sq("9e"));
  await tap(page, sq("9e")); // さわり直すと消える
  assert.deepEqual(await list(page, ".chosen"), []);
  // 角のききを見落とす人として答える
  const slip = async () => {
    await button(page, "答え合わせ");
    await see(page, "相手のどの駒が、この角を取れる？");
    assert.deepEqual(await list(page, ".asked"), ["4d"]);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/probe.png` });
    await fits(page);
    await tap(page, sq("4c"));
    await button(page, "これで答える");
    await see(page, "角が、遠くまで届くこと");
    await see(page, "相手の2二の角は、4四へ行けます。");
    assert.deepEqual([await list(page, ".missed"), await list(page, ".hit")], [["2b"], ["3c"]]);
    await fits(page);
  };
  await slip();
  await see(page, "たぶん、ここがわかっていません");
  await button(page, "もう一度考える");
  await tap(page, sq("4d"));
  await button(page, "答え合わせ");
  await see(page, "できました！");
  await button(page, "次の問題");
  await slip();
  await see(page, "今日2回目");
  await button(page, "答えを見る");
  await see(page, "4四の角は、相手の2二の角と4三の歩に取られます。");
  await button(page, "おわり");
  await see(page, "2問のうち、0問を1回で正解");
  await see(page, "わかっていないのは「角が、遠くまで届くこと」です");
  await button(page, "角の動きを練習する");
  await see(page, "が動けるマスは？");
  await button(page, "答え合わせ");
  await see(page, "角");
  await button(page, "答えを見る");
  await fits(page);
  await button(page, "ホーム");
  await see(page, "練習でわかった、つまずきの元");
  assert.deepEqual((await saved(page)).quizzes.map((q) => [q.topic, q.count, q.right]), [["safe", 2, 0]]); // 駒の動きだけの練習は残さない
  await see(page, "「角が、遠くまで届くこと」が、まだわかっていません");
  await button(page, "自分の失敗を盤で見る");
  await see(page, "あなたは、1六の歩で、相手の1五の歩を取りました。", 10000);
});
check("基礎練習: もう一度考えるとき、まちがいが少なければ、合っていたマスは残る", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [WEAK_GAME], causes: ["a", "b"].map((key) => ({ key, date: localDate(), id: "far", type: "bishop" })) });
  await button(page, "直し方を見る");
  await button(page, "角の動きを練習する");
  await see(page, "が動けるマスは？");
  // まちがいが多いと、選び直し。合っていたマスがあれば、次は選んだまま
  for (const x of "123456789") for (const y of "abcdefghi") await tap(page, sq(x + y));
  await button(page, "答え合わせ");
  await button(page, "もう一度考える");
  assert.deepEqual(await list(page, ".chosen"), []);
  await button(page, "答え合わせ");
  const [one] = await list(page, ".cell.pick"); // 見落としたマスを1つ教わる
  await button(page, "もう一度考える");
  await tap(page, sq(one));
  await button(page, "答え合わせ");
  await button(page, "もう一度考える");
  await see(page, "合っていたマスは、選んだままです。");
  assert.deepEqual(await list(page, ".chosen"), [one]);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/retry.png` });
  await fits(page);
  await button(page, "答え合わせ");
  await button(page, "答えを見る");
});
check("盤: 外に数字が出て、マスの列と段に合う", async ({ context, url }) => {
  const page = await startGame(context, url);
  const [files, ranks, off] = await page.evaluate(() => {
    const mid = (e, k) => { const r = e.getBoundingClientRect(); return k === "x" ? r.x + r.width / 2 : r.y + r.height / 2; };
    const f = [...document.querySelectorAll(".files span")], r = [...document.querySelectorAll(".ranks span")];
    const cell = (s) => document.querySelector(`[data-sq="${s}"]`);
    return [f.map((e) => e.textContent).join(""), r.map((e) => e.textContent).join(""),
      Math.max(...f.map((e) => Math.abs(mid(e, "x") - mid(cell(e.textContent + "a"), "x"))), ...r.map((e, i) => Math.abs(mid(e, "y") - mid(cell("5" + "abcdefghi"[i]), "y"))))];
  });
  assert.deepEqual([files, ranks], ["987654321", "一二三四五六七八九"]);
  assert.ok(off < 1, `ずれ ${off}`);
  await fits(page);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 375, "横にはみ出す");
});
check("解析: 1手も指さない投了でも止まらない", async ({ context, url }) => {
  const page = await startGame(context, url);
  page.on("dialog", (d) => d.accept());
  await button(page, "投了");
  await see(page, "大きく悪い手はありませんでした", 15000);
});
check("ドリル: 不正解、咎め方、解き直し", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { drills: [DRILL] });
  await button(page, "今日のドリル（1問）");
  await screen(page, "drill");
  await see(page, "駒の取り合いも考えて、いちばん良い手をさがしてください");
  await see(page, "ここで指す手は？"); // 説明を読みながら、すぐ指せる
  await fits(page);
  await play(page, "8h", "4d");
  await see(page, "不正解", 10000);
  await see(page, "あなたは、8八の角を4四に動かしました");
  await fits(page);
  let [d] = (await saved(page)).drills;
  assert.deepEqual([d.stage, d.due], [1, localDate(1)]);
  await fits(page);
  await button(page, "次へ"); // 相手の手だけを見せて、自分の手は自分で選ぶ
  await see(page, "もしこうなったら、あなたはどうしますか？", 10000);
  await fits(page);
  await shoot(page, "drill1");
  await button(page, "前の盤から\n指し直す"); // 問題の盤へ戻る
  await see(page, "ここで指す手は？");
  await see(page, "次は、ここを見ましょう"); // 解き直しの間も出しておく
  assert.equal(await page.$eval(sq("8h"), (e) => e.textContent), "角");
  await fits(page);
  await shoot(page, "drill2");
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent === "答えを見る"));
  await play(page, "2g", "2f");
  await see(page, "正解", 10000);
  [d] = (await saved(page)).drills;
  assert.deepEqual([d.stage, d.history.length], [1, 1]);
  await button(page, "おわり");
  await screen(page, "home");
});
check("ドリル: 最初から正解、答えを見る", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { drills: [DRILL, { ...DRILL, id: "g-3", key: "k2", due: "2026-01-02" }] });
  await button(page, "今日のドリル（2問）");
  await play(page, "2g", "2f");
  await see(page, "正解", 10000);
  assert.deepEqual((await saved(page)).drills.map((d) => d.stage), [1, 0]);
  await button(page, "次の問題");
  await play(page, "8h", "4d");
  await see(page, "不正解", 10000);
  await button(page, "次へ");
  await see(page, "もしこうなったら、あなたはどうしますか？", 10000);
  await button(page, "理由を\n見る");
  await toEnd(page);
  await button(page, "前の盤から\n指し直す");
  await button(page, "答えを見る");
  await see(page, "答えは", 10000);
  await button(page, "おわり");
});
check("データ: 書き出して読み込む。壊れたファイルは断る", async ({ context, url }) => {
  const fs = require("fs"), dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "shogi-"));
  const page = await open(context, url);
  page.on("dialog", (d) => d.accept());
  await seed(page, { drills: [DRILL], firstUsed: "2026-01-01" });
  await see(page, "最後の書き出しから7日以上");
  const client = await page.createCDPSession();
  await client.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: dir, browserContextId: context.id });
  await button(page, "書き出し");
  let file;
  for (let i = 0; i < 50 && !file; i++) { await new Promise((r) => setTimeout(r, 100)); file = fs.readdirSync(dir).find((f) => f.endsWith(".json")); }
  assert.ok(file, "ファイルができない");
  file = path.join(dir, file);
  const bad = path.join(dir, "bad.json");
  fs.writeFileSync(bad, "こわれている");
  await seed(page, {});
  const upload = async (f) => (await page.$("input[type=file]")).uploadFile(f);
  await upload(bad);
  await see(page, "読み込めないファイルです");
  assert.equal((await saved(page)).drills.length, 0);
  await upload(file);
  await see(page, "今日のドリル（1問）");
  assert.deepEqual((await saved(page)).drills, [DRILL]);
  fs.rmSync(dir, { recursive: true });
});
check("データ: 別のタブで更新されたら止める", async ({ context, url }) => {
  const a = await startGame(context, url);
  const b = await open(context, url);
  await button(b, "続きから");
  await b.bringToFront();
  await play(b, "7g", "7f");
  await see(b, "3手目・あなたの番", 15000);
  await a.bringToFront();
  await play(a, "2g", "2f");
  await see(a, "別のタブで更新されました");
  assert.equal((await saved(a)).current.moves[0], "7g7f");
  await button(a, "読み直す");
  await ready(a);
  await button(a, "続きから");
  await see(a, "3手目・あなたの番");
});
check("データ: 保存できないときは知らせる", async ({ context, url }) => {
  const page = await open(context, url);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("x", "QuotaExceededError"); }; });
  await button(page, "レベル2の相手と対局する");
  await screen(page, "game");
  await see(page, "保存できません。ホームで書き出しを");
  await fits(page);
  await button(page, "ホーム");
  await see(page, "保存できませんでした。書き出してください");
  await button(page, "書き出し");
  await see(page, "保存できませんでした。書き出してください");
});
check("データ: 読み込みの失敗は、対局に移ると消える", async ({ context, url }) => {
  const fs = require("fs"), file = path.join(fs.mkdtempSync(path.join(require("os").tmpdir(), "shogi-")), "bad.json");
  fs.writeFileSync(file, "こわれている");
  const page = await open(context, url);
  await (await page.$("input[type=file]")).uploadFile(file);
  await see(page, "読み込めないファイルです");
  await button(page, "レベル2の相手と対局する");
  await screen(page, "game");
  assert.ok(!(await page.evaluate(() => document.body.innerText)).includes("読み込めない"), "お知らせが残っている");
  await fits(page);
  fs.rmSync(path.dirname(file), { recursive: true });
});
check("解析: 終わるまで画面を消させない", async ({ context, url }) => {
  const page = await open(context, url);
  await page.evaluate(() => {
    window.locks = [];
    Object.defineProperty(navigator, "wakeLock", { value: { request: async () => { locks.push("on"); return { release: async () => { locks.push("off"); } }; } } });
  });
  page.on("dialog", (d) => d.accept());
  await button(page, "レベル2の相手と対局する");
  await button(page, "投了");
  await see(page, "大きく悪い手はありませんでした", 15000);
  assert.deepEqual(await page.evaluate(() => locks), ["on", "off"]);
});
check("盤: 持ち駒が7種類ずつあっても収まる", async ({ context, url }) => {
  const page = await startGame(context, url);
  const overflow = await page.evaluate(async () => {
    const at = (p) => import(new URL(p, location.href).href);
    const [{ createBoard }, { Position }] = await Promise.all([at("js/board.mjs"), at("vendor/tsshogi/position.mjs")]);
    const root = document.querySelector(".table");
    createBoard(root, () => {}).show({ pos: Position.newBySFEN("4k4/9/9/9/9/9/9/9/4K4 b RB2G2S2N2L9Prb2g2s2n2l9p 1"), canMove: true, assist: {} });
    return [...root.querySelectorAll(".hand")].map((e) => [e.querySelectorAll("button").length, e.scrollWidth <= e.clientWidth]);
  });
  assert.deepEqual(overflow, [[7, true], [7, true]]);
  await fits(page);
});

// 読み直しが Service Worker の準備より早いと、設定が付かないまま止まることがあった
check("起動: 決めた相手のほかへは通信できない", async ({ context, url }) => {
  const page = await open(context, url);
  const blocked = await page.evaluate(async () => {
    const seen = [];
    document.addEventListener("securitypolicyviolation", (e) => seen.push(e.effectiveDirective));
    await fetch("https://example.com/").catch(() => {});
    new Image().src = "https://example.com/a.png";
    document.head.append(Object.assign(document.createElement("script"), { src: "https://example.com/a.js" }));
    await new Promise((r) => setTimeout(r, 300));
    return seen.map((d) => d.replace("-elem", "")).sort();
  });
  assert.deepEqual(blocked, ["connect-src", "img-src", "script-src"]);
  page.problems.length = 0; // わざと止めさせた分
});
check("起動: 初めて開いても必ず始まる", async ({ browser, url }) => {
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let i = 0; i < 6; i++) {
      const context = await browser.createBrowserContext();
      await open(context, url);
      await context.close();
      await breathe(url);
    }
  }));
});

// 設定が付く前の古いページをブラウザが控えから復元し、更新を重ねると止まることがあった
check("起動: 初めて開いたときは、読み直しが終わるまでアプリの部品を読み込まない", async ({ context, url }) => {
  const page = await context.newPage(), asked = [];
  const proxy = http.createServer(async (req, res) => {
    asked.push(req.url);
    const from = await fetch(new URL(req.url, url));
    res.writeHead(from.status, { "content-type": from.headers.get("content-type") }).end(Buffer.from(await from.arrayBuffer()));
  });
  await new Promise((r) => proxy.listen(0, r));
  try {
    const { pathname } = new URL(url);
    await page.goto(`http://localhost:${proxy.address().port}${pathname}`).catch(() => {}); // 読み直しで取り消されることがある
    await ready(page);
    const app = asked.findIndex((u) => u.endsWith("/js/app.mjs"));
    assert.ok(app > asked.indexOf(pathname, 1), asked.slice(0, 12).join());
  } finally {
    proxy.close();
    proxy.closeAllConnections();
  }
});
// 公開の確認が、通信の失敗だけで取り消されることがあった。アプリの故障は、読み直しても見のがさない
check("道具: 公開ページでファイルを受け取れなかったときだけ、2回まで読み直す", async ({ context, url }) => {
  const { pathname } = new URL(url);
  const start = async (host, times) => { // アプリの部品を、ページの読み込み times 回分だけ渡さない
    let lost = false;
    const proxy = http.createServer(async (req, res) => {
      if (req.url === pathname && lost) { times--; lost = false; }
      if (req.url.endsWith("/js/app.mjs") && times > 0) { lost = true; return req.socket.destroy(); }
      const from = await fetch(new URL(req.url, url));
      res.writeHead(from.status, { "content-type": from.headers.get("content-type") }).end(Buffer.from(await from.arrayBuffer()));
    });
    await new Promise((r) => proxy.listen(0, r));
    try {
      const page = await open(context, `http://${host}:${proxy.address().port}${pathname}`);
      assert.deepEqual(page.problems, []);
    } finally {
      for (const p of await context.pages()) await p.close();
      proxy.close();
      proxy.closeAllConnections();
    }
  };
  await start("127.0.0.1", 2); // localhost でなければ、公開ページとして扱う
  await assert.rejects(start("127.0.0.1", 99), /始まらない.*Failed to fetch/);
  await assert.rejects(start("localhost", 1), /始まらない.*Failed to fetch/);
});
check("起動: 何度更新しても始まる", async ({ browser, url }) => {
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let i = 0; i < 4; i++) {
      const context = await browser.createBrowserContext();
      const page = await open(context, url);
      for (let k = 0; k < 5; k++) { await page.reload(); await ready(page); }
      await context.close();
      await breathe(url);
    }
  }));
});

// ---- 棒銀練習 ----
const course = (over) => ({ bogin: { stage: 1, done: [], day: null, passed: null, checked: false, words: ["bogin", "square", "file2", "file3", "file8", "promote"], ...over } });
async function bogin(context, url, over) {
  const page = await open(context, url);
  await seed(page, course(over));
  await button(page, "棒銀を練習する");
  await screen(page, "bogin");
  if (over.stage < 6) await button(page, "始める");
  return page;
}
// 説明があれば、読み終えるまで進める
async function skip(page) {
  for (;;) {
    const name = await page.waitForFunction(() => {
      const names = [...document.querySelectorAll("button")].map((b) => b.textContent);
      return ["次へ", "始める", "わかった", "指してみる"].find((n) => names.includes(n)) ?? (names.includes("指す") && "指せる");
    }, { timeout: 30000 }).then((v) => v.jsonValue());
    if (name === "指せる") return;
    await fits(page);
    await button(page, name);
  }
}
const myTurn = async (page, n) => { await skip(page); await turnIs(page, n); };
const turnIs = (page, n) => page.waitForFunction((k) => document.querySelector(".side")?.textContent === `${k}手目`
  && [...document.querySelectorAll("button")].some((b) => b.textContent === "指す"), { timeout: 30000 }, n)
  .catch(async () => { throw new Error(`${n}手目にならない: ${(await page.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(0, 200)}`); });
// 案内の印のとおりに、終わるまで指す
async function follow(page, limit = 18) {
  for (let i = 0; i <= limit; i++) { // 最後の1回は、区切りの画面を見るため
    const state = await page.waitForFunction(() => {
      const has = (t) => [...document.querySelectorAll("button")].some((b) => b.textContent === t);
      return ["次へ", "始める", "わかった", "指してみる"].find(has) ?? ( has("指す") ? "move" : has("もう1回") || has("次の段階へ") ? "end" : null);
    }, { timeout: 30000 }).then((v) => v.jsonValue());
    await fits(page);
    if (state === "end") return;
    if (state !== "move") { await button(page, state); i--; continue; }
    const [from] = await list(page, ".cell.asked"), [to] = await list(page, ".cell.hit");
    if (from) await tap(page, sq(from));
    else {
      const name = await page.$eval(".talk", (e) => e.textContent.match(/持ち駒の(.)/)[1]);
      await tap(page, await page.$$eval('[data-hand^="black-"]', (es, n) => `[data-hand="${es.find((e) => e.textContent.startsWith(n)).dataset.hand}"]`, name));
    }
    await tap(page, sq(to));
    if (await page.$(".promote")) await button(page, await page.evaluate(() => /成り|成って/.test(document.querySelector(".talk").textContent)) ? "成る" : "成らない");
    const n = await page.$eval(".side", (e) => e.textContent);
    await button(page, "指す");
    await page.waitForFunction((k) => document.querySelector(".side").textContent !== k || /成功！|勝ちました|区切ります/.test(document.body.innerText), { timeout: 30000 }, n);
  }
  throw new Error(`終わらない。画面: ${(await page.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(0, 300)}`);
}
// 角をただで捨てて、止められるところまで
async function blunder(page) {
  await play(page, "7g", "7f");
  await myTurn(page, 3);
  await tap(page, sq("8h")); await tap(page, sq("3c")); await button(page, "成る");
  await button(page, "指す");
  await see(page, "取られると損する自分の駒は？", 20000);
}

check("棒銀: 前の回で読んだ目標の説明は、くり返さない。「説明」で読み直せる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { ...course({}), practices: [{ id: "p", tactic: "bogin", startedAt: "", stage: 1, foe: "open", retry: false, moves: ["2g2f", "8c8d"], stops: [], result: null }] });
  await button(page, "棒銀を練習する");
  await button(page, "始める");
  await turnIs(page, 1);
  await fits(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/lesson.png` });
  await button(page, "説明");
  await toEnd(page);
  await button(page, "指してみる");
  await turnIs(page, 1);
});
check("棒銀: 段階1を案内どおりに指すと、段階2へ進む", async ({ context, url }) => {
  const page = await open(context, url);
  const top = await page.evaluate(() => document.body.innerText.indexOf("棒銀練習") < document.body.innerText.indexOf("あなたのレベル"));
  assert.ok(top, "いちばん上にない");
  await button(page, "棒銀を練習する");
  await see(page, "棒銀ってなに？");
  await fits(page);
  await follow(page);
  await see(page, "成功！");
  await see(page, "段階2に進みました");
  const { bogin: b, games, current, practices } = await saved(page);
  assert.equal(b.stage, 2);
  assert.equal(practices.length, 1);
  assert.deepEqual([practices[0].result, practices[0].stage, practices[0].foe, practices[0].retry, practices[0].stops], ["dragon", 1, "open", false, []]);
  assert.ok(practices[0].moves.length >= 10);
  for (const w of ["bogin", "square", "promote"]) assert.ok(b.words.includes(w), w);
  assert.deepEqual([games, current], [[], null]);
  await button(page, "次の段階へ");
  await see(page, "今度の相手は、金で");
  await myTurn(page, 1);
  await see(page, "2七の歩を2六に動かします");
});
for (const stage of [2, 3]) {
  check(`棒銀: 段階${stage}も、案内どおりに指すと進む`, async ({ context, url }) => {
    const page = await bogin(context, url, { stage });
    await follow(page);
    // 相手の手しだいで、18手までに決まらない回がある。そのときは練習する人と同じように、もう1回やる
    for (let i = 0; i < 2 && await page.evaluate(() => document.body.innerText.includes("まだ成功していません")); i++) {
      await button(page, "もう1回");
      await follow(page);
    }
    await see(page, `段階${stage + 1}に進みました`);
    await fits(page);
  });
}
check("棒銀: 駒を捨てる手は止めて聞き返し、指し直せる", async ({ context, url }) => {
  const page = await bogin(context, url, { stage: 2 });
  await myTurn(page, 1);
  await blunder(page);
  await fits(page);
  await tap(page, sq("3c"));
  await button(page, "答え合わせ");
  await see(page, "見えています");
  await button(page, "指し直す");
  await myTurn(page, 3);
  assert.equal(await page.$eval(sq("8h"), (e) => e.textContent), "角");
  assert.equal((await saved(page)).bogin.stage, 2);
});
check("棒銀: 聞かれて間違えると、つまずきを判断して残す", async ({ context, url }) => {
  const page = await bogin(context, url, { stage: 2 });
  await myTurn(page, 1);
  await blunder(page);
  await tap(page, sq("5e"));
  await button(page, "答え合わせ");
  await see(page, "駒の見分け方");
  const { causes, practices } = await saved(page);
  assert.equal(causes.length, 1);
  assert.equal(practices[0].stops[0].cause.id, causes[0].id);
  await button(page, "もう一度考える");
  await tap(page, sq("3c"));
  await button(page, "答え合わせ");
  await see(page, "できました！");
  await button(page, "指し直す");
  await myTurn(page, 3);
});
check("棒銀: 段階4は目標と行き先だけ、段階5は何も出ない", async ({ context, url }) => {
  const page = await bogin(context, url, { stage: 4 });
  await myTurn(page, 1);
  await see(page, "次の目標：歩を2五へ");
  assert.deepEqual([await list(page, ".cell.asked"), await list(page, ".cell.hit")], [[], ["2e"]]);
  await seed(page, course({ stage: 5 }));
  await button(page, "棒銀を練習する");
  await myTurn(page, 1);
  assert.deepEqual(await list(page, ".cell.hit, .cell.asked"), []);
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /次の目標/);
});
check("棒銀: 目標と違っても損のない手は止めない", async ({ context, url }) => {
  const page = await bogin(context, url, { stage: 2 });
  await myTurn(page, 1);
  const size = () => page.$eval(sq("5e"), (e) => e.getBoundingClientRect().width);
  const before = await size();
  await play(page, "9g", "9f");
  assert.equal(await size(), before, "考えている間に、盤の大きさが変わる");
  await myTurn(page, 3);
  await see(page, "さっきの手でも、かまいません。");
  await fits(page);
});
check("棒銀: 止められた手と、途中でやめた回が残る", async ({ context, url }) => {
  const page = await bogin(context, url, { stage: 2 });
  await myTurn(page, 1);
  assert.deepEqual((await saved(page)).practices ?? [], []);
  await blunder(page);
  await button(page, "ホーム");
  const { practices: [run], ...rest } = await saved(page);
  assert.equal(rest.current, null);
  assert.deepEqual([run.stops, run.moves.length, run.result], [[{ ply: 2, move: "8h3c+" }], 2, null]);
});
check("棒銀: 段階5で止められたら、ホームへ戻っても0回から", async ({ context, url }) => {
  const page = await bogin(context, url, { stage: 5, done: ["open", "solid"] });
  await myTurn(page, 1);
  await blunder(page);
  assert.deepEqual((await saved(page)).bogin.done, []);
  await see(page, "続けた回数は0に戻ります");
  await button(page, "ホーム");
  await see(page, "段階5 / 6");
});
check("棒銀: 考えている間にホームへ戻れる", async ({ context, url }) => {
  const page = await bogin(context, url, { stage: 2 });
  await myTurn(page, 1);
  await play(page, "9g", "9f");
  await button(page, "ホーム");
  await new Promise((r) => setTimeout(r, 3000));
  await screen(page, "home");
  await see(page, "棒銀練習");
});
check("棒銀: エンジンが止まっても、同じ局面から続く", async ({ context, url }) => {
  const page = await bogin(context, url, { stage: 5 }); // 段階5の1手目では、まだエンジンを使わない
  await myTurn(page, 1);
  await page.evaluate(() => {
    const { append } = Element.prototype;
    document.head.append = (el) => setTimeout(() => el.onerror());
    window.restoreEngine = () => { document.head.append = append; };
  });
  await play(page, "2g", "2f");
  await see(page, "エンジンが止まりました", 40000);
  await page.evaluate(() => window.restoreEngine());
  await button(page, "もう一度");
  await myTurn(page, 3);
  assert.equal(await page.$eval(sq("2f"), (e) => e.textContent), "歩");
});
check("棒銀: 段階5を終えた日は続きは明日。7日後に確認が出る", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, course({ stage: 6, day: localDate() }));
  await see(page, "続きは明日です");
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /棒銀を練習する/);
  await seed(page, course({ stage: 6, day: localDate(-20), passed: localDate(-3) }));
  await see(page, "棒銀練習　合格");
  assert.ok(await page.evaluate(() => document.body.innerText.indexOf("棒銀練習") > document.body.innerText.indexOf("相手と対局する")), "対局の下にない");
  await seed(page, course({ stage: 6, day: localDate(-20), passed: localDate(-7) }));
  await button(page, "棒銀を確認する");
  await myTurn(page, 1);
  await see(page, "棒銀の確認");
});
check("棒銀: 言葉の意味と、終えた段階のやり直し", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, course({ stage: 3 }));
  await button(page, "前の段階・言葉の意味");
  await button(page, "2筋");
  assert.equal((await list(page, ".cell.hit")).length, 9);
  await fits(page);
  await button(page, "もどる");
  await button(page, "やり直す");
  await follow(page);
  await see(page, "成功！");
  assert.equal((await saved(page)).bogin.stage, 3);
});
// ---- 右四間飛車 ----
const migi = (over) => { const { words, ...rest } = course().bogin; return { ...course({ stage: 4 }), migi: { ...rest, words: ["migi", "file4", "diagonal"], ...over } }; };
for (const stage of [1, 2, 3]) {
  check(`右四間: 段階${stage}を案内どおりに指すと進む`, async ({ context, url }) => {
    const page = await open(context, url);
    await seed(page, stage === 1 ? course({ stage: 4 }) : migi({ stage }));
    await button(page, "右四間飛車を練習する");
    await screen(page, "bogin");
    if (stage === 1) await see(page, "右四間飛車ってなに？");
    await follow(page);
    await see(page, `段階${stage + 1}に進みました`);
    await fits(page);
    const { bogin: b, migi: m, practices } = await saved(page);
    assert.deepEqual([b.stage, m.stage, practices.at(-1).tactic, practices.at(-1).foe], [4, stage + 1, "migi", ["open", "gold", "solid"][stage - 1]]);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/migi${stage}.png` });
    await button(page, "ホーム"); await screen(page, "home");
    await button(page, "過去の対局");
    await row(page, `右四間飛車　段階${stage}　成功`);
  });
}
check("右四間: ホームに並び、棒銀の段階3までは、棒銀を先にすすめる", async ({ context, url }) => {
  const page = await open(context, url);
  await see(page, "右四間飛車を練習する");
  await see(page, "棒銀の段階3を終えてからが、おすすめです");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/home.png`, fullPage: true });
  await seed(page, course({ stage: 4 }));
  assert.doesNotMatch(await text(page), /おすすめです/);
});
check("右四間: 最後に練習した戦法の目標が、対局に出る", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { ...migi({ stage: 2 }), practices: [{ ...RUN, id: "a" }, { ...RUN, id: "b", tactic: "migi" }] });
  await button(page, "レベル2の相手と対局する");
  await button(page, "右四間飛車の案内つきで始める");
  await see(page, "右四間飛車の次の目標：歩を4六へ", 20000); // どの戦法の案内かがわかる
  await fits(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/guide.png` });
});
check("対局: 始めるときに、案内なしを選べて、開き直しても出ない", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { ...migi({ stage: 2 }), practices: [{ ...RUN, id: "b", tactic: "migi" }] });
  await button(page, "レベル2の相手と対局する");
  await see(page, "案内を出しますか？");
  assert.equal((await saved(page)).current, null); // 選ぶまで始めない
  await fits(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/choose.png` });
  await button(page, "案内なしで始める");
  const none = async () => {
    await see(page, "1手目・あなたの番");
    await new Promise((r) => setTimeout(r, 3000));
    assert.doesNotMatch(await text(page), /次の目標/);
  };
  await none();
  await page.reload();
  await ready(page);
  await button(page, "続きから");
  await none();
  page.on("dialog", (d) => d.accept());
  await button(page, "投了");
  await screen(page, "result");
  assert.equal("guide" in (await saved(page)).games[0], false); // 記録の形は変えない
});
check("対局: 「指す」は、手を選ぶと画面の幅の6割より広い。投了と解説は選ぶ前だけ出る", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { current: { ...GAME("g"), moves: ["7g7f", "3c3d"], result: null, by: null, evals: [], drops: null } });
  await button(page, "続きから");
  await see(page, "3手目・あなたの番");
  const bar = () => page.$$eval(".bar button", (bs) => bs.map((b) => b.textContent.replace("\n", "")));
  const shot = (n) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/bar${n}.png` });
  assert.deepEqual(await bar(), ["投了", "今の手を解説", "ヒント", "指す"]);
  await shot(1);
  await tap(page, sq("2g"));
  assert.deepEqual(await bar(), ["投了", "今の手を解説", "ヒント", "指す"]); // 行き先はまだ
  await tap(page, sq("2f"));
  assert.deepEqual(await bar(), ["選び直す", "指す"]);
  assert.ok(await page.$eval(".bar .main", (b) => b.offsetWidth / innerWidth) > 0.6);
  await fits(page);
  await shot(2);
  await button(page, "選び直す");
  assert.deepEqual([await bar(), await list(page, ".sel, .to")], [["投了", "今の手を解説", "ヒント", "指す"], []]);
  await play(page, "2g", "2f");
  await see(page, "5手目・あなたの番", 20000);
  assert.deepEqual(await bar(), ["投了", "今の手を解説", "ヒント", "指す"]);
});
check("対局: 最後に練習した戦法に合格していれば、案内を訊かずに始まる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { ...course({ stage: 6, day: localDate(-20), passed: localDate(-3) }), practices: [RUN] });
  await button(page, "レベル2の相手と対局する");
  await screen(page, "game");
});
check("右四間: 言葉の説明と、段階4の目標だけの画面", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, migi({ stage: 4 }));
  await button(page, "右四間飛車を練習する");
  await button(page, "始める");
  await see(page, "次の目標：歩を4六へ", 20000);
  assert.deepEqual([await list(page, ".cell.hit"), await list(page, ".cell.asked")], [["4f"], []]);
  await fits(page);
});
check("対局: 合格までは次の目標が出て、選んだ駒は消えない", async ({ context, url }) => {
  const page = await startGame(context, url);
  await tap(page, sq("2g"));
  assert.deepEqual(await list(page, ".sel"), ["2g"]);
  await see(page, "次の目標：歩を2五へ", 20000);
  assert.deepEqual([await list(page, ".sel"), await list(page, ".cell.hit")], [["2g"], ["2e"]]);
  await fits(page);
  await tap(page, sq("2f"));
  await button(page, "指す");
  await see(page, "3手目・あなたの番", 20000);
});
check("対局: 合格後と、自分の16手目からは目標を出さない", async ({ context, url }) => {
  const page = await open(context, url);
  const none = async () => {
    await see(page, "あなたの番");
    await new Promise((r) => setTimeout(r, 3000));
    assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /次の目標/);
  };
  const game = (moves) => ({ current: { id: "g", startedAt: "", moves, assist: false, level: 2, result: null, by: null, evals: [], drops: null } });
  await seed(page, { ...course({ stage: 6, day: localDate(-20), passed: localDate(-3) }), ...game([]) });
  await button(page, "続きから");
  await none();
  const long = Array.from({ length: 32 }, (_, i) => ["2h3h", "8b7b", "3h2h", "7b8b"][i % 4]);
  await seed(page, game(long.slice(0, 28)));
  await button(page, "続きから");
  await see(page, "次の目標", 20000);
  await seed(page, game(long.slice(0, 30)));
  await button(page, "続きから");
  await see(page, "棒銀の案内は終わり");
  await see(page, "案内はここまでです");
  await fits(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/guide-end.png` });
  await none();
  await seed(page, game(long));
  await button(page, "続きから");
  await none();
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /案内/);
});
check("棒銀: このまま最後まで指すと、レベルに数えない対局になる", async ({ context, url }) => {
  const page = await bogin(context, url, { stage: 1 });
  page.on("dialog", (d) => d.accept());
  await follow(page);
  await button(page, "このまま最後まで指す");
  await screen(page, "game");
  const { current } = await saved(page);
  assert.ok(current.moves.length >= 10 && !("level" in current));
  await button(page, "投了");
  await see(page, "あと3局指すと", 60000);
  await button(page, "ホームへ");
  const file = await saved(page);
  assert.equal(file.games.length, 1);
  assert.ok(file.games[0].drops);
});
check("棒銀: 中断中の対局があれば、続きのボタンを出さない", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { ...course({ stage: 1 }), current: { id: "g", startedAt: "", moves: ["7g7f", "3c3d"], assist: false, level: 2, result: null, by: null, evals: [], drops: null } });
  await button(page, "棒銀を練習する");
  await follow(page);
  await see(page, "成功！");
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /このまま最後まで/);
  assert.equal((await saved(page)).current.moves.length, 2);
});

check("改変履歴: ホームにバージョンと更新日時が出て、変えたことを全部見られる", async ({ context, url }) => {
  const page = await open(context, url);
  const top = await page.$eval(".version", (e) => e.textContent);
  assert.match(top, /^バージョン\d+　\d+年\d+月\d+日 \d\d:\d\d 更新$/);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/version-home.png` });
  await button(page, "改変履歴");
  const names = await page.$$eval(".card", (es) => es.map((e) => `${e.querySelector("b").textContent}　${e.querySelector("p").textContent}`));
  assert.equal(names[0], top);
  assert.equal(names.length, parseInt(top.match(/\d+/)[0]));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/version-list.png` });
  assert.ok(await page.$eval("button", (e) => e.textContent === "ホームへ" && e.getBoundingClientRect().bottom < 80)); // 履歴が長くなっても、開いてすぐ戻れる
  await button(page, "ホームへ");
  await see(page, "使い方");
});

check("ホームに戻るボタン: 盤のない画面でも、一番上にある", async ({ context, url }) => {
  const page = await open(context, url);
  const top = async (name) => {
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/top-${name}.png` });
    const [first, bottom, wide, homes] = await page.evaluate(() => { const bs = [...document.querySelectorAll("#app button")];
      return [bs[0].textContent, bs[0].getBoundingClientRect().bottom, document.documentElement.scrollWidth <= innerWidth, bs.filter((b) => /^ホーム/.test(b.textContent)).length]; });
    assert.ok(first === "ホームへ" && bottom < 80 && wide && homes === 1, `${name}: ${first} ${bottom} ${wide} ${homes}`);
  };
  const back = async () => { await button(page, "ホームへ"); await screen(page, "home"); };
  await seed(page, { games: Array.from({ length: 5 }, (_, i) => ({ ...WEAK_GAME, id: `w${i}` })) });
  await button(page, "直し方を見る"); await top("coach"); await back();
  await button(page, "前とくらべる"); await top("compare"); await back();
  await button(page, "前の段階・言葉の意味"); await top("menu"); await back();
  await button(page, "過去の対局"); await top("history");
  await tap(page, ".list button"); await screen(page, "result"); await top("result"); await back();
  await button(page, "直し方を見る");
  await button(page, "基礎練習をする");
  for (let end = false; !end;) { // 答えを見ながら最後の問題まで進む
    await button(page, "答え合わせ");
    for (let shown = false; !shown;) {
      const next = await page.waitForFunction(() => ["いない", "答えを見る", "次の問題", "おわり"].find((t) => [...document.querySelectorAll("button")].some((b) => b.textContent === t)), { timeout: 5000 }).then((v) => v.jsonValue());
      await button(page, next);
      shown = next === "次の問題" || next === "おわり"; end = next === "おわり";
    }
  }
  await screen(page, "coach"); await top("quiz-done"); await back();
});

// ---- 棒銀のその先 ----
const PASSED = { stage: 6, day: "2026-01-01", passed: "2026-01-02", checked: true };
const QUIZZES = (...topics) => topics.map((topic, i) => ({ id: `z${i}`, startedAt: "2026-01-01T00:00:00.000Z", topic, count: 5, right: 5 }));
const WON_RUN = (stage) => ({ id: `f${stage}`, tactic: "follow", startedAt: `2026-01-0${stage}T00:00:00.000Z`, stage, from: 2, retry: false, moves: ["2g2f", "8c8d", "2f2e"], stops: [], result: "mate" });
const shoot = (page, name) => process.env.SHOT && page.screenshot({ path: `${process.env.SHOT}/${name}.png` });
const words = (page) => page.evaluate(() => document.body.innerText);
// 説明を最後まで読む。どの画面もはみ出さないこと
async function read(page) {
  for (;;) {
    await fits(page);
    assert.ok(await page.$eval(".talk", (e) => e.scrollHeight <= e.clientHeight), `文が収まらない: ${await page.$eval(".talk", (e) => e.textContent)}`);
    if (!/次へ/.test(await page.$eval(".bar", (e) => e.textContent))) return;
    await button(page, "次へ");
  }
}
check("見分け: 初めは例で説明し、間違えると取られる所を見せ、5問の結果が残る", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, course({ stage: 1 }));
  await button(page, "続けるか変えるかを見分ける");
  await see(page, "青い銀が、2六まで来ました。");
  await shoot(page, "switch-intro");
  await read(page);
  await button(page, "問題を解く");
  let right = 0;
  for (let i = 1; i <= 5; i++) {
    await see(page, `${i} / 5`);
    await fits(page);
    if (i === 1) await shoot(page, "switch-ask");
    await tap(page, sq("5e")); // 関係のないマスでは何も起きない
    await button(page, "どちらも取られる");
    if (/行けるマスがあります/.test(await words(page))) {
      if (right === 0) await shoot(page, "switch-wrong");
      await read(page);
      await button(page, "もう一度考える");
      await tap(page, sq("1e"));
      if (/そこは取られます/.test(await words(page))) {
        await shoot(page, "switch-taken");
        await read(page);
        await button(page, "もう一度考える");
        await tap(page, sq("3e"));
      }
      await see(page, "できました！");
    } else {
      right++;
      await see(page, "正解！");
    }
    await read(page);
    await button(page, i < 5 ? "次の問題" : "おわり");
  }
  await see(page, `5問のうち、${right}問を1回で正解`);
  await see(page, "「続けるか変えるかを見分ける」が、「まだ」に変わりました。");
  await shoot(page, "switch-done");
  const { quizzes } = await saved(page);
  assert.deepEqual(quizzes.map((q) => [q.topic, q.count, q.right]), [["switch", 5, right]]);
  await button(page, "もう一度"); // 2回目は説明を出さない
  await see(page, "1 / 5");
});
check("見分け: 取られるマスを選ぶと取る手まで見せ、答えも見られる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { ...course({ stage: 1 }), quizzes: QUIZZES("switch") });
  for (let i = 0; i < 10; i++) {
    await button(page, "続けるか変えるかを見分ける");
    await tap(page, sq("3e"));
    if (/そこは取られます/.test(await words(page))) break;
    await button(page, "ホーム");
  }
  await see(page, "だから、銀のいるマスへ来られます。");
  await button(page, "次へ");
  await see(page, "銀を取りました");
  await button(page, "答えを見る");
  await see(page, "答え");
  await read(page);
  await button(page, "次の問題");
  await see(page, "2 / 5");
});
check("続き: 段階1を案内どおりに指すと勝ち、段階2へ進む", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, course({ stage: 1 }));
  await button(page, "成功の続きを指す");
  await see(page, "相手の玉を詰ますまで指します");
  await shoot(page, "follow-open");
  await read(page);
  await button(page, "始める");
  await myTurn(page, await page.$eval(".side", (e) => parseInt(e.textContent)));
  await shoot(page, "follow-1");
  await follow(page, 40);
  await see(page, "勝ちました！");
  await see(page, "段階2に進みました");
  await shoot(page, "follow-won");
  const { practices: [p], bogin: b } = await saved(page);
  assert.deepEqual([p.tactic, p.stage, p.result, p.retry, b.stage], ["follow", 1, "mate", false, 1]);
  assert.ok(p.from > 0 && p.moves.length > p.from);
  await button(page, "次の段階へ");
  await see(page, "見る所だけを言います");
  await button(page, "始める");
  await myTurn(page, await page.$eval(".side", (e) => parseInt(e.textContent)));
  assert.deepEqual(await list(page, ".cell.asked"), []);
  await see(page, "見る所");
  await shoot(page, "follow-2");
  await button(page, "ホーム");
  await see(page, "今は段階2 / 3です。");
});
check("続き: 右四間の続きは、右四間の盤から始まり、棒銀の段階と別に数える", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { ...course(PASSED), practices: [1, 2, 3].map(WON_RUN), quizzes: QUIZZES("switch") });
  await button(page, "右四間の続きを指す");
  await see(page, "右四間飛車が成功した盤です");
  await shoot(page, "migi-follow-open");
  await read(page);
  await button(page, "始める");
  await myTurn(page, await page.$eval(".side", (e) => parseInt(e.textContent)));
  await shoot(page, "migi-follow-1");
  await follow(page, 40);
  await see(page, "勝ちました！");
  await see(page, "右四間飛車の成功を");
  await shoot(page, "migi-follow-won");
  const run = (await saved(page)).practices.at(-1);
  assert.deepEqual([run.tactic, run.base, run.stage, run.result, run.moves.slice(0, 2)], ["follow", "migi", 1, "mate", ["4g4f", "8c8d"]]);
  await button(page, "ホーム");
  assert.match(await words(page), /今は段階2 \/ 3です。/);
  await button(page, "過去の対局");
  await row(page, "右四間飛車の成功の続き　段階1");
});
check("続き: 段階3は何も出ず、駒を捨てる手は止める。合格すると下へ移る", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { ...course({ stage: 1 }), practices: [WON_RUN(1), WON_RUN(2), { ...WON_RUN(3), tactic: "bogin", stage: 1, foe: "open", from: undefined, result: "dragon",
    moves: "2g2f 8c8d 2f2e 9c9d 2e2d 2c2d 2h2d 3c3d 2d2c+ 8d8e".split(" ") }] });
  await button(page, "成功の続きを指す");
  await button(page, "始める");
  await turnIs(page, 11);
  assert.deepEqual(await list(page, ".cell.asked, .cell.hit"), []);
  assert.doesNotMatch(await words(page), /見る所/);
  await play(page, "2c", "3b"); // 龍を捨てる
  await see(page, "取られると損する自分の駒は？", 20000);
  await tap(page, sq("3b"));
  await button(page, "答え合わせ");
  await button(page, "指し直す");
  await turnIs(page, 11);
  const run = (await saved(page)).practices.at(-1);
  assert.deepEqual([run.tactic, run.stage, run.from, run.stops.map((s) => s.move)], ["follow", 3, 10, ["2c3b"]]);
  await button(page, "ホーム");
  await button(page, "過去の対局");
  await row(page, "成功の続き　段階3");
  await see(page, "この手は止められました");
  await fits(page);
  await seed(page, { ...course(PASSED), practices: [1, 2, 3].map(WON_RUN), quizzes: QUIZZES("switch") });
  const t = await words(page);
  assert.ok(t.includes("合格しています。") && t.indexOf("棒銀のその先") > t.indexOf("相手と対局する"));
});
check("続き: 棒銀が成功した画面から、同じ盤で始められる", async ({ context, url }) => {
  const page = await bogin(context, url, { stage: 1 });
  await follow(page);
  await see(page, "成功！");
  await toEnd(page);
  await fits(page);
  await shoot(page, "bogin-won");
  const { practices: [p] } = await saved(page);
  await button(page, "続きを練習する");
  await see(page, "相手の玉を詰ますまで指します");
  await read(page);
  await button(page, "始める");
  await myTurn(page, p.moves.length + 1);
});
check("判定: 棒銀に合格したら、見分け、続きの順にすすめる", async ({ context, url }) => {
  const page = await open(context, url);
  const base = { ...course(PASSED), games: [GAME("a")] }, five = ["safe", "take", "trade", "king", "mate"];
  await seed(page, { ...base, quizzes: QUIZZES(...five) });
  await see(page, "銀で攻め続けるか、攻め方を変えるか。");
  assert.match(await words(page), /次はこれ\s+続けるか変えるかを見分ける/);
  await seed(page, { ...base, quizzes: QUIZZES(...five, "switch"), practices: [WON_RUN(1)] });
  assert.match(await words(page), /次はこれ\s+成功のあと、勝ちきる\s+3段階のうち、今は段階2です。/);
  await button(page, "はじめる");
  await see(page, "見る所だけを言います");
  await seed(page, { ...base, quizzes: [...QUIZZES(...five, "switch"), { ...QUIZZES("save")[0], id: "s", right: 2, misses: [{ saves: false }, { saves: false }] }], practices: [1, 2, 3].map(WON_RUN) });
  assert.match(await words(page), /次はこれ\s+取られそうな駒の助け方を選ぶ\s+これまで1回、5問のうち2問を1回で正解。\s+いちばん多いまちがいは「ねらわれた駒を、助けていなかった」で、2回です。/);
  await shoot(page, "next-save");
  await button(page, "はじめる");
  await see(page, "どう助ける？");
  await seed(page, { ...course({ stage: 2 }), games: [GAME("a")], quizzes: QUIZZES(...five) });
  assert.match(await words(page), /次はこれ\s+棒銀を決める/);
});

// ---- 記録の共有 ----
// 手元で動かす受付。合言葉ごとに別のデータベースにして、同時に走る確認を混ぜない
const desks = new Map();
const desk = (code) => { const d = { down: false, delay: 0, posts: 0 }; desks.set(code, d); return d; };
async function startDesk(port, origin) {
  const { default: worker } = await import("../server/worker.mjs");
  const { fakeEnv } = await import("../tests/d1.mjs");
  const none = fakeEnv({ ORIGIN: origin });
  return http.createServer(async (req, res) => {
    const code = (req.headers.authorization ?? "").replace("Bearer ", ""), d = desks.get(code);
    if (d?.down) return req.socket.destroy();
    const chunks = [];
    for await (const c of req) chunks.push(c);
    if (d) { d.posts++; d.env ??= fakeEnv({ ORIGIN: origin, APP_CODE: code }); }
    const reply = await worker.fetch(new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers, ...(req.method === "POST" && { body: Buffer.concat(chunks) }) }), d?.env ?? none);
    if (d?.delay) await new Promise((r) => setTimeout(r, d.delay));
    res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(Buffer.from(await reply.arrayBuffer()));
  }).listen(port);
}
async function link(page, code) {
  await button(page, "合言葉を入れる");
  await see(page, "今まで使っていた端末から");
  await page.type("input[type=password]", code);
  await button(page, "つなぐ");
  await screen(page, "home");
}
const GAME = (id, day = "01") => ({ id, startedAt: `2026-12-${day}T00:00:00.000Z`, moves: ["7g7f", "3c3d"], assist: false, level: 2, result: "lose", by: "resign",
  evals: [0, 0, 0].map((cp) => ({ score: { cp }, pv: [] })), drops: [] });
const second = async (browser, url) => open(await browser.createBrowserContext(), url);
const home = async (page) => { await button(page, "ホーム"); await screen(page, "home"); };

check("共有: 合言葉を入れると、もう1台に対局、ドリル、段階が届く", async ({ browser, context, url }) => {
  desk("sharecheck0000001");
  const a = await open(context, url);
  await seed(a, { ...course({ stage: 3 }), games: [GAME("1")], drills: [DRILL], lastExport: "2026-01-01" });
  await see(a, "最後の書き出しから7日以上");
  await link(a, "sharecheck0000001");
  await see(a, "全部送りました");
  assert.doesNotMatch(await a.evaluate(() => document.body.innerText), /最後の書き出し/, "催促が残っている");
  const b = await second(browser, url);
  await link(b, "sharecheck0000001");
  await see(b, "今日のドリル（1問）");
  await see(b, "段階3 / 6");
  assert.deepEqual((await saved(b)).games.map((g) => g.id), ["1"]);
  await b.reload(); await ready(b);
  await see(b, "全部送りました");
  assert.deepEqual(b.problems, []);
  await b.browserContext().close();
});
check("共有: 合言葉がなければ通信しない", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [GAME("1")] });
  await see(page, "合言葉を入れると");
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(await page.evaluate(() => performance.getEntriesByType("resource").map((e) => e.name).filter((n) => n.endsWith("/sync"))), []);
});
check("共有: 通信が切れても対局でき、戻ると送られる", async ({ context, url }) => {
  const d = desk("sharecheck0000002");
  const page = await open(context, url);
  await link(page, "sharecheck0000002");
  await see(page, "全部送りました");
  d.down = true;
  await button(page, "レベル2の相手と対局する");
  await play(page, "7g", "7f");
  await see(page, "3手目・あなたの番", 15000);
  await page.evaluate(() => { window.confirm = () => true; });
  await button(page, "投了");
  await button(page, "ホームへ");
  await see(page, "まだ送っていない記録が1件あります");
  d.down = false;
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await see(page, "全部送りました");
});
check("共有: 受け取り中に対局を始めても、記録は途中で変わらない", async ({ browser, context, url }) => {
  const d = desk("sharecheck0000003");
  const a = await open(context, url);
  await seed(a, { games: [GAME("1")] });
  await link(a, "sharecheck0000003");
  await see(a, "全部送りました");
  const b = await second(browser, url);
  d.delay = 1500;
  await link(b, "sharecheck0000003");
  await button(b, "レベル2の相手と対局する");
  await screen(b, "game");
  await new Promise((r) => setTimeout(r, 2500));
  await screen(b, "game");
  assert.deepEqual((await saved(b)).games, []);
  d.delay = 0;
  await home(b);
  await b.waitForFunction(() => JSON.parse(localStorage.getItem("shogi-trainer")).games.length === 1, { timeout: 5000 });
  await button(b, "続きから");
  await screen(b, "game");
  await b.browserContext().close();
});
check("共有: 合言葉がちがえば入れ直せて、記録は残る", async ({ context, url }) => {
  desk("share-check-0000004");
  const page = await open(context, url);
  await seed(page, { games: [GAME("1")] });
  await button(page, "合言葉を入れる");
  for (const bad of ["short", "あいことばあいことばあいことばあい"]) {
    await page.$eval("input[type=password]", (e, v) => { e.value = v; }, bad);
    await button(page, "つなぐ");
    await see(page, "英数字16文字以上");
  }
  await button(page, "やめる");
  await link(page, "wrongcode00000000");
  await see(page, "合言葉がちがいます");
  assert.equal((await saved(page)).games.length, 1);
  await link(page, "share-check-0000004");
  await see(page, "全部送りました");
});
check("共有: 読み込みは足りない件だけを足す", async ({ context, url }) => {
  desk("sharecheck0000005");
  const page = await open(context, url);
  await seed(page, { games: [GAME("1", "02")] });
  await link(page, "sharecheck0000005");
  await see(page, "全部送りました");
  const fs = require("fs"), file = path.join(require("os").tmpdir(), `shogi-check-${process.pid}.json`);
  fs.writeFileSync(file, JSON.stringify({ version: 1, rev: 3, current: null, games: [GAME("0"), { ...GAME("1", "02"), result: "win" }], drills: [], firstUsed: null, lastExport: null }));
  const asked = new Promise((resolve) => page.once("dialog", async (x) => { resolve(x.message()); await x.accept(); }));
  await (await page.$("input[type=file]")).uploadFile(file);
  assert.match(await asked, /足りない分だけを足します/);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("shogi-trainer")).games.length === 2, { timeout: 5000 });
  fs.unlinkSync(file);
  assert.deepEqual((await saved(page)).games.map((g) => [g.id, g.result]), [["0", "lose"], ["1", "lose"]]);
  await see(page, "全部送りました");
});

// ---- 過去の対局 ----
const RUN = { id: "p", startedAt: "2026-12-28T03:00:00.000Z", stage: 3, foe: "solid", retry: false, moves: ["7g7f", "3c3d", "2g2f"], stops: [{ ply: 2, move: "8h3c+" }], result: null };
check("一覧: 対局を選ぶと振り返りが出て、一覧へ戻れる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [{ ...GAME("1", "01"), result: "win" }, { ...BAD_GAME, id: "2", startedAt: "2026-12-02T03:00:00.000Z" }] });
  await button(page, "過去の対局");
  assert.deepEqual(await page.$$eval(".list b", (es) => es.map((e) => e.textContent)), ["12月2日　負け", "12月1日　勝ち　レベル2"]);
  await row(page, "負け");
  await see(page, "この対局で悪かった手です");
  await button(page, "ためしてみる");
  await see(page, "あなたは、8八の角を4四に動かしました。", 10000);
  await button(page, "もどる");
  await button(page, "過去の対局へ");
  await see(page, "12月1日");
  await row(page, "勝ち");
  await see(page, "大きく悪い手はありませんでした");
});
check("一覧: 解析がまだの対局は、解析してから振り返りになり、一覧へ戻れる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [{ ...GAME("1"), drops: null, evals: [] }] });
  await button(page, "過去の対局");
  await row(page, "解析がまだです");
  await button(page, "過去の対局へ", 20000);
  await see(page, "悪かった手");
});
check("一覧: 練習を選ぶと、止められた手が赤で出る", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { practices: [RUN] });
  await button(page, "過去の対局");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/list.png` });
  await row(page, "途中でやめた");
  await fits(page);
  await button(page, "次へ"); await button(page, "次へ");
  await see(page, "この手は止められました");
  assert.deepEqual(await list(page, ".missed"), ["3c"]);
  await fits(page);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/stop.png` });
  await button(page, "次へ");
  await see(page, "指し直して、あなたは");
  await button(page, "一覧へ");
  await screen(page, "history");
});
check("一覧: 11件目は「もっと見る」で出る", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: Array.from({ length: 11 }, (_, i) => GAME(String(i), String(i + 1).padStart(2, "0"))) });
  await button(page, "過去の対局");
  assert.equal(await page.$$eval(".list button", (es) => es.length), 10);
  await button(page, "もっと見る");
  assert.equal(await page.$$eval(".list button", (es) => es.length), 11);
  await see(page, "12月1日");
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /もっと見る/);
  await row(page, "12月1日");
  await button(page, "過去の対局へ");
  assert.equal(await page.$$eval(".list button", (es) => es.length), 11, "戻ると件数が減る");
});
// 1手ごとに詰みを見逃した対局。n は見逃した回数
const MISSES = (id, n) => { const moves = "2h3h 8b7b 3h2h 7b8b".split(" ").slice(0, 2 * n || 1);
  return { ...GAME(id), moves, drops: [], evals: [...moves, ""].map((_, i) => (i % 2 === 0 && i < 2 * n ? { score: { mate: 1, win: true }, pv: [] } : EV)) }; };
const text = (page) => page.evaluate(() => document.body.innerText);
// ---- 今のあなた ----
check("判定: わかった所とまだの所、次にやること、証拠の手が出る", async ({ context, url }) => {
  const page = await open(context, url);
  await see(page, "次はこれ");
  await see(page, "棒銀を決める");
  assert.doesNotMatch(await text(page), /わかった所/); // 記録がなければ、判定は出さない
  await seed(page, { games: Array.from({ length: 5 }, (_, i) => ({ ...WEAK_GAME, id: `w${i}` })) });
  await see(page, "駒をただで取られない");
  await page.$eval("details", (e) => { e.open = true; });
  await see(page, "駒を取られそうな場面が");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/you.png`, fullPage: true });
  await button(page, "どの手？");
  await see(page, "あなたは、1六の歩で、相手の1五の歩を取りました。", 10000);
  await fits(page);
  await button(page, "ホーム");
  await button(page, "直し方を見る");
  await see(page, "指すたびに、これをやる");
  await see(page, "ねらわれている駒に気づいていない");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/how.png`, fullPage: true });
  await button(page, "基礎練習をする");
  await see(page, "取られると損する自分の駒は？");
});
check("判定: 場面が足りなければ問題で確かめ、結果で次が変わる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [WEAK_GAME], quizzes: [{ id: "q", startedAt: "2026-01-01T00:00:00.000Z", topic: "take", count: 5, right: 5 }],
    practices: [0, 1].map((i) => ({ ...RUN, id: `p${i}` })) });
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("shogi-trainer")); s.quizzes = ["safe", "safe"].map((topic, i) => ({ id: `s${i}`, startedAt: "2027-01-01T00:00:00.000Z", topic, count: 5, right: 0 }))
    .concat(["take", "trade"].map((topic) => ({ id: topic, startedAt: "2026-01-01T00:00:00.000Z", topic, count: 5, right: 5 }))); localStorage.setItem("shogi-trainer", JSON.stringify(s)); });
  await page.reload(); await ready(page);
  await see(page, "自分の玉の危険に気づく"); // 「ただで取られない」は2回続けたので、次のもの
  await page.$eval("details", (d) => { d.open = true; }); // 玉の判定がまだ出ていなくても、手順は開ける
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/castle-entry.png`, fullPage: true });
  await button(page, "玉を安全な所へ動かす手順を見る");
  await see(page, "始めの盤です。");
  await button(page, "戻る");
  await button(page, "問題で確かめる");
  await see(page, "自分の玉が動けるマスは？");
  await fits(page);
});
check("成り駒将棋: 取られない成り駒を作ると勝ち。結果が記録に残る。負けたら指し直せる", async ({ context, url }) => {
  const page = await open(context, url);
  await first(page); // 相手は、いつもでたらめ指しの先頭の手になる
  await page.reload();
  await ready(page);
  const shot = async (n) => { await fits(page); if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/nari${n}.png` }); };
  const moves = async (list) => {
    for (const usi of list.split(" ")) {
      await see(page, "取られない成り駒を、先に作る", 15000);
      await page.waitForSelector(".cell:not([disabled])", { timeout: 15000 });
      await playUsi(page, usi);
    }
  };
  await button(page, "成り駒将棋を指す");
  await see(page, "成った駒が、すぐ取られなければ勝ちです。");
  await shot(1);
  await moves("9g9f 8h9g 9g5c+");
  await see(page, "あなたの勝ちです");
  await shot(2);
  await button(page, "おわる");
  await see(page, "1問のうち、1問を1回で正解");
  await button(page, "もう一度");
  await moves("2h7h 4g4f 7g7f 8h3c 3c4b");
  await see(page, "相手の勝ちです", 15000);
  await shot(3);
  await button(page, "前の盤から\n指し直す");
  await see(page, "さっきは9九で成られました。");
  await shot(4);
  assert.deepEqual((await saved(page)).quizzes.map((q) => [q.topic, q.count, q.right, q.misses.map((m) => m.kind)]), [["nari", 1, 1, []], ["nari", 1, 0, ["safe"]]]);
});
check("飛車先を守る: 守らないと8筋を破られる。指し直して守り切ると勝ち。結果が記録に残る", async ({ context, url }) => {
  const page = await open(context, url);
  const shot = async (n) => { await fits(page); if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/file8-${n}.png` }); };
  const moves = async (list) => {
    for (const usi of list.split(" ")) {
      await see(page, "手、8筋を守る");
      await playUsi(page, usi);
    }
  };
  await button(page, "飛車先を守る対局を指す");
  await see(page, "8筋を破りに来ます。");
  await shot(1);
  await moves("1g1f 9g9f 3g3f 4g4f");
  await see(page, "8筋を破られました");
  await shot(2);
  await button(page, "指し直す");
  await see(page, "さっきは、来た歩を取らず、");
  await shot(3);
  await moves("6i7h 8g8f P*8g 9f9e 1f1e 5g5f 4g4f 3g3f");
  await see(page, "8筋を守り切りました。");
  await shot(4);
  await button(page, "おわる");
  await see(page, "1問のうち、0問を1回で正解");
  assert.deepEqual((await saved(page)).quizzes.map((q) => [q.topic, q.count, q.right, q.misses.map((m) => m.kind)]), [["file8", 1, 0, ["broken"]]]);
});
check("判定: 玉が動いていない対局は、40手目の盤を見せる", async ({ context, url }) => {
  const page = await open(context, url);
  const moves = Array.from({ length: 11 }, () => ["2h3h", "8b7b", "3h2h", "7b8b"]).flat();
  await seed(page, { ...course({ stage: 6, day: "2026-01-01", passed: "2026-01-02", checked: true }),
    games: Array.from({ length: 5 }, (_, i) => ({ ...GAME(String(i)), moves, drops: [], evals: Array(45).fill(EV) })),
    practices: [1, 2, 3].map(WON_RUN),
    quizzes: [...QUIZZES("safe", "take", "trade", "king", "mate", "switch", "save", "threat", "reply", "middle", "race", "tsume", "nari", "file8")].map((q) => ({ ...q, level: 3 })) });
  await see(page, "40手より長い対局が5回あり、0回できました。");
  await button(page, "直し方を見る");
  await button(page, "自分の失敗を盤で見る");
  await see(page, "40手目の盤です。");
  assert.deepEqual(await list(page, ".missed"), ["5i"]);
  await fits(page);
  await button(page, "もどる");
  await see(page, "玉を守る前に、戦いを始めている");
  await button(page, "玉を安全な所へ動かす手順を見る");
  await see(page, "始めの盤です。");
  await toEnd(page);
  await see(page, "玉は左へ2マス動き");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/castle.png`, fullPage: true });
  await fits(page);
  await button(page, "自分で動かしてみる");
  await see(page, "7筋の歩を1マス進めてください。");
  await play(page, "2g", "2f");
  await see(page, "動かすのは、7筋の歩です。");
  await button(page, "もう一度");
  await play(page, "2g", "2f");
  await button(page, "もう一度");
  assert.deepEqual(await list(page, ".hit"), ["7f"]);
  await fits(page);
  await shoot(page, "castle-try");
  for (const [i, m] of ["7g7f", "5i6h", "8h7g", "6h7h", "6i6h"].entries()) {
    await see(page, `${i + 1} / 5`);
    await play(page, m.slice(0, 2), m.slice(2));
  }
  await see(page, "できました！");
  await fits(page);
  await shoot(page, "castle-done");
  await button(page, "もどる");
  await see(page, "玉を守る前に、戦いを始めている");
});
check("判定: 対局のあとに、変わったことと次にやることが出る", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [...Array.from({ length: 4 }, (_, i) => MISSES(String(i), 1)), { ...MISSES("last", 1), startedAt: "2026-12-30T00:00:00.000Z" }] });
  await button(page, "過去の対局");
  await page.$eval(".list button", (b) => b.click());
  await see(page, "「相手の詰みを見つける」が、「まだ」に変わりました。");
  await see(page, "次はこれ");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/result.png`, fullPage: true });
});
check("先生: 前とくらべた回数が出る", async ({ context, url }) => {
  const page = await open(context, url);
  const runs = Array.from({ length: 10 }, (_, i) => ({ ...RUN, id: `r${i}`, stops: i < 5 ? RUN.stops : [] }));
  await seed(page, { practices: runs, games: [2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1].map((n, i) => MISSES(String(i), n)) });
  await button(page, "前とくらべる");
  await see(page, "「相手の玉を詰ませる形が見えていない」は、前の10局で12回、最近の10局で5回です。へっています。");
  await see(page, `棒銀の練習で止められた手は、前の5回で${5 * RUN.stops.length}手、最近の5回で0手です。`);
  assert.doesNotMatch(await text(page), /強くなった/);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/compared.png`, fullPage: true });
});
check("先生: くり返す失敗が、何局で出たか分かる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [0, 0, 0, 1, 1, 1].map((n, i) => MISSES(String(i), n)) });
  await button(page, "前とくらべる");
  await see(page, "は、最近の6局のうち3局で出ています。");
});
check("先生: 局数が足りなければ、あと何局かを出す", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [1, 1, 1, 1].map((n, i) => MISSES(String(i), n)) });
  await button(page, "前とくらべる");
  await see(page, "あと2局で、癖を調べられます。");
  assert.doesNotMatch(await text(page), /練習で止められた手/);
});
check("先生: 最近の弱点がなくても、前とくらべられる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0].map((n, i) => MISSES(String(i), n)) });
  await button(page, "前とくらべる");
  await see(page, "前の6局で6回、最近の10局で0回です。へっています。");
  await button(page, "ホームへ");
  await screen(page, "home");
});
check("一覧: 記録がなければボタンを出さない", async ({ context, url }) => {
  const page = await open(context, url);
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /過去の対局/);
});

// ---- iPad ----
const boardWidth = (page) => page.$eval(".board", (e) => e.getBoundingClientRect().width);
for (const [name, width, height, least] of [["縦", 768, 954, 600], ["横", 1024, 698, 430]]) {
  check(`iPad: ${name}向きで盤が大きくなり、はみ出さない`, async ({ context, url }) => {
    const page = await open(context, url);
    await seed(page, course({ stage: 2 }));
    await page.setViewport({ width, height, hasTouch: true });
    const inside = async () => assert.deepEqual(await page.evaluate(() => {
      const { left, right } = document.querySelector("#app").getBoundingClientRect(), root = document.documentElement;
      return [root.scrollWidth <= innerWidth, root.scrollHeight <= innerHeight, Math.abs(left + right - innerWidth) < 2];
    }), [true, true, true], "はみ出すか、中央にない");
    await button(page, "棒銀を練習する");
    await screen(page, "bogin");
    await inside();
    await button(page, "ホーム");
    await button(page, "レベル2の相手と対局する");
    await see(page, "次の目標", 15000);
    await inside();
    assert.ok(await boardWidth(page) >= least, `盤の幅 ${await boardWidth(page)}`);
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/ipad-${width}.png` });
    for (const s of ["7g", "7f"]) await page.touchscreen.tap(...await page.$eval(sq(s), (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }));
    await button(page, "指す");
    await see(page, "3手目・あなたの番", 15000);
    assert.equal(await page.$eval(sq("7f"), (e) => e.textContent), "歩");
  });
}
check("iPhone: 大きさは変わらない", async ({ context, url }) => {
  const page = await startGame(context, url);
  assert.equal(await boardWidth(page), 364);
});

for (const [name, width, height] of [["iPhone SE", 375, 647], ["iPad", 768, 1004]]) {
  check(`ホーム画面: ${name} で、時計の帯の下から始まり、はみ出さない`, async ({ context, url }) => {
    const page = await open(context, url, async (p) => {
      await p.setViewport({ width, height });
      await p.evaluateOnNewDocument(() => { navigator.standalone = true; });
    });
    assert.ok(await page.$eval("h1", (e) => e.getBoundingClientRect().top) >= 28, "ホームが帯にかかる");
    await button(page, "レベル2の相手と対局する");
    await screen(page, "game");
    assert.ok(await page.$eval(".top", (e) => e.getBoundingClientRect().top) >= 28, "盤の画面が帯にかかる");
    assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight), "縦にはみ出す");
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/standalone-${width}.png` });
  });
}

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

(async () => {
  if (process.env.LIST) return console.log(checks.map((c) => c.name).join("\n"));
  let url = process.argv[2], server, records;
  if (!url) {
    const port = await freePort();
    const recordsPort = await freePort();
    records = await startDesk(recordsPort, `http://localhost:${port}`);
    server = spawn(process.execPath, [path.join(__dirname, "serve-noheaders.js"), process.env.ROOT || path.join(__dirname, ".."), String(port)],
      { env: { ...process.env, SYNC_URL: `http://localhost:${recordsPort}/sync` } });
    await new Promise((resolve) => server.stdout.once("data", resolve));
    url = `http://localhost:${port}/`;
  }
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: "new",
    args: process.getuid?.() === 0 ? ["--no-sandbox"] : [] }); // クラウドでは管理者として動き、Chrome の囲いが使えない
  let failed = 0;
  const todo = checks.filter((c) => new RegExp(process.env.ONLY || "").test(c.name) && (records || !c.name.startsWith("共有")));
  if (!records) console.log("「共有」の確認は、本物の記録に触らないように飛ばす");
  // エンジンを使う確認が多いので、同時に走らせるのは3つまで
  // 何十回も開き直す確認は、エンジンの返事を待たせて別の確認を時間切れにするので、最後にまとめる
  const heavy = (c) => /^起動: (初めて開いても|何度更新しても)/.test(c.name);
  for (const list of [todo.filter((c) => !heavy(c)), todo.filter(heavy)]) await Promise.all((records || !list.some(heavy) ? [0, 1, 2] : [0]).map(async () => {
    for (let c; (c = list.shift());) {
      await breathe(url, heavy(c) ? 30000 : 0);
      const context = await browser.createBrowserContext();
      const t = Date.now();
      try {
        await c.run({ browser, context, url });
        for (const p of await context.pages()) {
          assert.deepEqual(p.problems ?? [], []);
          assert.doesNotMatch(await p.evaluate(() => document.body.innerText), /null|undefined|NaN/, "意味のない文字が出ている");
        }
        console.log(`ok   ${c.name} (${Date.now() - t}ms)`);
      } catch (e) {
        failed++;
        console.log(`FAIL ${c.name}\n     ${e.message.split("\n").slice(0, 12).join("\n     ")}`);
      }
      await context.close();
    }
  }));
  await browser.close();
  server?.kill();
  records?.close();
  records?.closeAllConnections();
  console.log(failed ? `${failed}件 失敗` : "全部 OK");
  process.exitCode = failed ? 1 : 0;
})();
