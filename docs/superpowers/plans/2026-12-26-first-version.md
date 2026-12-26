# 将棋トレーナー 最初の版 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 「対局 → 悪手の抜き出し → ドリル」の一周を、iPhone SE の Safari で動くようにする。

**Architecture:** ビルドなしの静的ページ。画面を使わない判定（ルール、相手の手選び、悪手、再出題、データ検査）を小さな ES モジュールに分け、Node でテストする。エンジンは1つの窓口（`Engine`）だけが触り、画面は `app.mjs` がつなぐ。

**Tech Stack:** 素の HTML/CSS/JavaScript（`.mjs`）、tsshogi 2.3.4（MIT、同梱）、やねうら王 wasm（同梱済み）、`node --test`、puppeteer-core（`tools/` のみ）。

**Spec:** `docs/superpowers/specs/2026-12-26-first-version-design.md`

## Global Constraints

- 言葉は `GLOSSARY.md` に従う。画面の文言は日本語。
- 外部サイトから何も読み込まない。全部同じ場所から配信する。`window.coi` の `require-corp` 固定を消さない。
- 幅375px、高さ553pxにスクロールなしで収める。盤は1マス40px。
- 棋譜は USI の指し手の配列（平手の初期局面から）で持つ。ユーザーは先手（black）。
- 仮の値は `js/config.mjs` に集める: 候補手10、相手20万局面、解析1局面1000ms、評価落ち300、頭打ち±2000、詰み3手、駒損3点・5手、正解の差100、咎め3手、1日5問、間隔1/3/7/14日、最大300手、1局から3問、書き出しの催促7日。
- 駒の点数: 歩1、香3、桂4、銀5、金6、角8、飛10。成りは加点しない。
- エンジン設定: `USI_Hash 16`、`Threads 1`、`USI_OwnBook false`、`EnteringKingRule NoEnteringKing`（`bestmove win` を返させない）。
- 保存データや読み込んだファイルの中身は `textContent` で表示し、`innerHTML` に入れない。
- 作業はブランチ `first-version` で行う。main に push すると公開ページが変わるので、push と merge はユーザーの許可を得てから。
- CLAUDE.md と PLAN.md はコミットしない。

## Review Focus

1. 対局や解析の途中で Safari が裏に回り、エンジンが止まる → 起動し直して同じ局面から続く（Task 3）
2. 保存容量が足りない、または保存が拒否される → 画面で知らせ、直前のデータを壊さない（Task 6）
3. 2つのタブで開いて、古いタブが新しい記録を上書きする → 古いタブは保存をやめ、読み直しを促す（Task 6、8）
4. 詰みの評価値 `mate -0` や、`lowerbound` 付きの途中の評価を読み違える → 勝ち負けが逆にならない（Task 3）
5. 悪手が1つもない対局、1手も指さずに投了した対局 → 「悪手はなかった」と出て、解析が止まらない（Task 5、8）

## ファイル構成

| ファイル | 役割 |
|---|---|
| `check.html` | 今の `index.html`（検証ページ）を移したもの |
| `index.html`、`style.css` | アプリの入れ物と見た目 |
| `vendor/tsshogi/` | tsshogi の `dist/esm` の `.mjs` と LICENSE |
| `js/config.mjs` | 上の仮の値 |
| `js/rules.mjs` | 局面、合法手、終局、駒の点数、利き、取られる駒 |
| `js/engine.mjs` | エンジンの起動、探索、落ちたときの復帰、評価の読み取り |
| `js/score.mjs` | 評価の形と、立場の入れ替え |
| `js/opponent.mjs` | 接戦型の手選び |
| `js/blunder.mjs` | 評価落ちと悪手の判定 |
| `js/analyze.mjs` | 終局後の解析（途中から再開できる） |
| `js/drill.mjs` | 出題、正誤、再出題の日付 |
| `js/store.mjs` | 保存、書き出し、読み込みの検査 |
| `js/board.mjs` | 盤と持ち駒の表示、選択 |
| `js/app.mjs` | 画面の切り替えと全体の流れ |
| `tests/*.test.mjs` | `node --test` で全部走る |
| `tools/run-app-check.js` | Chrome での通し確認 |

---

### Task 1: 土台とルール判定

**Files:**
- Create: `vendor/tsshogi/`、`js/config.mjs`、`js/rules.mjs`
- Test: `tests/rules.test.mjs`

**Interfaces:**
- Produces（`rules.mjs`）:
  - `positionFrom(moves: string[]): Position` — 非合法手があれば `Error`
  - `legalMoves(pos: Position): string[]` — USI。成りと不成は別の要素
  - `positionKey(pos): string` — 手数を除いた SFEN
  - `gameEnd(moves): null | {result:"win"|"lose"|"draw", by:"mate"|"repetition"|"maxMoves"}` — 結果はユーザーから見たもの
  - `pieceValue(type: PieceType): number` — 玉は `Infinity`
  - `attackedSquares(pos, by: "black"|"white"): string[]`
  - `threatenedPieces(pos, owner: "black"|"white"): string[]` — 玉を除く
  - `isFreeCapture(pos, usi): boolean`
  - `materialLoss(moves, line: string[], plies: number): number`

- [ ] **Step 1: ブランチを切り、tsshogi を置く**

```bash
git switch -c first-version
```
`npm pack tsshogi@2.3.4` を一時フォルダで展開し、`dist/esm/**/*.mjs` と LICENSE だけを `vendor/tsshogi/` に写す。`js/config.mjs` に Global Constraints の値を名前付きで書く: `CANDIDATES, OPPONENT_NODES, ANALYSIS_MS, DROP_MIN, CP_CAP, MATE_MAX, LOSS_MIN, LOSS_PLIES, OK_GAP, PUNISH_PLIES, DAILY_MAX, INTERVALS=[0,1,3,7,14], MAX_PLIES, DRILLS_PER_GAME, EXPORT_REMIND_DAYS`。

- [ ] **Step 2: 失敗するテストを書く**

```js
const HANG = ["7g7f","3c3d","7i6h","8c8d"];           // 8八の角に味方の利きがない
const shuffle = ["2h3h","8b7b","3h2h","7b8b"];
test("初期局面の合法手は30", () => assert.equal(legalMoves(positionFrom([])).length, 30));
test("非合法手は例外", () => assert.throws(() => positionFrom(["7g7e"])));
test("取られる駒", () => assert.deepEqual(threatenedPieces(positionFrom(HANG), "black"), ["8h"]));
test("守られた同じ点数の駒は取られる駒ではない", () =>
  assert.deepEqual(threatenedPieces(positionFrom(["7g7f","3c3d"]), "black"), []));
test("安い駒に狙われた駒は、守られていても取られる駒", () =>
  assert.ok(threatenedPieces(Position.newBySFEN("4k4/9/9/4p4/4R4/4L4/9/9/4K4 b - 1"), "black").includes("5e")));
test("タダ取り", () => {
  const p = positionFrom(["7g7f","3c3d","8h4d"]);
  assert.equal(isFreeCapture(p, "2b4d"), true);
  assert.equal(isFreeCapture(p, "8c8d"), false);
});
test("千日手は同じ局面の4回目", () => {
  assert.equal(gameEnd([...shuffle, ...shuffle]), null);
  assert.deepEqual(gameEnd([...shuffle, ...shuffle, ...shuffle]), {result:"draw", by:"repetition"});
});
test("詰みの局面に合法手はない", () =>
  assert.equal(legalMoves(Position.newBySFEN("4k4/4G4/4P4/9/9/9/9/9/4K4 w - 1")).length, 0));
test("駒損は取り返しまで数える", () => {
  const m = ["7g7f","3c3d"];
  assert.equal(materialLoss(m, ["8h4d","2b4d","2h8h"], 6), 8);
  assert.equal(materialLoss(m, ["8h2b+","3a2b"], 1), 0);
});
```

- [ ] **Step 3: 失敗を確かめる** — `node --test` → `rules.mjs` が見つからず FAIL

- [ ] **Step 4: `js/rules.mjs` を書く**

  - `threatenedPieces`: 相手の利きがあり、「味方の利きがない」または「自分より点数の低い相手駒が利いている」。利きは `Position.listAttackers` を使う。
  - `isFreeCapture`: 駒を取る手で、「取る先に相手の守りがない」または「取る駒の点数が、取られる駒より低い」。
  - `materialLoss`: 先手の（盤上＋持ち駒の点数）−後手の同じ値、の差を2で割ったものを、`line` を指す前と `plies` 手指したあとで比べ、減った量を返す。最後に数えた手が駒取りなら、同じマスでの取り返しが `line` で続くかぎり先も数える。`line` が短ければある分だけ使う。
  - `gameEnd`: 連続王手の千日手も引き分けにする。`shortcut:` コメントを残す。

- [ ] **Step 5: 通ることを確かめる** — `node --test` → 全部 PASS

- [ ] **Step 6: コミット** — `git add vendor js tests` → 「将棋のルール判定を追加」

### Task 2: 接戦型の手選び

**Files:**
- Create: `js/score.mjs`、`js/opponent.mjs`
- Test: `tests/opponent.test.mjs`

**Interfaces:**
- Consumes: `isFreeCapture`、`config.mjs`
- Produces:
  - `Score = {cp:number} | {mate:number, win:boolean}`（`score.mjs`。`mate` は0以上の手数）
  - `flip(score): Score`、`toCp(score): number`（±`CP_CAP` で頭打ち。詰みは ±`CP_CAP`）
  - `matesWithin(score, n): boolean`（`win` かつ `mate <= n`）
  - `chooseMove(pos, lines: {score:Score, pv:string[]}[]): string` — 評価は手番側から見た値

- [ ] **Step 1: 失敗するテストを書く**

```js
const L = (m, score) => ({pv:[m], score});
const p1 = positionFrom(["7g7f"]), p3 = positionFrom(["7g7f","3c3d","8h4d"]);
test("互角に一番近い手", () => assert.equal(
  chooseMove(p1, [L("3c3d",{cp:40}), L("8c8d",{cp:-5}), L("9c9d",{cp:-300})]), "8c8d"));
test("タダの駒は取る", () => assert.equal(
  chooseMove(p3, [L("2b4d",{cp:2400}), L("8b6b",{cp:0})]), "2b4d"));
test("3手以内の詰みは指す", () => assert.equal(
  chooseMove(p1, [L("8c8d",{cp:0}), L("3c3d",{mate:3,win:true})]), "3c3d"));
test("3手より長い詰みや、詰まされる手は選ばない", () => assert.equal(
  chooseMove(p1, [L("3c3d",{mate:5,win:true}), L("8c8d",{cp:900}), L("9c9d",{mate:2,win:false})]), "8c8d"));
test("詰みの手しかなければ先頭の手", () => assert.equal(
  chooseMove(p1, [L("3c3d",{mate:6,win:false}), L("8c8d",{mate:2,win:false})]), "3c3d"));
test("0手の負けは反転すると勝ち", () => assert.deepEqual(flip({mate:0,win:false}), {mate:0,win:true}));
```

- [ ] **Step 2: 失敗を確かめる** — `node --test tests/opponent.test.mjs` → FAIL
- [ ] **Step 3: `score.mjs` と `opponent.mjs` を書く**。比べるときの `cp` は頭打ちにしない。
- [ ] **Step 4: 通ることを確かめる** — `node --test` → 全部 PASS
- [ ] **Step 5: コミット** — 「接戦型の手選びを追加」

### Task 3: エンジンの窓口

**Files:**
- Create: `js/engine.mjs`
- Test: `tests/engine.test.mjs`

**Interfaces:**
- Consumes: `Score`
- Produces:
  - `parseInfo(line: string): null | {multipv:number, score:Score, pv:string[], bound:boolean}`
  - `class Engine { constructor(factory: () => Promise<Instance>, {graceMs=10000}={}); search(moves, {nodes?, movetime?, multipv=1}): Promise<{best:string, lines:{score,pv}[]}>; dispose() }` — `lines` は良い順。最初の `search` で自動的に起動する
  - `browserFactory(): Promise<Instance>` — `engine/yaneuraou.k-p.js` を script タグで1回だけ読む

- [ ] **Step 1: 失敗するテストを書く**

```js
test("評価の読み取り", () => {
  assert.deepEqual(parseInfo("info depth 3 score mate 1 nodes 259 pv G*5b").score, {mate:1,win:true});
  assert.deepEqual(parseInfo("info depth 1 score mate -0 nodes 0 pv resign").score, {mate:0,win:false});
  assert.deepEqual(parseInfo("info depth 9 score cp -31 multipv 2 pv 3c3d 2g2f"),
    {multipv:2, score:{cp:-31}, pv:["3c3d","2g2f"], bound:false});
  assert.equal(parseInfo("info depth 9 score cp 50 lowerbound pv 3c3d").bound, true);
  assert.equal(parseInfo("info string hello"), null);
});
```
偽の Instance（`postMessage`、`addMessageListener`、`terminate` を持つ物）を使うテストを4つ書く。
  - `"返事がなければ起動し直して同じ局面を探索する"`: 1個目は `go` に答えない。`graceMs:20, movetime:1`。factory が2回呼ばれ、1個目が `terminate` され、2個目の `best` が返る。
  - `"2回続けて返事がなければ例外"`: `search` が reject する。その次の `search` は、答える Instance なら成功する。
  - `"同時に呼んでも1つずつ探索する"`: `search` を2つ同時に呼び、1つ目の `bestmove` の前に2つ目の `go` が送られない。
  - `"bound 付きの行は、確定した行があれば使わない"`。

本物のエンジンを使うテストを1つ書く（`createRequire` で読み、`nodes: 30000`）。

```js
test("本物のエンジンがタダの角を取る手を1番に出す", async () => {
  const r = await engine.search(["7g7f","3c3d","8h4d"], {nodes:30000, multipv:10});
  assert.equal(r.lines[0].pv[0], "2b4d");
  assert.equal(r.lines.length, 10);
});
```

- [ ] **Step 2: 失敗を確かめる** — `node --test tests/engine.test.mjs` → FAIL
- [ ] **Step 3: `js/engine.mjs` を書く**。探索ごとに `setoption name MultiPV` →`position startpos moves …` →`go …` の順に送る。待つ上限は `(movetime ?? 5000) + graceMs`。1回だけ起動し直して再試行する。起動（`usiok`、`readyok`）にも同じ上限をかける。
- [ ] **Step 4: 通ることを確かめる** — `node --test` → 全部 PASS し、プロセスが終わる（テストの最後で `dispose()`）
- [ ] **Step 5: コミット** — 「エンジンの窓口を追加」

### Task 4: 悪手の判定

**Files:**
- Create: `js/blunder.mjs`
- Test: `tests/blunder.test.mjs`

**Interfaces:**
- Consumes: `materialLoss`、`positionFrom`、`positionKey`、`flip`、`toCp`、`matesWithin`
- Produces:
  - `Eval = {score:Score, pv:string[]}` — その局面の手番側から見た評価
  - `judgeMove(moves: string[], ply: number, before: Eval, after: Eval): null | {ply, move, drop:number, kind:"mated"|"missedMate"|"material"|null}` — 評価落ちでなければ `null`。`kind:null` は記録だけの評価落ち
  - `findDrops(moves, evals: Eval[]): Drop[]` — `evals[i]` は i 手指した局面の評価。長さは `moves.length + 1`。先手の手（i が偶数）だけを見る
  - `pickForDrill(drops: Drop[]): Drop[]` — `kind` のあるものから最大3つ

- [ ] **Step 1: 失敗するテストを書く**

```js
const m = ["7g7f","3c3d","8h4d"];
const ok = {score:{cp:30}, pv:["2g2f","8c8d","2f2e"]};
test("角をタダで取られる手は駒損", () => assert.deepEqual(
  judgeMove(m, 2, ok, {score:{cp:1500}, pv:["2b4d","2h8h","3a3b"]}),
  {ply:2, move:"8h4d", drop:1530, kind:"material"}));
test("299点は評価落ちではない", () => assert.equal(
  judgeMove(m, 2, ok, {score:{cp:269}, pv:["2b4d"]}), null));
test("300点は評価落ち", () => assert.equal(
  judgeMove(m, 2, ok, {score:{cp:270}, pv:["2b4d"]}).drop, 300));
test("駒を損しない評価落ちは記録だけ", () => assert.equal(
  judgeMove(["7g7f","3c3d","8h2b+"], 2, ok, {score:{cp:400}, pv:["3a2b"]}).kind, null));
test("最善でも同じだけ損するなら駒損にしない", () => assert.equal(
  judgeMove(m, 2, {score:{cp:0}, pv:["8h4d","2b4d"]}, {score:{cp:500}, pv:["2b4d"]}).kind, null));
test("詰まされる手", () => assert.equal(
  judgeMove(m, 2, ok, {score:{mate:3,win:true}, pv:["2b4d"]}).kind, "mated"));
test("指す前から詰まされていたら数えない", () => assert.equal(
  judgeMove(m, 2, {score:{mate:4,win:false}, pv:[]}, {score:{mate:3,win:true}, pv:[]}), null));
test("大差でも詰みの見逃しは拾う", () => assert.equal(
  judgeMove(m, 2, {score:{mate:3,win:true}, pv:[]}, {score:{cp:-2500}, pv:[]}).kind, "missedMate"));
test("遠回りでも詰みが残れば見逃しではない", () => assert.equal(
  judgeMove(m, 2, {score:{mate:3,win:true}, pv:[]}, {score:{mate:6,win:false}, pv:[]}), null));
test("大差がついたあとの差は数えない", () => assert.equal(
  judgeMove(m, 2, {score:{cp:3500}, pv:[]}, {score:{cp:-2100}, pv:[]}), null));
test("詰みを先に、あとは大きい順に3つ", () => assert.deepEqual(
  pickForDrill([{ply:0,drop:900,kind:"material"},{ply:2,drop:10,kind:"missedMate"},{ply:4,drop:5000,kind:null},
    {ply:6,drop:400,kind:"material"},{ply:8,drop:500,kind:"material"}]).map(d => d.ply), [2,0,8]));
test("0手の対局", () => assert.deepEqual(findDrops([], [ok]), []));
```

- [ ] **Step 2: 失敗を確かめる** — `node --test tests/blunder.test.mjs` → FAIL
- [ ] **Step 3: `js/blunder.mjs` を書く**。駒損は `materialLoss(moves.slice(0,ply), [move, ...after.pv], 1 + LOSS_PLIES) >= LOSS_MIN`、かつ最善の読み筋 `before.pv` で同じ計算をして `LOSS_MIN` 未満。種類は mated → missedMate → material の順に見る。
- [ ] **Step 4: 通ることを確かめる** — `node --test` → 全部 PASS
- [ ] **Step 5: コミット** — 「悪手の判定を追加」

### Task 5: 対局後の解析とドリルの進み方

**Files:**
- Create: `js/analyze.mjs`、`js/drill.mjs`
- Test: `tests/analyze.test.mjs`、`tests/drill.test.mjs`

**Interfaces:**
- Consumes: `Engine.search`、`findDrops`、`pickForDrill`、`gameEnd`
- Produces:
  - `Game = {id:string, startedAt:string, moves:string[], assist:boolean, result:null|"win"|"lose"|"draw", by:string|null, evals:Eval[], drops:Drop[]|null}` — `drops` が `null` なら解析が終わっていない
  - `analyzeGame(game, engine, onStep: (done, total) => void): Promise<void>` — `game.evals.length` の続きから埋め、1局面ごとに `onStep`。終わったら `drops` を入れ、`evals` の `pv` を空にする
  - `Drill = {id, moves:string[], key:string, kind, bestScore:Score, stage:0|1|2|3|4, due:string, graduated:boolean, history:{date:string, correct:boolean}[]}`
  - `makeDrills(game, existing: Drill[], today): Drill[]` — 新しい分だけ返す
  - `todaysDrills(drills, today): Drill[]`
  - `recordAnswer(drill, correct, today): Drill` — 新しい物を返す
  - `isCorrect(drill, after: Eval): boolean`
  - `assistFor(stage): {attacks:boolean, threatened:boolean}`
  - `localDate(d: Date): string`（`YYYY-MM-DD`、現地時刻）、`addDays(date: string, n): string`

- [ ] **Step 1: 失敗するテストを書く**

`analyze.test.mjs`（偽のエンジン）:
  - `"途中から再開する"`: 3手の対局で `evals` が2つある → `search` は残りの2局面だけ呼ばれ、`drops` が配列になる。
  - `"0手の投了でも終わる"`: `moves:[]` → `drops` は `[]`。
  - `"途中で例外が出ても、そこまでの evals は残る"`。
  - `"詰んで終わった局面は探索しない"`: 最後の局面に合法手がなければ `{mate:0,win:false}` を入れる。

`drill.test.mjs`:
```js
const d = (o) => ({id:"a", moves:[], key:"k", kind:"material", bestScore:{cp:0}, stage:0, due:"2026-01-31", graduated:false, history:[], ...o});
test("正解で1,3,7,14日後に進み、最後に卒業", () => {
  let x = d(), days = [];
  for (let i = 0; i < 4; i++) { x = recordAnswer(x, true, x.due); days.push(x.due); }
  assert.deepEqual(days, ["2026-02-01","2026-02-04","2026-02-11","2026-02-25"]);
  assert.equal(recordAnswer(x, true, x.due).graduated, true);
});
test("不正解なら1日後の回に戻る", () => {
  const x = recordAnswer(d({stage:3}), false, "2026-12-31");
  assert.equal(x.stage, 1); assert.equal(x.due, "2027-01-01");
});
test("1日5問、古い順、答えた分を引く", () => {
  const all = [1,2,3,4,5,6,7].map(i => d({id:String(i), due:`2026-01-0${8-i}`}));
  assert.deepEqual(todaysDrills(all, "2026-01-10").map(x => x.id), ["7","6","5","4","3"]);
  const done = d({id:"z", due:"2026-01-11", history:[{date:"2026-01-10", correct:false}]});
  assert.equal(todaysDrills([...all, done], "2026-01-10").length, 4);
});
test("明日の分と卒業した分は出さない", () => assert.equal(
  todaysDrills([d({due:"2026-01-11"}), d({due:"2026-01-01", graduated:true})], "2026-01-10").length, 0));
test("差100点までは正解", () => {
  assert.equal(isCorrect(d(), {score:{cp:100}, pv:[]}), true);
  assert.equal(isCorrect(d(), {score:{cp:101}, pv:[]}), false);
});
test("差が小さくても、3手以内に詰まされる手は不正解", () => assert.equal(
  isCorrect(d({kind:"mated", bestScore:{cp:-1950}}), {score:{mate:3,win:true}, pv:[]}), false));
test("詰みの見逃しは、詰ませる手だけ正解", () => {
  const x = d({kind:"missedMate", bestScore:{mate:3,win:true}});
  assert.equal(isCorrect(x, {score:{mate:2,win:false}, pv:[]}), true);
  assert.equal(isCorrect(x, {score:{mate:4,win:false}, pv:[]}), false);
  assert.equal(isCorrect(x, {score:{cp:-3000}, pv:[]}), false);
});
test("補助表示の段階", () => assert.deepEqual([0,1,2,3,4].map(assistFor), [
  {attacks:true,threatened:true},{attacks:true,threatened:true},{attacks:false,threatened:true},
  {attacks:false,threatened:false},{attacks:false,threatened:false}]));
test("深夜0時すぎは新しい日", () => assert.equal(localDate(new Date(2026,0,2,0,5)), "2026-01-02"));
```
  - `"同じ局面のドリルは増やさない"`: 同じ `key` が `existing` にある（卒業済みも含む）、または1局の中で重なる → 1つだけ。

- [ ] **Step 2: 失敗を確かめる** — `node --test` → 新しい2ファイルが FAIL
- [ ] **Step 3: 2つのモジュールを書く**。`after` は相手の手番の評価なので `flip` してから比べる。`addDays` は `Date.UTC` で計算し、夏時間の影響を受けないようにする。
- [ ] **Step 4: 通ることを確かめる** — `node --test` → 全部 PASS
- [ ] **Step 5: コミット** — 「対局の解析とドリルの進み方を追加」

### Task 6: 保存、書き出し、読み込み

**Files:**
- Create: `js/store.mjs`
- Test: `tests/store.test.mjs`

**Interfaces:**
- Consumes: `Game`、`Drill`、`positionFrom`
- Produces:
  - `State = {version:1, rev:number, current:Game|null, games:Game[], drills:Drill[], firstUsed:string|null, lastExport:string|null}`
  - `class Store { constructor(storage: Storage); state: State; save(): void; exportText(today): string; replaceWith(state): void }` — 保存先のキーは `shogi-trainer`。`save` の失敗は `SaveError`（`code: "full"|"stale"`）
  - `parseImport(text: string): State` — 不正なら `Error`（日本語の文）
  - `needsExport(state, today): boolean`

- [ ] **Step 1: 失敗するテストを書く**（`getItem`/`setItem` だけの偽の Storage を使う）
  - `"保存して読み直すと同じ"`
  - `"容量不足は SaveError full"`: `setItem` が例外 → `code === "full"`、保存済みの文字列は変わらない。
  - `"別のタブが先に保存していたら SaveError stale"`: 2つの `Store` を作り、片方が `save` したあと、もう片方の `save` が `stale` になり、保存済みの内容は変わらない。
  - `"壊れた保存データを黙って消さない"`: 保存済みの文字列が JSON でない → 元の文字列を `shogi-trainer-broken` に写し、空の状態で始まり、`store.recovered === true`。
  - `"書き出して読み込むと同じ"`: `parseImport(exportText(today))` の games と drills が一致し、`lastExport` が今日になる。
  - `"おかしなファイルを断る"`: 次の5つがそれぞれ例外になる: JSON でない、`version:2`、`games` が配列でない、非合法手を含む対局、`due` が日付でないドリル。
  - `"書き出しの催促"`: `lastExport` が7日前なら `true`、6日前なら `false`。一度も書き出していなければ `firstUsed` から数える。両方 `null` なら `false`。

- [ ] **Step 2: 失敗を確かめる** — `node --test tests/store.test.mjs` → FAIL
- [ ] **Step 3: `js/store.mjs` を書く**。`rev` は保存ごとに1増やし、保存の直前に保存済みの `rev` と比べる。容量の上限（約5MB）は `shortcut:` コメントに残す。
- [ ] **Step 4: 通ることを確かめる** — `node --test` → 全部 PASS
- [ ] **Step 5: コミット** — 「保存と書き出しを追加」

### Task 7: 盤の表示と操作

**Files:**
- Create: `js/board.mjs`、`style.css`、`check.html`（今の `index.html` を `git mv`）
- Create: `index.html`（`window.coi` の設定、`coi-serviceworker.js`、`style.css`、`js/app.mjs`、`<main id="app">`）、`js/app.mjs`（この時点では初期局面の盤を出すだけ）
- Modify: `tools/serve-noheaders.js`（`.mjs` と `.css` の種類を足す）、`tools/run-headless-check.js`（Chrome の場所を環境変数 `CHROME` で受け取る。既定は `C:/Program Files/Google/Chrome/Application/chrome.exe`）
- Create: `tools/run-app-check.js`

**Interfaces:**
- Consumes: `legalMoves`、`attackedSquares`、`threatenedPieces`
- Produces: `createBoard(root: HTMLElement, onPick: (usi: string|null) => void): { show({pos, canMove:boolean, assist:{attacks,threatened}, lastMove?:string}): void; clear(): void }` — `root` の中に、相手の持ち駒、盤、自分の持ち駒の順に描く。手が決まると `onPick(usi)`、選び直しで `onPick(null)`

- [ ] **Step 1: 通し確認の失敗する部分を書く** — `tools/run-app-check.js` は、`tools/serve-noheaders.js` を空いているポートで起動し、375×553 の画面で `/` を開く。マスは `data-sq="7g"`、持ち駒は `data-hand="black-pawn"` で探す。確かめること:
  - 7七の歩を押すと `.dest` は `7f` の1つだけ。`7f` を押すと `.to` が付く。
  - 相手の駒を押しても何も選ばれない。
  - マスの幅と高さが40px。
- [ ] **Step 2: 失敗を確かめる** — `cd tools && npm install && node run-app-check.js` → マスが見つからず FAIL
- [ ] **Step 3: 盤を書く**
  - マスと持ち駒は `<button>`。`aria-label` は「7七 自分の歩」の形。空のマスは「7六」。
  - 成りと不成の両方が合法なら、盤の上に「成る」「成らない」の2つのボタンを出す。片方だけ合法なら聞かない。
  - 色: 選んだ駒 `#ffe95e`、行き先 `#9fd6ff`、相手の利き `#f0a48a`、取られる駒 `#e04a3a` に白字と太い内枠。後手の駒は180度回す。成駒は「と、杏、圭、全、馬、龍」で赤字。
  - 持ち駒は種類ごとに1つのボタンと枚数。7種類が幅375pxに収まる。
- [ ] **Step 4: 通ることを確かめる** — `node run-app-check.js` → PASS。`node serve-noheaders.js .. 8081` を動かし、`node run-headless-check.js "http://localhost:8081/check.html?auto=1"` → 「完了。エンジンは動いた。」
- [ ] **Step 5: コミット** — 「盤の表示と操作を追加し、検証ページを check.html に移動」

### Task 8: 画面をつないで一周させる

**Files:**
- Modify: `js/app.mjs`、`style.css`、`tools/run-app-check.js`、`README.md`

**Interfaces:**
- Consumes: これまでの全部
- Produces: 画面4つ。`<main id="app" data-screen="home|game|result|drill">`

- [ ] **Step 1: 通し確認を書き足す**（各項目は新しい保存領域から始める）
  1. ホーム →「対局する」→ ▲7六歩を「指す」→ 相手が指して、手番が戻る。
  2. ページを読み直す →「続きから」→ 同じ局面が出る。
  3. 「投了」→ 確認 → 解析が進む → 結果が出る。途中で読み直しても解析が続きから終わる。
  4. 1手も指さずに投了 →「悪手はなかった」が出る。
  5. 保存領域に、▲7六歩△3四歩のあとで `kind:"material"`、`bestScore:{cp:30}`、`stage:0` のドリルを入れる。4四角と指す → 不正解。咎め方が1手ずつ出て、元の局面に戻り、「答えを見る」が出る。保存されたドリルは `stage:1`、期日は明日。続けて2六歩 → 正解と出るが、`stage` は1のまま。
  6. 書き出したファイルを読み込む → 確認のあと同じ内容になる。壊れたファイル → エラーが出て、内容は変わらない。
  7. 同じ保存領域を2つのタブで開き、片方で指す → もう片方で操作すると「別のタブで更新された」と「読み直す」が出る。
  8. ホーム、対局、ドリルの各画面で `document.documentElement.scrollHeight <= 553`。相手と自分の持ち駒が7種類ずつある局面でも収まる。

- [ ] **Step 2: 失敗を確かめる** — `node run-app-check.js` → 1 で FAIL

- [ ] **Step 3: `app.mjs` を書く**
  - ホーム: 「対局する」または「続きから」、「今日のドリル（n問）」、解析が残っていれば「解析の続き」、「書き出し」「読み込み」。`needsExport` なら「最後の書き出しから7日以上たっています」。
  - 対局: 1手ごとに `store.save()`。補助表示を一度でもオンにしたら `assist: true`。投了は確認を挟む。相手の手は `engine.search(moves, {nodes: OPPONENT_NODES, multipv: CANDIDATES})` → `chooseMove`。続きから開いて相手の番なら、相手の手から始める。
  - 終局後: `games` に移して `current` を空にしてから解析する。1局面ごとに保存し「解析中 12 / 101」と出す。終わったら、種類別の数（詰まされる手、詰みの見逃し、駒損、その他）と、悪手の一覧（手数と指した手）を出し、`makeDrills` の結果を足す。
  - ドリル: `engine.search([...moves, usi], {movetime: ANALYSIS_MS})` → `isCorrect`。合法手がなくなる手（詰み）は探索せず正解。最初の答えだけ `recordAnswer` で保存する。不正解なら `pv` の先頭 `PUNISH_PLIES` 手を「次へ」で見せる。「答えを見る」は元の局面を探索した最善手を盤に出す。
  - `crossOriginIsolated` でないときは「準備中」を出し、5秒たっても変わらなければ「この端末では動かせません」と `check.html` へのリンクを出す。
  - `SaveError` の `full` は「保存できませんでした。書き出してください」、`stale` は「別のタブで更新されました」と「読み直す」。`Engine` の例外は「エンジンが止まりました」と「もう一度」。
  - 中断のために、対局とドリルに「ホームへ」を置く。

- [ ] **Step 4: 通ることを確かめる** — `node --test` と `node run-app-check.js` → 全部 PASS。375×553 の画面写真を4枚撮り、文字の重なりや切れがないか目で見る。
- [ ] **Step 5: README を直す** — 使い方、tsshogi（MIT）、検証ページの場所を足す。
- [ ] **Step 6: コミット** — 「対局からドリルまでの一周をつなぐ」

### Task 9: 公開と実機確認

- [ ] **Step 1:** ユーザーに、main への merge と push（公開ページがアプリに変わる）の許可を取る。
- [ ] **Step 2:** 公開後、`curl -sI https://mtomo39.github.io/shogi-trainer/js/app.mjs` の `content-type` が JavaScript であることを確かめる。`run-app-check.js` に URL を渡し、公開ページでも通す。
- [ ] **Step 3:** ユーザーに iPhone SE で1局指してもらい、次を聞く: 画面が収まるか、解析が2分以内に落ちずに終わるか、相手の強さはどうか、ドリルの理由に納得できるか。
- [ ] **Step 4:** 結果を CLAUDE.md（非公開）に書き、仮の値を直す。
