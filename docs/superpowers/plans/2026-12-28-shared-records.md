# 記録の共有と見返し Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 対局と練習の記録を Cloudflare D1 に置き、iPhone と iPad で共有し、利用者、アプリの先生、Claude が見返せるようにする。

**Architecture:** 画面は今までどおり端末の中の記録（`Store`）で動く。`js/sync.mjs` が、件ごとの指紋を前回とくらべて変わった件を見つけ、Worker（`server/worker.mjs`）と送受信して合わせる。記録を書きかえる今のコードには、送信の処理を足さない。一覧と「前とくらべて」は、端末の中の記録だけから作る。

**Tech Stack:** 素の HTML/CSS/JavaScript（`.mjs`）、Cloudflare Workers + D1、`node --test`、`node:sqlite`（テストで D1 のかわりに使う）、puppeteer-core（`tools/` のみ）。新しく入れるものはない。公開には `C:/work/ruri-koharu-health/node_modules/.bin/wrangler`（4.151.1、ログイン済み）を使う。

**Spec:** `docs/superpowers/specs/2026-12-28-shared-records-design.md`

## Global Constraints

- 言葉は `GLOSSARY.md` に従う。画面の文は日本語。盤のある画面の文は4行以内（1行25字で数える）。
- 幅375px、高さ553pxの盤のある画面は、スクロールなしで収める。
- 仮の値は `js/config.mjs` に足す: `SYNC_ITEMS = 50`、`LIST_MAX = 10`、`HABIT_GAMES = 10`、`HABIT_MIN = 6`、`HABIT_BEFORE_MIN = 5`、`HABIT_COUNT_MIN = 3`、`HABIT_RUNS = 5`。
- 合言葉は英数字16文字以上。Claude は受け取らず、読まず、画面にも出さない。リポジトリ、書き出したファイル、ログに入れない。
- 合言葉を入れていない端末は通信せず、今までと同じ動きをする。
- 途中の対局（`state.current`）は送らない。Worker に消す窓口を作らない。
- `window.coi`、`js/isolate.mjs` の読み直し、`engine/` のライセンスファイルに触らない。
- 今のブランチ（main）にコミットする。push、D1 の作成、Worker の公開は、そのつど利用者の許可を得てから行う。CLAUDE.md、PLAN.md、NOTES.md、AGENTS.md はコミットしない。
- main には、まだ公開していない棒銀の説明の変更（`2f2810b`）が入っている。最初の公開で一緒に出るので、許可を求めるときに伝える。

## Review Focus

1. 受け取っている間に対局や練習を始める → 途中で中身を変えず、次にホームへ戻ったときに合わせる（Task 5）
2. 端末の記録が壊れて新しく始まったが、送受信の控えは残っている → 全部受け取り直す。空の記録で上書きしない（Task 3）
3. 受け取った記録で端末の容量がいっぱいになる → 受け取り済みにせず、保存できないことを知らせる（Task 3、5）
4. 合言葉が間違っている、または途中で変えられた → 端末の記録はそのままで、入れ直す画面へ行ける（Task 5）
5. 端末の時計が進んでいる → その端末の古い変更が、ほかの端末の新しい変更に勝ち続けない（Task 1、3）

## File Structure

| ファイル | 役目 |
|---|---|
| `server/worker.mjs`、`server/schema.sql`、`server/wrangler.toml`（新） | 送受信の窓口、表、設定 |
| `js/sync.mjs`（新） | 変わった件を見つける、合わせる、送受信する |
| `js/history.mjs`、`js/history-view.mjs`（新） | 過去の対局と棒銀練習の一覧、練習の見返し |
| `js/habits.mjs`（新） | 癖と良くなった所 |
| `js/store.mjs` | 棒銀練習の回を記録に加える、1件ごとの検査 |
| `js/bogin-view.mjs` | 練習の回と止められた手を残す |
| `js/app.mjs`、`js/config.mjs`、`style.css` | ホームの入口、送受信のきっかけ、iPad の大きさ |
| `tests/d1.mjs`（新） | `node:sqlite` で D1 のまねをする部品 |
| `tests/server.test.mjs`、`sync.test.mjs`、`history.test.mjs`、`habits.test.mjs`（新） | テスト |
| `tools/run-app-check.js`、`tools/serve-noheaders.js` | 2台の画面確認。手元の Worker につなぐ |

---

### Task 1: Worker

**Files:** Create `server/worker.mjs`、`server/schema.sql`、`server/wrangler.toml`、`tests/d1.mjs`、`tests/server.test.mjs`。Modify `.gitignore`（`.dev.vars`、`.wrangler/` を足す）

**Interfaces — Produces:**
- `export default { fetch(request, env) }`。env は `DB`（D1）、`LIMIT`（回数の制限）、`APP_CODE`（合言葉）、`ORIGIN`（許すアドレス）
- `POST /sync`、ヘッダー `authorization: Bearer <合言葉>`、本文 `{ since: number, items: Item[] }`
- 答え `{ items: Item[], cursor: number, more: boolean, now: number, rejected: string[] }`。`rejected` は `kind/id`
- `Item = { kind: "game"|"drill"|"bogin"|"practice"|"cause", id: string, at: number, body: object }`
- `tests/d1.mjs`: `fakeD1() → { prepare(sql).bind(...).all(), batch(list) }`（`schema.sql` を読みこむ）と `fakeEnv(over) → env`

表と、入れる文:

```sql
CREATE TABLE records (seq INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, id TEXT NOT NULL,
  at INTEGER NOT NULL, body TEXT NOT NULL, UNIQUE (kind, id));
-- 同じ時刻なら先に入ったほうを残す。入れ替えると seq が新しくなり、ほかの端末に届く
INSERT OR REPLACE INTO records (kind, id, at, body) SELECT ?1, ?2, ?3, ?4
  WHERE NOT EXISTS (SELECT 1 FROM records WHERE kind = ?1 AND id = ?2 AND at >= ?3);
```

- [ ] **Step 1: 落ちるテストを書く**（`tests/server.test.mjs`）
  - `送った件を、別の端末が受け取れる`: A が game を送る。`since: 0` の B の答えに、同じ `kind, id, at, body` が1件入る
  - `自分が今送った件は、答えに入らない`: `items` は空、`cursor` は1
  - `古い変更は断り、同じ時刻なら先のものを残す`: at 5、4、5、6 の順に送ると、残る body は1つ目から4つ目へだけ変わる
  - `50件ずつ返す`: 120件あるとき、50、50、20件で、`more` は true、true、false。続けると全部そろい、重ならない
  - `先の時刻は今の時刻に直す`: `at = Date.now() + 1日` で送ると、残る `at` は答えの `now` 以下
  - `おかしな件だけ断る`: 知らない kind、空の id、文字列の body、20万字をこえる body は `rejected` に入り、同じ回の正しい件は残る
  - `合言葉が違えば401、別のアドレスからは403、回数をこえたら429、51件以上は400、本文が JSON でなければ400`
  - `OPTIONS には、許すアドレスだけに答える`
  - `APP_CODE が16文字より短ければ500`（設定のし忘れで誰でも入れる形にしない）
- [ ] **Step 2:** `node --test tests/server.test.mjs` → 全部 FAIL（ファイルがない）
- [ ] **Step 3: `worker.mjs` を書く**。順番は、アドレス → OPTIONS → 回数（`env.LIMIT.limit({ key: 相手のIP })`）→ 合言葉（両方を SHA-256 にしてくらべる）→ 中身。書き込みは `DB.batch` で1回にまとめる。例外は中身を出さずに500
- [ ] **Step 4:** 同じ命令 → 全部 PASS
- [ ] **Step 5: `wrangler.toml`**: `name = "shogi-records"`、`main = "worker.mjs"`、`workers_dev = true`、`ORIGIN = "https://mtomo39.github.io"`、D1 の `DB`、`LIMIT` は60秒に30回。`database_id` は Task 7 で入れる
- [ ] **Step 6:** Commit「記録を送受信する Worker を足す」

### Task 2: 記録の形

**Files:** Modify `js/store.mjs`、`js/app.mjs`（`startGame` の id、`causes`）、`js/bogin-view.mjs`、`tests/store.test.mjs`

**Interfaces — Produces:**
- `state.practices: Practice[]`。`Practice = { id, startedAt, stage, foe, retry: boolean, moves: string[], stops: { ply, move, cause?: { id, type? } }[], result: null | "dragon"|"gain"|"file3"|"mate"|"limit"|"lose"|"draw" }`。`stops[].ply` は、止められた手の前までの手数。`result: null` は途中でやめた回
- `newId() → string`（`時刻-4文字`。対局、練習、つまずきに使う）
- `checkItem(kind, body) → void`（おかしければ投げる）。`parseImport` も同じ検査を使う
- つまずきに `id` を付ける。前の版にはなくてよい

- [ ] **Step 1: 落ちるテストを書く**
  - `前の版のデータは practices が空で始まる`（保存データと読み込みの両方）
  - `練習の回を書き出して読み込むと同じ`、`指せない手、手数より大きい ply、知らない結果や段階は断る`
  - `checkItem は、正しい対局、ドリル、段階、練習、つまずきを通し、知らない種類を断る`
  - `newId は、同じ時刻でも重ならない`
- [ ] **Step 2:** `node --test tests/store.test.mjs` → 新しいものが FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 練習を残す**（`bogin-view.mjs`）: 自分の1手目で `practices` に足し、手が進むたび、止めるたび、終わったときに保存する。止められた手は `moves` に残さない。聞き返しでつまずきを判断したら、その `stops` に `cause` を付ける
- [ ] **Step 5:** `run-app-check.js` に足す: `棒銀: 止められた手と、途中でやめた回が残る`（`blunder` のあとホームへ戻る → `practices[0]` の `stops[0].move` が `8h3c+`、`moves` にその手がなく、`result` が null）、`段階1を終えると result が dragon`
- [ ] **Step 6:** `node --test` と `ONLY=棒銀 node run-app-check.js` → 全部 PASS。Commit「棒銀練習で指した手と止められた手を残す」

### Task 3: 合わせ方

**Files:** Create `js/sync.mjs`、`tests/sync.test.mjs`。Modify `js/config.mjs`

**Interfaces:**
- Consumes: Task 1 の `POST /sync`、`checkItem`、`newId`
- Produces:
  - `newLink(code) → Link`。`Link = { code, cursor: 0, first: true, known: { "kind/id": [at, 指紋, 送ったか] } }`。`localStorage` の `shogi-trainer-sync` に置き、書き出しに入れない
  - `stamp(state, link, now)`: 今の件の指紋をとり、変わった件の `at` を `now`、未送信にする。`link.first` の間は `at` を1にする。まっさらな段階（段階1、成功なし、合格なし）は件に数えない
  - `unsent(state, link) → Item[]`
  - `receive(state, link, items) → { changed: boolean, skipped: number }`
  - `exchange(store, link, { post, now, canMerge, persist }) → "done" | "later" | "code" | "full"`。`post(body)` は fetch の部分。`canMerge()` が false なら受け取った件を合わせず、`cursor` も進めない

決めておくこと:
- 受け取った件は、手元の `at` より新しいときだけ入れる。答えの `now` より先の `at` は `now` に直す。
- 変わっていない件は、同じオブジェクトのまま残す（裏の解析を止めない）。
- 段階を入れ替えるとき、`words` は両方を合わせる。
- 同じ `key` のドリルは、`history` の長いほう、同じなら `id` の小さいほうだけを端末に残す。
- 対局と練習は `startedAt` 順、つまずきは日付順で新しい `CAUSES_MAX` 件。
- 送るのは1回に `SYNC_ITEMS` 件まで、または合計50万字まで。`rejected` の件は送ったことにし、次に変わるまで送り直さない。
- 答えが401なら `"code"`、通信の失敗や429や500なら `"later"`、保存の容量不足なら `"full"`。
- `link.first` は、最初の送受信が全部終わったときに false にする。
- `store.recovered` なら、始める前に `cursor` を0、`known` を空、`first` を true に戻す。

- [ ] **Step 1: 落ちるテストを書く**。2台分の `state` と `link` を作り、Task 1 の Worker と `fakeEnv` に直接つなぐ
  - `今の iPhone と同じ形の記録が、1件も減らずに送られる`: 対局3局、ドリル4問、id のないつまずき2件、段階3 → 新しい端末で同じ数と中身になる
  - `2台で別々に指した対局は両方残り、始めた順に並ぶ`
  - `同じドリルは、新しい答えが両方の端末に残る`
  - `まっさらな端末は、進んだ段階を消さずに受け取る`
  - `両方に前からの段階があれば、先に合言葉を入れたほうが残る`、`見た言葉は両方を合わせる`
  - `同じ局面のドリルは1つになり、くり返し合わせても送り続けない`
  - `通信できなければ later。直ったあとに全部送る`
  - `合わせられない間は、受け取った件を捨て、次に受け取る`
  - `記録が壊れて新しく始まったら、全部受け取り直す`
  - `容量不足なら full。cursor は進まない`
  - `時計が1日進んだ端末のあとでも、別の端末の答えが残る`
  - `おかしい件は飛ばし、残りは入れる`
  - `書き出したファイルに合言葉が入らない`
  - `何も変わっていなければ、送る件は0`
- [ ] **Step 2:** `node --test tests/sync.test.mjs` → 全部 FAIL
- [ ] **Step 3: 実装する**。指紋は JSON の文字列の長さと32ビットの FNV-1a を合わせたもの
- [ ] **Step 4:** `node --test` → 全部 PASS。対局1000局で `stamp` にかかる時間を PC で1回測り、結果を完了報告に書く
- [ ] **Step 5:** Commit「2台の記録を合わせる」

### Task 4: iPad の大きさ

**Files:** Modify `js/app.mjs`、`tools/run-app-check.js`

- [ ] **Step 1: 落ちる確認を書く**: `iPad: 縦768×954と横1024×698で、盤が大きくなり、はみ出さない`。棒銀練習と対局の画面で、盤の幅が縦600以上、横430以上。縦横のスクロールがない。駒を押して指せる。`iPhone: 375×553では大きさが変わらない`
- [ ] **Step 2:** `ONLY=iPad node run-app-check.js` → FAIL
- [ ] **Step 3: 実装する**: 起動時と `resize` で、`innerWidth >= 700` のとき `#app` の `zoom` を `Math.max(1, Math.min(innerWidth / 375, innerHeight / 553))` にする。それ以外は1
- [ ] **Step 4:** `ONLY=iP` で PASS。両方の向きの画面を撮って目で確かめる。Commit「iPad では画面を大きくする」

### Task 5: ホームと送受信

**Files:** Modify `js/app.mjs`、`js/config.mjs`（`SYNC_URL`）、`tools/serve-noheaders.js`、`tools/run-app-check.js`、`README.md`

**Interfaces — Consumes:** `newLink`、`stamp`、`exchange`

画面の文（ホーム、書き出しの上）:

| 状態 | 文 | ボタン |
|---|---|---|
| 合言葉なし | 記録の共有／合言葉を入れると、iPhoneとiPadで同じ記録を使えます。 | 合言葉を入れる |
| 送り終えた | 全部送りました。 | なし |
| 残っている | まだ送っていない記録がN件あります。つながったときに送ります。 | 今送る |
| 合言葉が違う | 合言葉がちがいます。入れ直してください。記録は消えていません。 | 合言葉を入れる |
| 容量不足 | 端末がいっぱいで、受け取れません。 | なし |
| 飛ばした件がある | 読めない記録がN件あり、飛ばしました。（お知らせの行に1回だけ） | なし |

合言葉の画面: 「今まで使っていた端末から、先に入れてください。」と書き、`input type="password" autocomplete="current-password"` と「つなぐ」を置く。16文字より短い、または英数字以外なら送らずに知らせる。

- [ ] **Step 1: 確認の土台**: `serve-noheaders.js` は、環境変数 `SYNC_URL` があれば `config.mjs` の `SYNC_URL` の値だけを差し替えて返す。`run-app-check.js` は、Task 1 の Worker と `fakeEnv` を別のポートで動かす。公開ページの確認では、名前が「共有」で始まるものを飛ばし、飛ばしたことを出す
- [ ] **Step 2: 落ちる確認を書く**
  - `共有: 合言葉を入れると、もう1台に対局、ドリル、段階が届く`（別々の browser context を2台とみなす）
  - `共有: 合言葉がなければ通信しない`（Worker への要求が0回）
  - `共有: 通信が切れても対局でき、戻ると送られる`
  - `共有: 受け取り中に対局を始めても、対局は変わらない`（Worker の答えを2秒遅らせる）
  - `共有: 合言葉がちがえば入れ直せて、記録は残る`
  - `共有: 読み込みは足りない件だけを足す`
  - `共有: 全部送れていれば、書き出しの催促を出さない`
- [ ] **Step 3:** `ONLY=共有 node run-app-check.js` → FAIL
- [ ] **Step 4: 実装する**。きっかけは、ホームを出したとき、`online`、画面が再び表示されたとき、対局と解析とドリルと練習が終わったとき。隠れるとき（`visibilitychange`）は `stamp` だけ行う。同時に2つ動かさない。合わせて中身が変わったら、ホームにいるときだけ描き直す。通信は10秒で打ち切る
- [ ] **Step 5: 読み込み**: 合言葉があるときの確認の文は「対局N局とドリルM問のうち、足りない分だけを足します。」。足すのは ID が端末にない件だけ
- [ ] **Step 6:** `node --test`、`ONLY=共有`、残りの画面確認 → 全部 PASS。この確認は中継の仕組み（coi-serviceworker）を通るので、設計書の「最初に試す」はここで済む。README に使い方と `server/` の説明を足す。Commit「ホームから記録を共有できるようにする」

### Task 6: 1回目の全体確認

- [ ] **Step 1:** `node --test` と `node run-app-check.js`（分けて同時に走らせる）→ 全部 OK
- [ ] **Step 2:** 手元の `wrangler dev` と仮の合言葉（`.dev.vars`、コミットしない）で、本物の D1 の形でも送受信できることを `curl` で確かめる。動かしたものは止める
- [ ] **Step 3:** 差分を設計書と突き合わせて自分で読み直し、見つけた問題は落ちるテストを書いてから直す

### Task 7: 1回目の公開

- [ ] **Step 1: 利用者に聞く**: Cloudflare に D1 の `shogi-records` と Worker の `shogi-records` を作ってよいか。Worker のアドレスは公開リポジトリに載る。`workers.dev` の名前に本名などが入っていないかを先に調べ、入っていれば見せて、どうするかも聞く
- [ ] **Step 2:** 許可のあと、D1 を作り、`schema.sql` を入れ、`database_id` を書き、Worker を公開する
- [ ] **Step 3: 利用者に頼む**: 合言葉を決めて、`wrangler secret put APP_CODE` を自分で打ってもらう。値は送ってもらわない
- [ ] **Step 4:** 合言葉なしで401、別のアドレスで403になることだけを確かめる。`SYNC_URL` を本物に替えてコミットする
- [ ] **Step 5: 利用者に聞く**: 公開ページに出してよいか。棒銀の説明の変更も一緒に出ることを伝える
- [ ] **Step 6:** push し、公開された中身が手元と同じこと、CLAUDE.md などが404であること、公開ページの確認が通ることを見る
- [ ] **Step 7:** iPhone、iPad の順に合言葉を入れてもらう。`wrangler d1 execute --remote` の読むだけの問い合わせで、種類ごとの件数だけを確かめてよいか聞く

### Task 8: 過去の対局の一覧

**Files:** Create `js/history.mjs`、`js/history-view.mjs`、`tests/history.test.mjs`。Modify `js/app.mjs`、`style.css`、`tools/run-app-check.js`

**Interfaces — Produces:**
- `gameRow(game) → { title, note }`。例 `{ title: "12月28日　負け　レベル2", note: "悪かった手 3つ" }`。解析前は「解析がまだです」。`level` がなければレベルを出さない。悪かった手の数は `pickForReview(drops).length`
- `practiceRow(practice) → { title, note }`。例 `{ title: "12月28日　段階3　成功", note: "止められた手 1つ" }`。`dragon`、`gain`、`file3`、`mate` は「成功」、null は「途中でやめた」、ほかは「まだ成功していない」。段階7は「確認」
- `practiceSteps(practice) → { moves, text, marks? }[]`。1手ごとに `describe` の文。止められた手は、その場面に「この手は止められました」と行き先の赤い印を付けて挟み、次は指す前の局面から続ける
- `createHistory(ui) → { open }`

- [ ] **Step 1: 落ちるテストを書く**: 上の例のとおりの文。日付は端末の時間帯。同じ `ply` で2回止められたら2つとも順に出る。最後の手で止められたままやめた回も最後まで見られる。どの文も4行以内
- [ ] **Step 2:** `node --test tests/history.test.mjs` → FAIL。実装 → PASS
- [ ] **Step 3: 画面**: ホームの「前の対局で悪かった手を見る」を「過去の対局」に替える。対局か練習が1つもなければ出さない。新しい順に `LIST_MAX` 件ずつ「もっと見る」。対局は `result(g)`、解析前は `analysis(g)`、練習は `playSteps`。どこからも一覧へ戻れる
- [ ] **Step 4: 画面確認**: `一覧: 対局を選ぶと振り返りが出て、一覧へ戻れる`、`一覧: 練習を選ぶと止められた手が赤で出る`、`一覧: 11件目は「もっと見る」で出る`、`一覧: 記録がなければボタンがない`
- [ ] **Step 5:** 全部の確認 → PASS。Commit「過去の対局と棒銀練習を見返せるようにする」。利用者に聞いてから公開する

### Task 9: 前とくらべて

**Files:** Create `js/habits.mjs`、`tests/habits.test.mjs`。Modify `js/app.mjs`（`coach`）、`tools/run-app-check.js`

**Interfaces — Produces:**
- `habits(games, { castle }) → { need: number } | { recent: number, before: number, list: { id, games, count }[], better: { id, before, count }[] }`。解析の終わった対局だけを使う。失敗は `moments(game).fails` から数える
- `stopTrend(practices) → null | { before, count }`

決まり:
- 解析済みが `HABIT_MIN` 局より少なければ `need` に残りの局数を入れる。
- 癖は、直近 `HABIT_GAMES` 局のうち半分以上の対局で出た種類。出た対局の多い順。
- 良くなった所は、その前の `HABIT_GAMES` 局が `HABIT_BEFORE_MIN` 局以上あり、そこで `HABIT_COUNT_MIN` 回以上出ていて、1局あたりの回数が半分以下になった種類。癖にも当てはまるなら、良くなった所だけに入れる。
- `stopTrend` は、直近 `HABIT_RUNS` 回とその前の `HABIT_RUNS` 回の、止められた数の合計。10回に満たなければ null。

- [ ] **Step 1: 落ちるテストを書く**: 5局なら `need: 1`。10局のうち5局で出れば癖、4局なら癖ではない。前10局で12回、最近10局で5回なら `better: { before: 12, count: 5 }`、7回なら入らない。前が4局なら `better` は空。前6局で6回、最近10局で5回なら入る（1局あたりでくらべる）。`castle: false` なら居玉は出ない。練習9回なら null
- [ ] **Step 2:** `node --test tests/habits.test.mjs` → FAIL。実装 → PASS
- [ ] **Step 3: 画面**: 弱点と直し方に「前とくらべて」を足す。文は次の形
  - 「あとN局で、癖を調べられます。」
  - 癖: 「{種類の名前}は、最近のN局のうちM局で出ています。」
  - 良くなった所: 「{種類の名前}は、前のN局で12回、最近のM局で5回です。へっています。」
  - 練習: 「棒銀練習で止められた手は、前の5回でN手、最近の5回でM手です。」
  - どれもなければ「くり返し出ている失敗は、見つかりませんでした。」
- [ ] **Step 4: 画面確認**: `先生: 前とくらべた回数が出る`、`先生: 局数が足りなければ、あと何局かを出す`。「強くなった」という文が画面にない
- [ ] **Step 5:** 全部の確認 → PASS。Commit「先生が、前からの癖とへった失敗を話す」。利用者に聞いてから公開する
