# 机上作戦

机の上の小さな兵士5人を動かし、敵の5人と撃ち合うゲーム。遊び方は2つある。

- **2人対戦**（`/games/kijo/`）: 観戦・青・橙の3つの URL を配って、別々の端末で遊ぶ。それぞれの側を「人」「AI（作戦文を書いて任せる）」「練習プログラム」から選べる
- **1人用**（`/games/kijo/solo/`）: カメラで映した自分の机を戦場にする。カメラがなくても「見本の机」で遊べる。映像は端末の中だけで処理し、どこにも送らない

## ルール

| | |
|---|---|
| 勝ち | 敵の5人を全員倒す。2分たったら、残った人数、次に残った体力の合計が多い方の勝ち |
| 動かす | 自分の兵士を引っぱって離す。押して選んでから、行き先を押してもよい |
| 撃つ | 敵が見えれば、兵士が自分で撃つ。物の陰に入ると当たりにくくなり、近いほど当たりやすい |
| 狙い撃つ | 敵を押すと輪が閉じ始める。閉じた瞬間にもう一度押すと体力を2減らす。次に使えるのは8秒後 |
| 道具 | 手榴弾3個、煙幕2個、土のう3個。PC では 1・2・3 のキーでも選べる。やめる時は Esc か右クリック |

両軍とも同じ人数・同じ道具で始まる。数字はすべて [`public/shared/rules.js`](public/shared/rules.js) にある。

AI に任せる側では、日本語の作戦文を、試合の前に1回だけ Claude が「構え」と「〜の時に〜する」の一覧に変える。試合中は API を呼ばず、その一覧に従って動く。変えた結果は、書いた本人の画面にだけ出る。

## 実況

試合の始まり、道具、倒れた兵士、逆転、残りひとり、残り時間、決着を、短い文で読み上げる。最初から鳴るのは観戦の画面だけで、「読み上げ」のボタンでどの画面でも変えられる。

- 文はサーバーが決めて配る。続けて起きた時は、大事な方だけを読む。文も言い方も、両方の画面に出ていることだけから決める。試合中に AI は呼ばない
- 声は、共通の読み上げの部品（`/voice.js` と `worker/voice/`）が ElevenLabs で作る。キーがない時・上限に届いた時・遅い時は、その文だけブラウザの声で読む
- 画面が送るのは文の番号（`3-die-blue-2` など）だけ。`src/commentary.js` の `lineOf()` が、番号から同じ文を組み立て直す
- 名前と数字を入れないので、文は全部で55種類・881字。観戦の画面が開いた時に、まだ無い声を1つずつ作っておく。作った声は全部の部屋で使い回すので、2つ目の部屋からは文字数を使わない。文を直すと、直した文だけ作り直しになる

## 効果音

銃声・着弾・狙い撃ち・手榴弾・煙幕・土のう・足音・倒れる音・秒読み・残り時間・決着などを、場面ごとに鳴らす。最初から鳴るのは観戦の画面だけで、「効果音 ON／OFF」でどの画面でも変えられる。

- いまは全部、ブラウザの中で合成している。どんな音がほしいかは `sfx.json` に書いてあり、音源を入れる時はこの一覧に合わせる
- うるさくならないように、音ごとに最短の間隔と同時に鳴る数を決めている（`public/sounds.js` の `MIX`）。撃ち合いが激しいほど銃声1発を小さくし、実況を読んでいる間は効果音を全体に下げる

## どこを直すか

| 直したいこと | 場所 |
|---|---|
| 強さ、道具の数、試合の長さ | `public/shared/rules.js` |
| 作戦で使える条件と行動、作戦文の見本 | `public/shared/plan.js`（実際の動きは `commander.js`） |
| 撃ち合い、手榴弾、土のうの計算 | `public/shared/battle.js` |
| 隠れる場所、道の探し方 | `public/shared/battlefield.js` |
| 始める前の説明 | `public/guide.js` |
| 画面の配色と配置 | `public/style.css` |
| 実況の文と、読む順番 | `src/commentary.js` |
| 効果音の大きさ、間隔、合成音 | `public/sounds.js` |
| 試合中の数字とボタン | `public/hud.js` |
| 指・マウス・キーの操作 | `public/control.js` |
| 兵士、煙、爆発の見た目 | `public/stage.js`、`public/solo/kijo/fx.js`、`soldier.js` |
| 部屋、進行、配信 | `src/room.js` |
| Claude への頼み方 | `src/ai.js` |

画面のファイルはビルドせず、書いたまま配信する。`public/shared/` は、ブラウザとサーバーの両方が読む。

ルールの数字を変えたら、勝率が青と橙のどちらかに偏っていないかを確かめる。最後の引数で組み合わせを絞れる。

```bash
node games/kijo/tools/simulate.mjs 100
node games/kijo/tools/simulate.mjs 200 "守り 対 守り"
```

動かし方とテストは、リポジトリの [README](../../README.md) を参照。

## 知っておくこと

- **計算は部屋（Durable Object）だけが行う。** 1秒に20回進め、10回配る。画面は届いた場面の間をつないで描き、操作は「お願い」として送る。だから端末どうしで結果が食い違わない。
- **試合の途中でサーバーが入れ替わると、その試合は中断になる。** 途中の場面は保存していない。準備の画面に戻り、もう一度始められる。
- **部屋の鍵は URL の `#` の後ろにある。** API は `Authorization` ヘッダー、WebSocket はサブプロトコルで送り、`?` には載せない。
- **作戦文と変換結果は、相手にも観戦画面にも送らない。** 境目は `src/room.js` の `viewOf`。部屋を作る画面で相手の作戦文を書いた人は、その内容を知っていることになる。相手が後から書き直せば、見えなくなる。
- **AI の呼び出しには上限がある。** 部屋ごとに20回（`AI_CALL_LIMIT_PER_ROOM` がそれより小さければ、そちら）、全部の部屋の合計で1日ごとに `AI_DAILY_LIMIT_GLOBAL` 回。上限に届いた時、キーが無い時、呼び出しに失敗した時は、言葉の一致で作戦を読み取り、本人の画面にそう出す。1日の数はライアーズダイスとは別に数える。
- **AI の一時的な失敗では、自動で頼み直さない。** 言葉の一致で読み取った作戦のまま始められる。頼み直したい時は、本人が「もう一度AIに頼む」を押す。
- **だれも画面を開いていない試合は、20秒で中断する。** 見ている人がいないまま、サーバーの無料枠を使い続けないため。
- **手榴弾は味方にも当たる。**
- カメラ・WebAssembly・Worker のための CSP の緩和は、`site/_headers` で `/games/kijo/solo/` だけに付けている。

## 元のソースから作り直す

`desk.jpg` などの素材は、作り終えた物が入っている。変えたい時だけ、`tools/` を使う。

| 道具 | 作る物 | 必要な物 |
|---|---|---|
| `desk.py`（`parts.py` を読む） | 見本の机の絵と奥行き | Blender（`bpy`） |
| `q.py` | 奥行きを推定するモデルの重みを小さくした物（`depth0.bin`、`depth1.bin`） | Python、`onnx`、Depth Anything V2 Small の ONNX ファイル |
| `soldier.py` | `soldier.bin`、`soldier.webp` | Blender（`bpy`）、Rocketbox の兵士 |
| `make-field.mjs` | 2人対戦の地形 `public/shared/desk.js`（`public/solo/desk.bin` から作る） | Node.js |

`make-field.mjs` のほかは、元の作者の環境で使われた物を、手元のパスだけ除いてそのまま入れている。

## 作者と出典

1人用の元のゲームは、このリポジトリを作った人とは別の作者の作品。作者の表記は、本人に確認して追記する。1人用はその移設で、2人対戦は、元のゲームの兵士・煙・音・地形の処理を使って作り足した。

| 素材 | 使っている所 | ライセンス |
|---|---|---|
| [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) | 兵士の形・動き・模様 | MIT |
| [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2) | カメラ映像の奥行きの推定（1人用） | Apache-2.0 |
| [onnxruntime-web](https://github.com/microsoft/onnxruntime) 1.31.1 | 上のモデルを動かす | MIT |
| [three.js](https://github.com/mrdoob/three.js) r170 | 3D の描画 | MIT（`public/vendor/three.LICENSE.txt`） |
| [Dela Gothic One](https://fonts.google.com/specimen/Dela+Gothic+One) | 見出しの文字 | SIL OFL 1.1 |
| [Zen Kaku Gothic New](https://fonts.google.com/specimen/Zen+Kaku+Gothic+New) | 1人用の本文の文字 | SIL OFL 1.1 |

1人用の素材のライセンスの全文は `public/solo/LICENSES.txt` にある。2人対戦の画面の文字は Google Fonts から読み込む。

見本の机は写真ではなく、`tools/desk.py` が Blender で描いた絵。一覧に出る `public/card.jpg` は、このゲームの画面を撮ったもの。効果音はブラウザの中で作っている。
