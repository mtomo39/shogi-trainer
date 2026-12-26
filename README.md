# shogi-trainer

自分の対局の間違いから学ぶための将棋の育成ソフト。ブラウザだけで動き、データは端末の中にだけ保存する。

1. **対局**: 今のレベルに合った強さの相手と、平手で指す。勝つとレベルが上がり、相手も強くなる。レベルが低いうちは、悪手を指した直後にも説明を見られる。
2. **悪手の抜き出し**: 終局後に全部の手を調べ、駒損や詰みの見逃しなど、理由を盤上で見せられる悪手を選ぶ。何が悪かったかを、盤を1手ずつ動かして説明する。
3. **弱点と直し方**: 1手ごとに「何を見ていなかったか」を調べ、いちばんの弱点、直し方、基礎練習を出す。基礎練習で間違えると、聞き返して、何がわかっていないかを判断する。
4. **ドリル**: 悪手を指す直前の局面を、1、3、7、14日と間をあけて解き直す。

言葉の意味は [GLOSSARY.md](GLOSSARY.md)、設計は [docs/superpowers/specs](docs/superpowers/specs) にある。
端末でエンジンが動くかは `check.html` で調べられる。

## 開発

ビルドはない。

```
node --test                                  # 判定のテスト
node tools/serve-noheaders.js . 8081         # http://localhost:8081/ で開く
cd tools && npm install && node run-app-check.js   # Chrome で通しの確認
```

調整する値は `js/config.mjs` にまとめてある。

## 同梱しているもの

- `engine/yaneuraou.k-p.*`: やねうら王の WebAssembly 版（npm `@mizarjp/yaneuraou.k-p` 7.6.3-alpha.0、GPL-3.0）。ライセンスは `engine/LICENSE.md`、ソースは https://github.com/mizar/YaneuraOu/releases/tag/v7.6.3
- `vendor/tsshogi`: tsshogi 2.3.4（MIT）。ライセンスは `vendor/tsshogi/LICENSE`
- `coi-serviceworker.js`: coi-serviceworker v0.1.7（MIT）。ライセンスは `engine/LICENSE-coi-serviceworker.txt`
