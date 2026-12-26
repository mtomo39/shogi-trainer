# 棒銀練習 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 1手目から棒銀を繰り返し指し、助けを減らしながら身につける「棒銀練習」を、アプリに加える。

**Architecture:** 目標の形、相手の手選び、止める手、成功の判定を `js/bogin.mjs` に、段階の進み方を `js/course.mjs` に、画面なしで動く関数として置く。画面は `js/bogin-view.mjs` に分け、盤のある画面の共通部品は `app.mjs` から受け取る。解析、つまずきの判断、説明は今ある関数を使う。

**Tech Stack:** 素の HTML/CSS/JavaScript（`.mjs`）、tsshogi 2.3.4、やねうら王 wasm、`node --test`、puppeteer-core（`tools/` のみ）。新しく入れるものはない。

**Spec:** `docs/superpowers/specs/2026-12-27-bogin-practice-design.md`

## Global Constraints

- 言葉は `GLOSSARY.md` に従う。画面の文は日本語で、4行以内（1行24字で数える）。盤から確かめられることだけを書く。
- 幅375px、高さ553pxにスクロールなしで収める。
- 利用者は先手（black）。棋譜は USI の配列（平手の初期局面から）。
- 仮の値は `js/config.mjs` に足す: `BOGIN_NODES = 120000`、`BOGIN_CANDIDATES = 12`、`BOGIN_PLAN_GAP = 250`、`BOGIN_GAIN = 3`、`BOGIN_EVEN = -300`、`BOGIN_MOVES = 18`、`GOAL_MOVES = 15`、`RECHECK_DAYS = 7`。
- `window.coi`、`js/isolate.mjs` の読み直し、`engine/` のライセンスファイルに触らない。
- 評価落ちは、今ある `judgeMove` だけで決める。ほかの所で、別々の探索の値を比べて正誤を決めない。
- 今のブランチ（main）にコミットする。push は、ユーザーの許可を得るまでしない。CLAUDE.md、PLAN.md、NOTES.md、AGENTS.md はコミットしない。

## Review Focus

1. 案内したとおりに指したのに、調べ直しの揺れで止められる → 案内した手は調べ直さずに通す（Task 5）
2. ふつうの対局で、駒を選んでいる途中に目標の印が届き、選択が消える → 選んだ駒を残したまま印だけ足す（Task 6）
3. エンジンが考えている間にホームへ戻る、または途中で止まる → 前の画面に書きこまない。止まったら「もう一度」で同じ局面から続く（Task 5）
4. 止められた後にホームへ戻り、段階5の連続成功や合格を残す → 止めた時点で失敗を保存する（Task 5）
5. 前の版のデータ、または中身のおかしい書き出しファイル → 前の版は段階1から始まり、おかしいものは断って今のデータを残す（Task 3）

## File Structure

| ファイル | 役目 |
|---|---|
| `js/bogin.mjs`（新） | 目標の形、相手、止める手、成功の判定、案内する手 |
| `js/course.mjs`（新） | 段階、合格、確認の進み方 |
| `js/bogin-view.mjs`（新） | 棒銀練習の画面と言葉の説明 |
| `js/app.mjs` | ホームの入口、ふつうの対局の目標、部品の受け渡し |
| `js/rules.mjs`、`coach.mjs`、`diagnose.mjs`、`store.mjs`、`board.mjs`、`config.mjs`、`style.css` | 小さな追加 |
| `tests/bogin.test.mjs`、`tests/course.test.mjs`（新） | 判定のテスト |
| `tools/run-bogin-sim.mjs`（新） | 案内どおりに指す役と3種類の相手の対戦 |

---

### Task 1: 目標の形と成功の判定

**Files:**
- Create: `js/bogin.mjs`、`tests/bogin.test.mjs`
- Modify: `js/config.mjs`、`js/rules.mjs`（`balance` を export）

**Interfaces:**
- Consumes: `positionFrom(moves)`、`takeable(pos)`、`passed(pos)`、`legalMoves(pos)`、`gameEnd(moves)`（`rules.mjs`）
- Produces:
  - `GOALS: Record<GoalId, { name: string, squares: string[], moves: string[], why: string }>`。GoalId は `defend | pawn | rook | gold | silver | file3 | file2`
  - `nextGoal(pos) → GoalId`（先手番の局面を受け取る）
  - `threats(pos) → string[]`（放っておくと損する自分の駒のマス。王手されているときは玉のマス）
  - `achieved(moves, foe) → null | "mate" | "dragon" | "gain" | "file3"`。foe は `"open" | "gold" | "solid"`
  - `balance(pos) → number`（`rules.mjs`。初期局面で0、銀をただで取ると10。得した点数はこの半分）

目標の値（`moves` は並び順に調べる）:

| id | name | squares | moves |
|---|---|---|---|
| defend | 先に受ける | なし | なし |
| pawn | 歩を2五へ | 2e | 2g2f, 2f2e |
| rook | 飛車で攻めこむ | 2c | 2d2c+, 2e2d, 2h2d |
| gold | 左の金を7八へ | 7h | 6i7h |
| silver | 銀を2六へ | 2f | 3i3h, 3h2g, 2g2f |
| file3 | 3筋を攻める | 3d | 3e3d, 3f3e, 3g3f |
| file2 | 銀で2筋を攻める | 2c | 2d2c+, 2c2b+, 2d2c, P\*2c, 1e2d, 3e2d, 2e2d, P\*2d, 2f1e |

`why`（この文のまま使う）:

- pawn: 「飛車の前の歩を進めます。飛車の通り道が、前に広がります。」
- rook: 「2三のマスを守る相手の駒がいません。飛車で入りこめます。」
- gold: 「左の金を上げて、8筋を守ります。相手の飛車も、同じように攻めてくるからです。」
- silver: 「飛車だけでは、2筋を破れません。銀を応援に出します。」
- file3: 「相手は3三の駒で、2筋を守っています。となりの3筋から攻めます。」
- file2: 「銀と飛車の2枚で、2筋を攻めます。相手の守りより、数を多くします。」
- defend: 空文字。Task 5 が局面に合わせて作る

- [ ] **Step 1: 失敗するテストを書く**

```js
const goal = (text) => nextGoal(positionFrom(text.split(" ").filter(Boolean)));
test("目標は、盤だけから上の順に決まる", () => {
  assert.equal(goal(""), "pawn");
  assert.equal(goal("2g2f 8c8d"), "pawn");
  assert.equal(goal("2g2f 8c8d 2f2e 7c7d"), "rook");
  assert.equal(goal("2g2f 8c8d 2f2e 4a3b"), "gold");
  assert.equal(goal("2g2f 8c8d 2f2e 4a3b 6i7h 8d8e"), "silver");
  assert.equal(goal("2g2f 8c8d 2f2e 4a3b 6i7h 8d8e 3i3h 7a6b 3h2g 5c5d 2g2f 6a5b"), "file2");
  assert.equal(goal("2g2f 3c3d 2f2e 2b3c 6i7h 3a2b 3i3h 4a3b 3h2g 8c8d 2g2f 5c5d"), "file3");
});
test("手の順番が違っても、同じ盤なら同じ目標", () => {
  assert.equal(goal("6i7h 4a3b 2g2f 8c8d 2f2e 8d8e"), "silver");
});
test("8六に相手の歩が来たら、先に受ける", () => {
  assert.equal(goal("2g2f 8c8d 2f2e 8d8e 3i3h 8e8f"), "defend");
});
test("飛車が成って残れば成功", () => {
  const m = "2g2f 8c8d 2f2e 7c7d 2e2d 2c2d 2h2d 1c1d 2d2c+ 8d8e".split(" ");
  assert.equal(achieved(m, "open"), "dragon");
  assert.equal(achieved(m.slice(0, 8), "open"), null);
});
test("3筋の攻めは、正しく守る相手のときだけ成功にする", () => {
  const m = "2g2f 3c3d 2f2e 2b3c 6i7h 3a2b 3i3h 4a3b 3h2g 8c8d 2g2f 5c5d 3g3f 7a6b 3f3e 7c7d 3e3d 3c4b".split(" ");
  assert.equal(achieved(m, "solid"), "file3");
  assert.equal(achieved(m, "gold"), null);
  assert.equal(achieved(m.slice(0, 14), "solid"), null);
});
```

ほかに、`threats` が王手のとき玉のマスを返すこと、`GOALS` の `name` と `why` に `null` や英字がないことを1件ずつ。

- [ ] **Step 2: 落ちることを確かめる** Run: `node --test tests/bogin.test.mjs` Expected: FAIL（`bogin.mjs` がない）
- [ ] **Step 3: `nextGoal`、`threats`、`achieved` を書く**

規則は設計書の「目標の形」の表のとおり。`rook` の条件は「2三に相手の利きがなく、2四に利く相手の駒が2三の歩だけ、またはない」。`achieved` は、先手が詰ませていれば `mate`。放っておくと損する自分の駒があるとき、または王手されているときは `null`。続いて、盤に先手の龍があれば `dragon`、`balance / 2 >= BOGIN_GAIN` なら `gain`。foe が `solid` のとき、`balance >= 0` で、3四に自分の駒があるか、先手が `3f3e` を指していて3五に自分の歩がなければ `file3`（評価の確認は Task 5）。

- [ ] **Step 4: 通ることを確かめる** Run: `node --test` Expected: 全部 pass、fail 0
- [ ] **Step 5: コミット** `棒銀練習: 目標の形と成功の判定を足す`

### Task 2: 相手、止める手、案内する手

**Files:**
- Modify: `js/bogin.mjs`、`js/coach.mjs`（`QUIZZES.target` を `targetQuiz(pos)` として export）
- Create: `tools/run-bogin-sim.mjs`
- Test: `tests/bogin.test.mjs`

**Interfaces:**
- Consumes: Task 1 の全部。`spotBlunder(moves, reply, engine)`、`judgeMove(moves, ply, before, after)`、`explain(moves, drop)`、`describe(pos, usi, past)`
- Produces:
  - `FOES = ["open", "gold", "solid"]`
  - `makePlan(foe, random = Math.random) → string[]`
  - `foeMove(moves, foe, plan, lines) → usi`（`lines` は `engine.search` の候補。後手番の局面）
  - `SEARCH = { nodes: BOGIN_NODES, multipv: BOGIN_CANDIDATES }`
  - `findStop(moves, reply, engine) → Promise<null | { quiz } | { title, steps }>`。`moves` の最後が利用者の手、`reply` はその局面の探索の1行目。`quiz` は `targetQuiz` の形、`{ title, steps }` は `playSteps` にそのまま渡せる形
  - `guide(moves, lines, engine) → Promise<{ goal, move: usi | null }>`。`lines` は今の局面の候補。`goal` が `defend` のとき、`move` はエンジンの最善手

相手の値:

| foe | 決めた手（この順） | 毎回入れ替える範囲 | 指さない手 |
|---|---|---|---|
| open | 8c8d 5c5d 7a6b 6b5c 6a5b 9c9d 1c1d 7c7d | 2番目以降 | `/(2b\|2c\|3b)\+?$\|^2b3c\|^(3a\|4a)4b/` |
| gold | 8c8d 4a3b 8d8e 7a6b 5c5d 6a5b 5a4b 9c9d 7c7d | なし | `/^(2b3c\|3a2b\|3a4b\|1c1d\|3c3d)/` |
| solid | 3c3d 2b3c 3a2b 4a3b 8c8d 8d8e 5a4b 7a6b 5c5d 7c7d | 6番目以降 | なし |

- [ ] **Step 1: 失敗するテストを書く**（偽のエンジンは `{ search: async (moves) => ({ lines: ... }) }`）

```js
const line = (usi, cp) => ({ score: { cp }, pv: [usi] });
test("金だけの相手は、2手目に3二金を指す", () => {
  assert.equal(foeMove(["2g2f", "8c8d", "2f2e"], "gold", makePlan("gold"), [line("3c3d", 50)]), "4a3b");
});
test("駒を取られた直後は、決めた手より最善手", () => {
  const m = "2g2f 8c8d 2f2e 4a3b 2e2d".split(" ");
  assert.equal(foeMove([...m, "2c2d", "2h2d"], "gold", makePlan("gold"), [line("P*2c", 80)]), "P*2c");
});
test("指さない手しか候補になければ、最善手を指す", () => {
  const m = "2g2f 8c8d 2f2e 7c7d 2e2d 2c2d 2h2d".split(" ");
  assert.equal(foeMove(m, "open", makePlan("open"), [line("P*2c", 90), line("4a3b", 10)]), "P*2c");
  assert.equal(foeMove(m, "open", makePlan("open"), [line("P*2c", 90), line("8d8e", -200)]), "8d8e");
});
test("正しく守る相手は、決めた手が250点以上悪ければ最善手", () => {
  const at = (gap) => foeMove(["2g2f"], "solid", makePlan("solid"), [line("8c8d", 0), line("3c3d", -gap)]);
  assert.equal(at(249), "3c3d");
  assert.equal(at(250), "8c8d");
});
```

本物のエンジンで:

- 「角をただで捨てると止まり、答えは3三」: `["7g7f", "8c8d", "8h3c+"]` で `findStop` の `quiz.answers` が `["3c"]`
- 「損のない手は止めない」: `["2g2f"]` と `["9g9f"]` で `null`
- 「8七に成りこまれる手は手順を見せる」: 偽のエンジンで、`["2g2f", "8c8d", "2f2e", "8d8e", "2e2d", "8e8f", "3i3h"]` の前を `{cp:0}`、後（後手から見て）を `{cp:400}` とし、読み筋を空にする。戻り値の `steps` に `8f8g+` で終わる `moves` があり、後を `{cp:299}` にすると `null`
- 「案内する手は、止める手なら次の候補に移る」: 偽のエンジンで、`file3` の局面（Task 1 の12手）に対し、`3g3f` が駒損なら `move` は最善手、駒損でなければ `3g3f`

- [ ] **Step 2: 落ちることを確かめる** Run: `node --test tests/bogin.test.mjs` Expected: 新しいテストだけ FAIL
- [ ] **Step 3: 実装する**

- `foeMove`: 自分の駒を取られた直後、王手、直前の先手の行き先が一〜四段目のどれかなら、決めた手を使わない。決めた手は、まだ指しておらず（`moves` にない）指せる最初のもの。`solid` では、それが `lines` にあり、最善手との差が `BOGIN_PLAN_GAP` 未満のときだけ指す。なければ、「指さない手」を除いた `lines` の先頭、それもなければ `lines[0]`。
- `findStop`: (1) `spotBlunder` が悪手を返したとき、`kind` が `material` で `takeable(指した後の局面)` が空でなければ `{ quiz: targetQuiz(passed(指した後の局面)) }`、それ以外は `explain`。(2) 相手に `8g` へ成る手があり、その後に先手が8七の駒を取れず、`ANALYSIS_MS` で指す前と後を調べた `judgeMove` が評価落ちなら、`title` を「8筋を破られる手」とし、「指した手」「8七に成られた盤（8七に `missed`）」「かわりの手」の3画面を返す。(3) ほかは `null`。
- `guide`: `GOALS[goal].moves` のうち指せる手を順に試し、詰む手か `findStop` が `null` の手を最初に見つけたら返す。なければ `{ goal: "defend", move: lines[0].pv[0] }`。

- [ ] **Step 4: 通ることを確かめる** Run: `node --test` Expected: fail 0
- [ ] **Step 5: 対戦の道具を書く**

`node tools/run-bogin-sim.mjs <foe> [回数=3]`。先手は `guide` の手、後手は `foeMove`。`achieved` が `file3` を返したときは、評価が `BOGIN_EVEN` 以上のときだけ成功とする。1局ごとに、相手、結果、手数、棋譜を1行で出す。`BOGIN_MOVES` 手までに成功しない局が1つでもあれば終了コード1。

- [ ] **Step 6: 3種類を同時に走らせる** Run: `for k in open gold solid; do node tools/run-bogin-sim.mjs $k 3 & done; wait` Expected: 9局とも成功（試作では 5手、14手、9〜10手）。1分前後で終わる
- [ ] **Step 7: コミット** `棒銀練習: 相手の守り方、止める手、案内する手を足す`

### Task 3: 段階の進み方と保存

**Files:**
- Create: `js/course.mjs`、`tests/course.test.mjs`
- Modify: `js/store.mjs`
- Test: `tests/store.test.mjs`

**Interfaces:**
- Consumes: `FOES`、`addDays(date, n)`（`drill.mjs`）
- Produces:
  - `newCourse() → { stage: 1, done: [], day: null, passed: null, checked: false, words: [] }`。`done` は、段階4で成功した相手、段階5で続けて成功した相手。`day` は段階5を終えた日
  - `CHECK = 7`（確認の回の段階番号）、`LEARN_MAX = 3`、`GOAL_ONLY = 4`
  - `status(course, today) → "learn" | "wait" | "passed" | "check"`
  - `pickFoe(stage, done, random = Math.random) → foe`
  - `finish(course, { stage, foe, won, stopped }, today) → course`（元の値は変えない）
  - `state.bogin`（`store.mjs`。いつも `newCourse()` の形）

- [ ] **Step 1: 失敗するテストを書く**

```js
const D = "2026-12-27";
const run = (c, stage, foe, over = {}, day = D) => finish(c, { stage, foe, won: true, stopped: false, ...over }, day);
const at = (over) => ({ ...newCourse(), ...over });
test("段階1から3は、止められても決まれば進む", () => {
  let c = run(newCourse(), 1, "open", { stopped: true });
  c = run(c, 2, "gold"); c = run(c, 3, "solid");
  assert.equal(c.stage, 4);
  assert.equal(run(newCourse(), 1, "open", { won: false }).stage, 1);
});
test("段階4は、3種類とも成功すると進む", () => {
  let c = at({ stage: 4 });
  c = run(c, 4, "gold"); c = run(c, 4, "gold"); c = run(c, 4, "open", { won: false });
  assert.deepEqual(c.done, ["gold"]);
  c = run(c, 4, "open"); c = run(c, 4, "solid", { stopped: true });
  assert.deepEqual([c.stage, c.done], [5, []]);
});
test("段階5は、止められるか負けると0に戻り、3回続くと終わる", () => {
  const two = at({ stage: 5, done: ["open", "gold"] });
  assert.deepEqual(run(two, 5, "solid", { stopped: true }).done, []);
  assert.deepEqual(run(two, 5, "solid", { won: false }).done, []);
  const c = run(two, 5, "solid");
  assert.deepEqual([c.stage, c.done, c.day], [6, [], D]);
});
test("段階6は別の日に1回成功で合格。失敗しても段階5に戻らない", () => {
  const c = at({ stage: 6, day: D });
  assert.equal(status(c, D), "wait");
  assert.equal(status(c, "2026-12-28"), "learn");
  assert.equal(run(c, 6, "open").passed, null);
  assert.equal(run(c, 6, "open", { won: false }, "2026-12-28").stage, 6);
  assert.equal(run(c, 6, "open", {}, "2026-12-28").passed, "2026-12-28");
});
test("合格の7日後に確認が出る。成功で終わり、失敗で段階4", () => {
  const c = at({ stage: 6, day: "2026-12-19", passed: "2026-12-20", words: ["file2"] });
  assert.equal(status(c, "2026-12-26"), "passed");
  assert.equal(status(c, D), "check");
  assert.equal(status(run(c, CHECK, "open"), "2027-02-01"), "passed");
  assert.deepEqual(run(c, CHECK, "open", { stopped: true }), at({ stage: 4, words: ["file2"] }));
});
test("前の段階のやり直しでは、進み具合を変えない", () => {
  const c = at({ stage: 5, done: ["open"] });
  assert.deepEqual(run(c, 2, "gold", { won: false }), c);
  const p = at({ stage: 6, day: "2026-12-19", passed: "2026-12-20" });
  assert.deepEqual(run(p, 6, "gold"), p);
});
test("相手は、段階1から3で決まり、4と5ではまだ成功していない種類", () => {
  assert.deepEqual([1, 2, 3].map((s) => pickFoe(s, [])), ["open", "gold", "solid"]);
  for (const r of [0, 0.5, 0.99]) assert.equal(pickFoe(5, ["open", "solid"], () => r), "gold");
});
```

`store.test.mjs` に: `bogin` のない保存データと書き出しファイルは `newCourse()` になる。正しい `bogin` は書き出して読み込んでも同じ。次はどれも断る: `stage` が0、7、1.5。`done` に知らない相手、重複、3件、段階4と5以外で1件。`stage` 6で `day` が `null`、`stage` 5で `day` が日付。`passed` があるのに `stage` が6でない、または存在しない日付。`checked` が文字、または `passed` なしで `true`。`words` が配列でない、または文字でないものを含む。

- [ ] **Step 2: 落ちることを確かめる** Run: `node --test tests/course.test.mjs tests/store.test.mjs` Expected: 新しいテストだけ FAIL
- [ ] **Step 3: 実装する** 確認に失敗したら `words` だけ残して段階4の初めに戻す。日付の検査は `store.mjs` の `isDate` を使う
- [ ] **Step 4: 通ることを確かめる** Run: `node --test` Expected: fail 0
- [ ] **Step 5: コミット** `棒銀練習: 段階の進み方を決め、保存と読み込みに入れる`

### Task 4: つまずきの聞き返しを共通にし、居玉を合格まで数えない

**Files:**
- Modify: `js/app.mjs`（`runQuiz`、`diagnose` を呼ぶ3か所）、`js/diagnose.mjs`
- Test: `tests/diagnose.test.mjs`

**Interfaces:**
- Produces:
  - `diagnose(games, { castle = true } = {})`。`castle` が `false` なら居玉を結果に入れない
  - `app.mjs` の `weaknesses()` = `diagnose(store.state.games, { castle: store.state.bogin.passed !== null })`。3か所ともこれに替える
  - `app.mjs` の `poseQuiz(t, quiz, { sub, onSolved, onReveal, onCause = () => 0, retry = false })`。質問、答え合わせ、聞き返し、原因の説明、`causes` への保存までを行う。正解で `onSolved(picked, retry)`、「答えを見る」で `onReveal()` を呼ぶ。`onCause({ id, type })` は、その回で同じ原因が出た回数を返す。`runQuiz` もこれを使う

- [ ] **Step 1: 失敗するテストを書く** 居玉だけの対局で `diagnose([g], { castle: false })` が `[]`、`diagnose([g])` は今までどおり `castle` を返す
- [ ] **Step 2: 落ちることを確かめる** Run: `node --test tests/diagnose.test.mjs` Expected: 新しいテストだけ FAIL
- [ ] **Step 3: `diagnose` と `weaknesses` を直し、`runQuiz` の `ask`、`judge`、`probe`、`teach` を `poseQuiz` に移す** 画面の文と動きは変えない
- [ ] **Step 4: 確かめる** Run: `node --test`、`cd tools && ONLY=弱点 node run-app-check.js` Expected: fail 0、`全部 OK`
- [ ] **Step 5: コミット** `居玉は棒銀の合格まで数えない。つまずきの聞き返しを共通にする`

### Task 5: 棒銀練習の画面

**Files:**
- Create: `js/bogin-view.mjs`
- Modify: `js/app.mjs`、`style.css`
- Test: `tests/bogin.test.mjs`（文の長さと言葉）、`tools/run-app-check.js`

**Interfaces:**
- Consumes: Task 1〜4 の全部
- Produces:
  - `createBogin({ h, btn, show, table, playSteps, poseQuiz, save, home, engine, today, state, isCurrent, continueGame }) → { card, menu, start }`。`state()` は `store.state`、`isCurrent(id)` は `id === visit`、`continueGame(moves)` は続きの対局を始める。`card()` はホームに置く要素
  - `bogin.mjs` に `WORDS: Record<WordId, { title, text, marks, test: RegExp }>` と `wordsIn(text) → WordId[]`

言葉（この文のまま使う。`marks` は `hit`）:

| id | 見つけ方 | title | text | marks |
|---|---|---|---|---|
| square | `/[1-9][一二三四五六七八九]/` | マスの呼び方 | 「7八」は、盤の上の数字の7と、右の漢字の八が交わるマスです。緑のマスが7八です。 | 7h |
| file2 | `/2筋/` | 2筋 | たての列を「筋」といいます。盤の上の数字が2の列が、2筋です。あなたの飛車がいる列です。 | 2a〜2i |
| file3 | `/3筋/` | 3筋 | 盤の上の数字が3の列です。2筋のとなりです。 | 3a〜3i |
| file8 | `/8筋/` | 8筋 | 盤の上の数字が8の列です。相手の飛車がいる列です。 | 8a〜8i |
| promote | `/成/` | 成る | 緑の3段が、相手の陣地です。ここに入ると、駒を裏返して強くできます。これを「成る」といいます。飛車は、成ると龍になります。 | 1a〜9c |

画面の動き:

- **始まり**: `start(stage)`。段階1〜3は決まった相手、4と5は `pickFoe(stage, done)`、6と確認は `pickFoe(stage, [])`。やり直しのときの `done` は `[]`。
- **言葉の説明**: 文を出す前に `wordsIn` で調べ、見ていない言葉を1つずつ「わかった」で進む画面にし、`words` に保存する。段階5以降は目標の文を出さないので、止めたときの説明の前だけに出る。
- **自分の番**: (1) 終局を調べる。(2) 今の局面を `SEARCH` で調べる。(3) `achieved` を調べる。`file3` は評価が `BOGIN_EVEN` 以上のときだけ成功。(4) 自分の手が `BOGIN_MOVES` に達していたら区切り。(5) 段階4までは `guide`。上の行は「次の目標：〇〇」、小さい行は「段階2」、右は「5手目」。
  - 段階1〜3: `why` の次の行に `describe(pos, move, false)`。動かす駒に `asked`、行き先に `hit`。`defend` では、王手なら「王手されています。玉を助けます。」、`threats` があれば「〇〇の〇が、ねらわれています。」、8六に歩があれば「8筋に、相手の歩が来ています。先に受けます。」、どれでもなければ「今は、攻めると損をします。力をためます。」を `why` のかわりに出し、`threats` のマスに `missed` を付ける。
  - 段階4: 文は出さず、`squares`（`defend` なら `threats`）に `hit` を付ける。
  - 段階5以降: 上の行は「あなたの番」。印も文も出さず、`guide` も呼ばない。
- **指した後**: 詰ませたら成功。そうでなければ、指した後の局面を `SEARCH` で1回調べ、`findStop` と `foeMove` の両方に使う。`guide` が案内した手なら `findStop` を呼ばない。
- **止めたとき**: 段階5以降の1回目は、その場で `finish(..., { won: false, stopped: true })` を保存し、終わりでは二度目を呼ばない。`quiz` は `poseQuiz` に渡し、1回目で正解なら「見えています。指す前に、同じことを確かめましょう。」、ほかは今の基礎練習と同じ流れで、最後に「指し直す」。`steps` は `playSteps` で見せ、最後に「指し直す」。指し直すと最後の手を取り消し、調べ直さずに同じ案内を出す。
- **目標と違う手**: 段階1〜4で、目標が `defend` でなく、指した手が `GOALS[goal].moves` にも案内にもなく、止まらなかったとき、次の自分の番の文の先頭に「さっきの手でも、かまいません。」を付ける。
- **終わり**: 上の行と文は次のとおり。

| 結果 | 上の行 | 文 |
|---|---|---|
| dragon | 棒銀が決まりました！ | 飛車が成って、龍になりました。 |
| gain | 棒銀が決まりました！ | 駒を〇点、得しました。 |
| file3 | 棒銀が決まりました！ | 相手は正しく守りました。それでも、3筋の攻めに切りかえられました。 |
| mate | 勝ちました！ | 相手の玉を詰ませました。 |
| 区切り | まだ決まっていません | 残った目標は「〇〇」です。 |
| 負け、千日手 | ここで終わりです | 負けは「玉が詰まされました。」、千日手は「同じ形が4回出ました。」 |

  段階5以降で止められていたら、「途中で止めたので、今回は数えません。」を足す。進んだときは「段階〇に進みました。」、合格は「合格です！」、確認の成功は「確認も成功です！」、確認の失敗は「段階4から、もう一度練習しましょう。」を足す。
  ボタンは、終局でなく `state.current` もなければ「このまま最後まで指す」。`main` は、進んだときは「次の段階へ」、段階5を終えた日は出さずに文へ「続きは明日です。」を足す。ほかは「もう1回」。ホームへは上の行の「ホーム」で戻る。
- **ホーム**: `card()` を `levelCard()` の前に置く。`passed` のときは対局のボタンの後に置く。見出しは「棒銀練習　段階2 / 6」、`passed` は「棒銀練習　合格」、`check` は「棒銀の確認」、`wait` は「続きは明日」。ボタンは「棒銀を練習する」（`check` は「棒銀を確認する」、`wait` は出さない。`passed` は段階6のやり直し）と「前の段階・言葉の意味」。
- **`menu()`**: 段階1〜6の名前（守らない相手 / 金だけで守る相手 / 正しく守る相手 / 目標だけを見て指す / 助けなしで3回続ける / 別の日にもう一度）を並べ、終えた段階に「やり直す」を付ける。下に5つの言葉のボタンを並べ、押すと盤で説明する。

- [ ] **Step 1: 失敗するテストを書く** `tests/bogin.test.mjs` に、`why`、`WORDS` の文が、句点と改行で折って4行以内（`tutor.test.mjs` の数え方と同じ）であること、`wordsIn("歩を2五へ")` が `["square"]`、`wordsIn("3筋を攻める")` が `["file3"]` であること。`why` と `describe` を足した文も4行以内であること
- [ ] **Step 2: 落ちることを確かめる** Run: `node --test tests/bogin.test.mjs` Expected: 新しいテストだけ FAIL
- [ ] **Step 3: `WORDS`、`wordsIn`、`bogin-view.mjs` を書き、`app.mjs` のホームにつなぐ** `poseQuiz` を呼ぶ画面の名前は `bogin`。`style.css` と `drawNotice` で、画面名を並べている所に `bogin` を足す。探索の後は毎回 `isCurrent(t.id)` を調べ、例外は `t.engineFailed(同じ処理)`
- [ ] **Step 4: 画面の確認を `tools/run-app-check.js` に足す**（どの画面でも `fits`）
  - 「棒銀: 段階1を案内どおりに指すと、段階2へ進む」: 言葉の画面を「わかった」で進め、`.asked` から `.hit` へ指し続け、「棒銀が決まりました！」が出る。保存は `stage` 2、`words` に `square` と `promote`。もう一度始めると言葉の画面が出ない
  - 「棒銀: 駒を捨てる手は止めて聞き返し、指し直せる」: `stage` 2 で `7g7f`、`8h3c+`。「取られると損する自分の駒は？」に3三で答えると「見えています」、「指し直す」で3手目に戻る
  - 「棒銀: 聞かれて間違えると、つまずきを判断して残す」: 同じ局面で違うマスを答え、`causes` が1件増える
  - 「棒銀: 段階4は目標と行き先だけ、段階5は何も出ない」: 段階4は `.asked` が0個で `.hit` が1個以上、段階5は `.hit` も「次の目標」もない
  - 「棒銀: 段階5で止められたら、ホームへ戻っても0回から」: `done: ["open", "solid"]` で始めて `7g7f`、`8h3c+`。止まった時点の保存で `done` が `[]`
  - 「棒銀: 考えている間にホームへ戻れる」: 指してすぐ「ホーム」。3秒後もホームのままで、エラーがない
  - 「棒銀: エンジンが止まっても、同じ局面から続く」: 今ある確認にならい、探索を1度失敗させて「もう一度」で続く
  - 「棒銀: 段階5を終えた日は、続きは明日」「合格の7日後に確認が出る」: 保存データを入れてホームの文とボタンを見る
- [ ] **Step 5: 確かめる** Run: `node --test`、`cd tools && ONLY=棒銀 node run-app-check.js` Expected: fail 0、`全部 OK`
- [ ] **Step 6: 段階1、止めた画面、終わりの画面を375×553で撮り、目で見る** Expected: 文字の切れ、重なり、はみ出しがない
- [ ] **Step 7: コミット** `棒銀練習の画面を足す`

### Task 6: ふつうの対局の目標と、練習の続き

**Files:**
- Modify: `js/app.mjs`（`game`、`continueGame`）、`js/board.mjs`、`README.md`
- Test: `tools/run-app-check.js`

**Interfaces:**
- Consumes: `guide`、`GOALS`、`SEARCH`、`threats`
- Produces: 盤の `mark(marks)`（選んだ駒を残したまま印だけ描き直す）。`table` の戻り値にも `mark` を足す

決まり:

- `bogin.passed` が `null` で、`current.moves.length < GOAL_MOVES * 2` のとき、自分の番に `guide` を呼び、小さい行を「次の目標：〇〇」に替え、`squares`（`defend` なら `threats`）に `hit` を付ける。届くまでは今の「相手: 〇〇」を出し、待たずに指せる。届いたときに手が進んでいれば捨てる。同じ手数では調べ直さない。`guide` が失敗しても、対局は止めずに何も出さない。
- `continueGame(moves)` は、`level` を入れない `current` を作って `game()` を始める。相手の強さと、途中の説明を訊くかどうかは、`current.level ?? level().level` で決める。今は `level` がないと最強の相手になるため、`game` の中の2か所を直す。

- [ ] **Step 1: 画面の確認を足す**
  - 「対局: 合格までは次の目標が出て、選んだ駒は消えない」: 始めてすぐ2七を選ぶ。「次の目標：歩を2五へ」が出たあとも `.sel` が `2g`。2六へ指せる
  - 「対局: 合格後と、自分の16手目からは目標を出さない」: `passed` ありの保存と、30手進んだ対局の保存の2通り。3秒待っても「次の目標」がない
  - 「棒銀: このまま最後まで指すと、レベルに数えない対局になる」: 段階1を終えて押す。`current.level` がなく、投了して解析が終わってもレベルの局数が増えない
  - 「棒銀: 中断中の対局があれば、続きのボタンを出さない」
- [ ] **Step 2: 落ちることを確かめる** Run: `cd tools && ONLY=対局 node run-app-check.js` Expected: 新しい確認だけ FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: README の使い方に、棒銀練習の説明を2、3行と、`run-bogin-sim.mjs` の使い方を1行足す**
- [ ] **Step 5: 全部を確かめる** Run: `node --test`、`cd tools && node run-app-check.js`、Task 2 の対戦 Expected: fail 0、`全部 OK`、9局とも成功。確認は、重くならないように対戦と画面の確認を同時に走らせない
- [ ] **Step 6: コミット** `対局に次の目標を出し、棒銀練習の続きを指せるようにする`

## 仕上げ

- [ ] 変更全体を設計書と照らして見直し、直す必要のあるものは、落ちるテストを書いてから直す
- [ ] コミットに、メールアドレスと PC のユーザー名が入っていないことを確かめる
- [ ] 公開してよいか、ユーザーに聞く。許可が出たら push し、公開ページで確認を走らせる
- [ ] iPhone SE で見てもらう: 待ち時間、文の長さ、印の見やすさ
