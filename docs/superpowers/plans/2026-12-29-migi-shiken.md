# 右四間飛車の練習 実装計画

**Spec:** `docs/superpowers/specs/2026-12-29-migi-shiken-design.md`。このセッションで通しで作る。公開は別に了承をもらう。

**分け方**
- `js/tactic.mjs`: 戦法に共通のしくみ（止める手、案内、相手の手、成功、言葉）。戦法 `T` を最初の引数で受け取る。
- `js/bogin.mjs` と `js/migi.mjs`: 戦法ごとの中身 `BOGIN` と `MIGI`。説明の文は `*-story.mjs`、2つで同じ説明は `js/tactic-story.mjs`。
- `js/tactic-view.mjs`: 練習の画面（元の `bogin-view.mjs`）。
- `js/course.mjs`: 相手の種類 `FOES` と、戦法の名前 `COURSES`。記録の `state[T.id]` が進み具合。

**順番**（どれも、落ちるテストを先に書く）
1. 動きを変えずに分ける。今あるテストが全部通る。
2. `MIGI` の目標、相手、成功、説明。`node --test tests/migi.test.mjs`
3. 記録と共有。前の版の記録が減らない。古い版が飛ばした記録を受け取り直す（`link.format`）。
4. ホームの「戦法の練習」、一覧の戦法名、ふつうの対局の目標、「前とくらべて」。
5. `node tools/run-tactic-sim.mjs <戦法> <相手> 20` を6組。19局以上で成功。そのあと全部の確認。
