# shogi-trainer

自分の対局の間違いから学ぶための将棋の育成ソフト。ブラウザだけで動き、データは端末の中に保存する。合言葉を入れると、iPhone と iPad で同じ記録を使える。

1. **対局**: 今のレベルに合った強さの相手と、平手で指す。勝つとレベルが上がり、相手も強くなる。悪手を指した直後にも説明を見られる。良くない手が続くと、対局を止めて、考える順番を教える。
2. **悪手の抜き出し**: 終局後に全部の手を調べ、駒損や詰みの見逃しなど、理由を盤上で見せられる悪手を選ぶ。何が悪かったかを、盤を1手ずつ動かして説明する。
3. **今のあなた**: 指した手から、わかった所と、まだの所を判定し、「次はこれ」を1つ出す。まだの所には、そう判定した手、直し方、基礎練習が付く。基礎練習で間違えると、聞き返して、何がわかっていないかを判断する。「前とくらべて」には、最近の10局でくり返す失敗と、その前の10局からへった失敗を、回数で出す。
4. **ドリル**: 悪手を指す直前の局面を、1、3、7、14日と間をあけて解き直す。

「戦法の練習」では、最初の1手から、棒銀か右四間飛車という攻め方を練習する。1手ずつ教わる段階から始まり、助けを減らしながら6段階で合格を目指す。
合格するまでは、ふつうの対局でも、自分の15手目まで「次の目標」が出る。案内なしで始めることもできる。
「棒銀のその先」では、銀で攻め続けてよいかを5問で見分ける問題と、棒銀が成功した盤から相手の玉を詰ますまで指す練習（3段階）ができる。

「受け方の練習」では、王手の受けを、何通りかの中から選ぶ。だめな受けを選ぶと、相手の次の手を自分でさがしてから、理由を盤で見る。詰めろ（放っておくと3手以内で詰まされる形）に気づいて受ける練習もできる。どちらも、自分の対局の盤があれば1問入る。盤は `tools/find-king-boards.mjs` で集めた。
取られそうな駒の助け方（逃げる、取る、間に置く、味方で守る）を選ぶ練習もできる。盤は `tools/find-save-boards.mjs` で集めた。
「終盤の練習」では、自分と相手のどちらの玉が先に詰むかをくらべて、詰ます、受ける、攻めるのどれかを決め、その手を盤で指す。やさしい5手詰も、3段階のむずかしさから選んで解ける。問題は `tools/find-tsume.mjs` で作った。
「中盤の練習」では、自分の対局の盤で、有利か不利か、今すること、指す手を順に考える。結果は記録に残さない。

「過去の対局」では、終わった対局の振り返りと、戦法の練習で指した手を見返せる。

言葉の意味は [GLOSSARY.md](GLOSSARY.md)、設計は [docs/superpowers/specs](docs/superpowers/specs) にある。
端末でエンジンが動くかは `check.html` で調べられる。

## 開発

公開するときは、js/versions.mjs の先頭に、公開する日時と変えたことを足す。ホームのバージョンと改変履歴に出る。

自動の改良は `claude/` で始まる枝から申し込む。関所（.github/）が調べ、通ったものだけを公開する。
変えてよい所と断る理由は .github/gate/check.mjs にある。リポジトリの変数 `AUTO_PUBLISH` が `on` でなければ、調べるだけで公開しない。

ビルドはない。

```
node --test                                  # 判定のテスト
node tools/serve-noheaders.js . 8081         # http://localhost:8081/ で開く
cd tools && npm install && node run-app-check.js   # Chrome で通しの確認
node tools/run-tactic-sim.mjs bogin open 3   # bogin（棒銀）か migi（右四間飛車）。 戦法の案内どおりに指して決まるか（open / gold / solid）
node tools/run-follow-sim.mjs 2              # 成功の続きの案内どおりに指して、レベル2の相手に勝てるか
node tools/find-tsume.mjs 60                 # やさしい5手詰の問題をさがす
node tools/find-switch-shapes.mjs            # 「続けるか変えるか」の問題の形が条件に合うか。find を付けると、新しい形をさがす
```

### 記録の共有

`server/` は、記録を受け取って別の端末に渡す Cloudflare Worker（データベースは D1）。合言葉は Worker の秘密の設定 `APP_CODE` に英数字16文字以上で登録し、このリポジトリには書かない。改良のために記録を読むだけの入口 `/read` は、合言葉とは別の鍵 `READ_KEY` で開き、書き込みはできない。
入口は `server/entry/`（Cloudflare Pages）で、`js/config.mjs` の `SYNC_URL` がそのアドレス。手元の画面確認では、本物のかわりに手元で動かした受付を使う。

調整する値は `js/config.mjs` にまとめてある。

## 同梱しているもの

- `engine/yaneuraou.k-p.*`: やねうら王の WebAssembly 版（npm `@mizarjp/yaneuraou.k-p` 7.6.3-alpha.0、GPL-3.0）。ライセンスは `engine/LICENSE.md`、ソースは https://github.com/mizar/YaneuraOu/releases/tag/v7.6.3
- `vendor/tsshogi`: tsshogi 2.3.4（MIT）。ライセンスは `vendor/tsshogi/LICENSE`
- `coi-serviceworker.js`: coi-serviceworker v0.1.7（MIT）。ライセンスは `engine/LICENSE-coi-serviceworker.txt`
