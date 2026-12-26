// アプリを Chrome で通しで確かめる。
//   node run-app-check.js            手元のファイルを確かめる
//   node run-app-check.js <URL>      公開ページを確かめる
//   ONLY=文字 node run-app-check.js  名前にその文字を含む確認だけ
const { spawn } = require("child_process");
const net = require("net");
const path = require("path");
const assert = require("assert/strict");
const puppeteer = require("puppeteer-core");

const checks = [];
const check = (name, run) => checks.push({ name, run });

async function open(context, url) {
  const page = await context.newPage();
  page.problems = [];
  page.on("pageerror", (e) => page.problems.push(e.message));
  await page.setViewport({ width: 375, height: 553 });
  await page.goto(url);
  await ready(page);
  return page;
}
// 初回は Service Worker のために自動で読み直される
async function ready(page) {
  const end = Date.now() + 8000;
  while (Date.now() < end) {
    if (await page.evaluate(() => crossOriginIsolated && !!document.querySelector("#app")?.dataset.screen).catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  const state = await page.evaluate(() => ({ isolated: crossOriginIsolated, controlled: !!navigator.serviceWorker.controller,
    retry: sessionStorage.getItem("coi-retry"), screen: document.querySelector("#app")?.dataset.screen, load: document.readyState })).catch((e) => e.message);
  throw new Error(`アプリが始まらない ${JSON.stringify(state)} ${page.problems}`);
}
const tap = async (page, selector) => { await page.waitForSelector(selector, { timeout: 5000 }); await page.$eval(selector, (e) => e.click()); };
const sq = (s) => `[data-sq="${s}"]`;
const list = (page, selector) => page.$$eval(selector, (es) => es.map((e) => e.dataset.sq));

const button = async (page, text, timeout = 5000) => {
  const handle = await page.waitForFunction((t) => [...document.querySelectorAll("button")].find((b) => !b.disabled && b.textContent.trim() === t), { timeout }, text)
    .catch(() => { throw new Error(`ボタンがない: ${text}`); });
  await handle.evaluate((b) => b.click());
};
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

check("盤: 駒を選ぶと行き先が出る", async ({ context, url }) => {
  const page = await startGame(context, url);
  await tap(page, sq("7g"));
  assert.deepEqual(await list(page, ".dest"), ["7f"]);
  await tap(page, sq("7f"));
  assert.deepEqual(await list(page, ".to"), ["7f"]);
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
check("振り返り: 前の版の対局でも、盤で1手ずつ説明する", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [BAD_GAME] });
  await button(page, "前の対局で悪かった手を見る");
  await button(page, "説明を見る");
  await see(page, "これが、3手目の、あなたの手です。", 10000);
  await fits(page);
  await button(page, "次へ");
  await see(page, "角は、ななめに、何マスでも進めます。");
  assert.deepEqual([await list(page, ".missed"), await list(page, ".pick")], [["2b"], ["4d"]]);
  await fits(page);
  await button(page, "次へ");
  await see(page, "相手は、2二の角で、あなたの4四の角を取りました。");
  assert.equal(await page.$$eval(".arrow line", (e) => e.length), 1);
  await fits(page);
  await button(page, "次へ");
  await see(page, "4四に行けるあなたの駒は、ひとつもありません");
  await button(page, "次へ");
  await see(page, "8点の損です");
  await fits(page);
  await button(page, "次へ");
  await see(page, "相手の2二の角が来られるマスでした");
  await button(page, "次へ");
  await see(page, "かわりに、こう指せました");
  await button(page, "次へ");
  await see(page, "次からの合言葉です");
  await button(page, "もどる");
  await screen(page, "result");
  assert.ok((await saved(page)).games[0].drops[0].line.length > 0);
});
const PLAYING = { id: "c", startedAt: "", moves: ["7g7f", "3c3d"], assist: false, level: 1, result: null, by: null, evals: [], drops: null };
check("途中の説明: 訊かれて、説明を見て、続きを指せる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { current: PLAYING });
  await button(page, "続きから");
  await play(page, "8h", "4d");
  await see(page, "説明を見ますか？", 15000);
  await fits(page);
  assert.equal((await saved(page)).current.moves.length, 3); // 相手はまだ指していない
  await button(page, "説明を見る");
  await see(page, "これが、3手目の、あなたの手です。");
  await toEnd(page);
  await see(page, "次からの合言葉です");
  await fits(page);
  await button(page, "続きを指す");
  await see(page, "5手目・あなたの番", 15000); // 同じ手では二度訊かない
  await fits(page);
});
check("途中の説明: 見ないで続けることも、説明のあと終わることもできる", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { current: PLAYING });
  await button(page, "続きから");
  await play(page, "8h", "4d");
  await see(page, "説明を見ますか？", 15000);
  await button(page, "このまま続ける");
  await see(page, "5手目・あなたの番", 15000);
  await seed(page, { current: PLAYING });
  await button(page, "続きから");
  await play(page, "8h", "4d");
  await button(page, "説明を見る", 15000);
  await toEnd(page);
  await button(page, "終わる（負け）");
  await screen(page, "result");
  await see(page, "角をただで取られた", 15000);
  const s = await saved(page);
  assert.deepEqual([s.current, s.games[0].result, s.games[0].by], [null, "lose", "resign"]);
});
check("途中の説明: レベル4からは対局中に訊かない", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { current: { ...PLAYING, level: 5 } });
  await button(page, "続きから");
  await play(page, "8h", "4d");
  await see(page, "5手目・あなたの番", 15000);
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
const WEAK_GAME = { ...BAD_GAME, moves: WEAK_MOVES, evals: WEAK_MOVES.concat("").map((_, i) => (i === 11 ? { score: { cp: 900 }, pv: [] } : EV)),
  drops: [{ ply: 10, move: "1f1e", drop: 900, kind: "material" }] };
check("弱点: 診断、直し方、基礎練習、自分の失敗", async ({ context, url }) => {
  const page = await open(context, url);
  await seed(page, { games: [WEAK_GAME] });
  await see(page, "ねらわれている駒に気づいていない");
  await button(page, "どう直すか教わる");
  await see(page, "そのうち1回で失敗しています");
  await see(page, "まだ1回だけ");
  await button(page, "基礎練習をする");
  await see(page, "取られると損する自分の駒は？");
  await fits(page);
  await tap(page, sq("9e"));
  await tap(page, sq("9e")); // さわり直すと消える
  assert.deepEqual(await list(page, ".pick"), []);
  // 角のききを見落とす人として答える
  const slip = async () => {
    await button(page, "答え合わせ");
    await see(page, "青いマスに来られる、相手の駒は？");
    assert.deepEqual(await list(page, ".asked"), ["4d"]);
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
  await page.reload();
  await button(page, "どう直すか教わる");
  await see(page, "「角が、遠くまで届くこと」が、まだわかっていません");
  await button(page, "自分の失敗を盤で見る（1回）");
  await see(page, "これが、11手目の、あなたの手です。", 10000);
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
  await see(page, "駒を損しない手をさがしてください");
  await fits(page);
  await button(page, "指してみる");
  await see(page, "ここで指す手は？");
  await fits(page);
  await play(page, "8h", "4d");
  await see(page, "不正解", 10000);
  await see(page, "あなたは、8八の角を4四に動かしました");
  await fits(page);
  let [d] = (await saved(page)).drills;
  assert.deepEqual([d.stage, d.due], [1, localDate(1)]);
  await toEnd(page);
  await button(page, "もう一度指す");
  await see(page, "ここで指す手は？");
  assert.equal(await page.$eval(sq("8h"), (e) => e.textContent), "角");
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
  await button(page, "指してみる");
  await play(page, "2g", "2f");
  await see(page, "正解", 10000);
  assert.deepEqual((await saved(page)).drills.map((d) => d.stage), [1, 0]);
  await button(page, "次の問題");
  await button(page, "指してみる");
  await play(page, "8h", "4d");
  await see(page, "不正解", 10000);
  await toEnd(page);
  await button(page, "もう一度指す");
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
check("起動: 初めて開いても必ず始まる", async ({ browser, url }) => {
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let i = 0; i < 6; i++) {
      const context = await browser.createBrowserContext();
      await open(context, url);
      await context.close();
    }
  }));
});

// 設定が付く前の古いページをブラウザが控えから復元し、更新を重ねると止まることがあった
check("起動: 何度更新しても始まる", async ({ browser, url }) => {
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let i = 0; i < 4; i++) {
      const context = await browser.createBrowserContext();
      const page = await open(context, url);
      for (let k = 0; k < 5; k++) { await page.reload(); await ready(page); }
      await context.close();
    }
  }));
});

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

(async () => {
  let url = process.argv[2], server;
  if (!url) {
    const port = await freePort();
    server = spawn(process.execPath, [path.join(__dirname, "serve-noheaders.js"), path.join(__dirname, ".."), String(port)]);
    await new Promise((resolve) => server.stdout.once("data", resolve));
    url = `http://localhost:${port}/`;
  }
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: "new" });
  let failed = 0;
  const todo = checks.filter((c) => c.name.includes(process.env.ONLY || ""));
  // エンジンを使う確認が多いので、同時に走らせるのは3つまで
  await Promise.all([0, 1, 2].map(async () => {
    for (let c; (c = todo.shift());) {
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
  console.log(failed ? `${failed}件 失敗` : "全部 OK");
  process.exitCode = failed ? 1 : 0;
})();
