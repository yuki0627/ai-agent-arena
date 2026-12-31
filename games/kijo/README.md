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

AI に任せる側では、日本語の作戦文を、試合の前に1回だけ Claude が「構え」と「〜の時に〜する」の一覧に変える。試合中は API を呼ばず、その一覧に従って動く。変えた結果は、試合が終わるまで、書いた本人の画面にだけ出る。

結果の画面では、勝負を分けたことを1文で伝え（`public/shared/review.js`。数えた事実だけから選ぶ）、倒れた順番と、両軍の作戦のまとめ・実際に動いた決まりを見せる。一度も動かなかった決まりは、再戦で使えるよう、相手には見せない。作戦文そのものは、最後まで相手に見せない。試合中に「作戦発動」と出るのは観戦の画面だけで、行動の名前だけを送る。

戦場は「夜の机」「朝の食卓」「工作台」の3つ。部屋を作る時か準備の画面で選ぶ。「順番に」なら、試合ごとに替わる。どれも遊べる広さは同じで、隠れる所の並びが違う（`public/shared/desks.js`）。

## 見せ方

- **観戦の画面**は、試合より2秒遅らせて流す。だれがいつ倒れるかを先に知ってから、倒れる少し前にカメラを向け、倒れる瞬間を全部映す（`public/reel.js`）。手榴弾の落ちる所と残りひとりにも寄り、何も起きていない間は、全体と、いちばん近い敵同士とを交互に映す。**対戦する人の画面**は、操作しやすいよう視点を動かさない（`public/director.js`）
- **決着**は、最後の1人が倒れる所をゆっくり → 別の向きからもう一度 → 勝った兵士が高い所に旗を立てる → 結果の紙、の順（`public/finale.js`）。時間切れの時は、勝ち名乗りから始める。画面を押すと結果まで飛ばせる
- 端末の「視差効果を減らす」が有効な時は、画面の揺れ・カメラの動き・再生を止める
- 重い端末では、描く細かさを自動で下げて動きを保つ（`public/stage.js` の `pace`）

## 実況

試合の始まり、道具、狙い撃ちの命中、倒れた兵士、逆転、大差、残りひとり、残り時間、決着を、短い文で読み上げ、字幕にも出す。8秒ほど読む文がなければ、人数と残り時間から戦況を読む。最初から鳴るのは観戦の画面だけで、「読み上げ」のボタンでどの画面でも変えられる。

- 文はサーバーが決めて配る。続けて起きた時は、大事な方だけを読む。文も言い方も、両方の画面に出ていることだけから決める。狙い撃ちは、撃って当たった後にだけ読む。試合中に AI は呼ばない
- 声は、共通の読み上げの部品（`/voice.js` と `worker/voice/`）が ElevenLabs で作る。キーがない時・上限に届いた時・遅い時は、その文だけブラウザの声で読む
- 画面が送るのは文の番号（`3-die-blue-2` など）だけ。`src/commentary.js` の `lineOf()` が、番号から同じ文を組み立て直す
- どの文にも、声だけに付く演技の札（`tone: "excited"`）を付ける。声の準備は、部屋を作った時と試合を始める時に済ませる
- 入るのは兵士の番号と場所の名前だけで、人の名前は入れない。文は全部で279種類・4,369字（演技の札を除く。上限は300種類・6,000字とテストで決めている）。観戦の画面が開いた時に、まだ無い声を1つずつ作っておく。作った声は全部の部屋で使い回すので、2つ目の部屋からは文字数を使わない。文を直すと、直した文だけ作り直しになる

## 効果音

銃声・着弾・狙い撃ち・手榴弾・煙幕・土のう・足音・倒れる音・秒読み・残り時間・決着などを、場面ごとに鳴らす。最初から鳴るのは観戦の画面だけで、「音」のボタンで、実況・効果音・BGM の入切と音量を変えられる。鳴らすのは共通の部品（`/sound.js`）で、実況を読んでいる間は自動で小さくなる。BGM は、準備・試合・残りひとり・勝ち名乗りで大きさを変え、決着の瞬間は消す（`public/room.js`）。

- 音は `public/sfx/` に46個（約352KB）。説明と大きさの一覧が `sfx.json` にある
- 音は `tools/make-sounds.mjs` が作る。Kenney の CC0 の効果音を ffmpeg で切り出し、計算で作った合成音と重ねる。場面ごとの大きさを測り、撃ち合い、命中、倒れる、爆発・決着の順に大きくなるように、`sfx.json` の `volume` を書き直す。だから `volume` は手で直さず、スクリプトの中の目標の大きさを直す
- 銃声・着弾・命中・足音などは2〜4種類を順番に使い、高さも少し揺らす
- うるさくならないように、音ごとに最短の間隔と同時に鳴る数を決めている（`public/sounds.js` の `MIX`）。撃ち合いが激しいほど、銃声1発を小さくする
- どの音源を使ったかは、`sfx.json` の `source` にある。これも `tools/make-sounds.mjs` が書く
- 画面の左右の位置に合わせて、左右の音量も変える

作り直す時は、下の「作者と出典」の音源を1つのフォルダに `impact-sounds`・`sci-fi-sounds`・`casino-audio` の名前で展開し、そのフォルダを渡す。

```bash
node games/kijo/tools/make-sounds.mjs <音源のフォルダ>
```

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
| 効果音を鳴らす間隔、同時に鳴る数 | `public/sounds.js` |
| 効果音の作り方と大きさ | `tools/make-sounds.mjs` |
| 試合中の数字とボタン | `public/hud.js` |
| 指・マウス・キーの操作 | `public/control.js` |
| カメラの動き、決着の場面 | `public/director.js`、`public/finale.js` |
| 結果の画面、負けた理由の選び方 | `public/result.js`、`public/shared/review.js` |
| 机と置いてある物、焼き込む光 | `tools/desk3d.py` と `tools/desks/`（作り直しが要る）、`public/table.js` |
| 戦場の名前、置いてある物の呼び名、戦場ごとの明るさ | `public/shared/desks.js` |
| 兵士の色、土のう | `public/toy.js` |
| 兵士の背中の荷物と銃 | `public/kit.js` |
| 画面のぼけ、にじみ、色合い | `public/lens.js` |
| 兵士の動き、煙、爆発の見た目 | `public/stage.js`、`public/puff.js`、`public/solo/kijo/fx.js`、`soldier.js` |
| 部屋、進行、配信 | `src/room.js` |
| Claude への頼み方 | `src/ai.js` |

画面のファイルはビルドせず、書いたまま配信する。`public/shared/` は、ブラウザとサーバーの両方が読む。

ルールの数字を変えたら、勝率が青と橙のどちらかに偏っていないかを確かめる。最後の引数で組み合わせを絞れる。

```bash
node games/kijo/tools/simulate.mjs 100
node games/kijo/tools/simulate.mjs 200 "守り 対 守り"
node games/kijo/tools/simulate.mjs 200 同じ breakfast    # 戦場を選ぶ（night・breakfast・workshop）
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
| `desk3d.py` | 2人対戦の机 `public/table/` と、その地形 `public/shared/desk.js` | Blender 5.2、ffmpeg |
| `make-sounds.mjs` | 2人対戦の効果音 `public/sfx/` | Node.js、ffmpeg、Kenney の音源 |

2人対戦の机は、形・焼き込んだ光・地形を同じ1回の実行から書き出すので、見た目と当たり判定がずれない。後ろに `draft` を付けると、粗く速く作れる。

```bash
blender -b -P games/kijo/tools/desk3d.py -- games/kijo/tools/art
```

朝の食卓と工作台の作り方（引数）は、`desk3d.py` の先頭に書いてある。

`desk3d.py`・`desks/`・`make-sounds.mjs` のほかは、元の作者の環境で使われた物を、手元のパスだけ除いてそのまま入れている。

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

見本の机は写真ではなく、`tools/desk.py` が Blender で描いた絵。2人対戦の机は、`tools/desk3d.py` が形を作り、Blender で光を焼き込んだもの。本の表紙・ノートの落書き・ティッシュ箱の柄・木目（`tools/art/`）、窓の夜景（`public/table/night.jpg`）、入口と一覧の絵（`public/hero.jpg`、スマホ用の `public/hero-tall.jpg`、`public/card.jpg`）は、このゲームのために OpenAI の画像生成（Codex に内蔵のもの）で作った。朝の食卓と工作台の絵（窓の外、工具の壁、シリアルの箱、牛乳パック、ジャムのラベル、合板）も同じ。実在の作品・人物・商品は元にしていない。布の格子・木目・オレンジの断面・カッターマットは、`tools/desks/` の中の計算で描いている。背中の荷物と銃、煙の形は、画面のプログラムがその場で作る。

2人対戦の効果音は、[Kenney](https://kenney.nl) が作った CC0 の効果音と、このゲームのために計算で作った合成音でできている。使った物は次の3つ。

- [Impact Sounds](https://kenney.nl/assets/impact-sounds): 着弾、命中、倒れる、土のう、足音、鐘、ピンを抜く音、煙幕の缶、爆発の破片、狙い撃ちが当たった時の一打、決着の一打
- [Sci-fi Sounds](https://kenney.nl/assets/sci-fi-sounds): 爆発、煙幕、決着の一打、勝ち名乗りの前の盛り上げ
- [Casino Audio](https://kenney.nl/assets/casino-audio): 作戦の決まりが動いた時の、紙の音

合成音だけでできているのは、銃声、狙い撃ちの銃声、照準の輪、秒読み、開始、残りひとりなどの合図、残り10秒の時計、狙い撃ちの準備完了、手榴弾の警告、心臓、勝ち・負け・引き分け、操作の音。ほかの音にも、低い音や風切り音を合成して重ねた物がある。1人用の効果音は、ブラウザの中で作っている。
