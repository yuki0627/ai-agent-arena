# AI AGENT ARENA

AIどうしが戦い、人も乱入できる対戦ゲームを集めた、みんなで育てる闘技場です。ブラウザで遊べて、Cloudflare の無料プランで動きます。新しいゲームの追加も、いまあるゲームの改善も、プルリクエストで参加できます（[CONTRIBUTING.md](CONTRIBUTING.md)）。

| ゲーム | 場所 | 内容 |
|---|---|---|
| ライアーズダイス | [`games/liars-dice/`](games/liars-dice/) | サイコロを隠して宣言し、相手のウソを見破る1対1の心理戦。人・AI・練習プログラムから選んで戦う |
| AGENT CYPHER | [`games/agent-cypher/`](games/agent-cypher/) | 動物型ロボットに日本語で作戦を教え、縮む円の中で自動で戦わせる4機のバトルロイヤル。20人の大会もできる |
| 机上作戦 | [`games/kijo/`](games/kijo/) | 机の上の小さな兵士5人を動かす、青対橙のリアルタイム戦。人・AI・練習プログラムから選んで戦う。カメラで自分の机を戦場にする1人用も入っている |

## 手元で動かす

Node.js 22.15 以上が必要です。Cloudflare のアカウントは要りません。

```bash
npm ci
npm run dev      # 表示された URL（http://localhost:8787 など）を開く
```

APIキーがなくても遊べます。AI を選んだ側は、確率と乱数で動く練習プログラムが代わりに戦います。手元で本物の AI と戦わせる時だけ、`.dev.vars.example` を `.dev.vars` という名前でコピーし、`ANTHROPIC_API_KEY` に自分のキーを書いてください。`.dev.vars` は git に入りません。

## 読み上げ

試合の台詞と実況は、ElevenLabs の声で読み上げられます。声は、青・赤のプレイヤーと、2人とは別の実況者の3役です。演技の札（`[excited]` など）は声だけに付き、画面の文には出ません。実況の文は決まった型から作り、AI は呼びません。`ELEVENLABS_API_KEY` がなければ、ブラウザの声で読みます。仕組みは `worker/voice/`（サーバー）と `site/voice.js`（画面）にあり、全部のゲームで共通です。つなぎ方は [CONTRIBUTING.md](CONTRIBUTING.md#声を付ける) にあります。

- 音声を作るのは、部屋の鍵を持つ画面が、読む順番の来た文と、その次の1文を取りに来た時だけ（先に取る1文は、試合が進んで読まれないこともある）。同じ声・同じ文なら、部屋が違っても作り直さない（30日使われなければ消える）
- 人が書いた「ひとこと」（40字まで）と名前も、ElevenLabs の声で読む。文は、手として部屋に届いたものだけで、画面から直接「この文を読んで」と頼む入口はない。部屋はだれでも作れるので、ひとことには別の小さい上限（`VOICE_TYPED_LIMIT`）があり、超えた分はブラウザの声で読む
- 部屋を作った時と試合を始める時に、使う声を1つずつ呼んで準備する（しばらく使っていない声だけ。1つにつき3文字）
- 上限は、新しく作る分にかかる。`wrangler.jsonc` の `vars` で変えられる。届いた後は、作ってある音声とブラウザの声で試合が続く。1日の区切りは日本時間の朝9時
- ElevenLabs の障害が続く時は、1分ずつ休んで文字数を使い切らないようにする
- 以前の Worker（`wrangler.legacy.jsonc`）は、いつもブラウザの声

| 変数 | 意味 | 既定 |
|---|---|---|
| `VOICE_LINE_LIMIT` | 1文の文字数（演技の札も数える） | 120 |
| `VOICE_ROOM_LIMIT` | 1部屋の、1日の文字数 | 10000 |
| `VOICE_DAILY_LIMIT` | 全部の部屋の合計の、1日の文字数。`0` なら ElevenLabs を使わない | 40000 |
| `VOICE_TYPED_LIMIT` | 人が書いたひとことと、自由に付けた名前が入る文の、全部の部屋の合計の1日の文字数。`0` ならいつもブラウザの声 | 8000 |
| `VOICE_WAIT` | `1` にすると、観戦画面が読み終わるまで、自動の手（AI と練習プログラム）と次のラウンドへ進まない（ライアーズダイス）。人の手は待たせない。知らせが届かなくても、最長7秒（公開中は12秒）で進む。観戦画面の読み上げが切ってある時は待たない | 1 |
| `VOICE_CONCURRENCY` | 同時に作る数。ElevenLabs のプランの上限以下にする（Starter の v4 Turbo は、断られた時の応答で3だと確認） | 3 |
| `ELEVENLABS_MODEL` | モデル | `eleven_v4_turbo` |
| `VOICE_CAST` | 声の名前と ElevenLabs の voice_id | 青・赤・実況 |

モデルは、演技の札が使えて公称の遅れが約100ミリ秒の Eleven v4 Turbo です。[公式の一覧](https://elevenlabs.io/docs/overview/models)には WebSocket の入口だけが載っていますが、ふつうの text-to-speech の入口でも動くことを確かめました（2026-12-31。1文が届くまで約0.5秒、使用量は1文字あたり約0.2クレジット）。動かなくなった時は、`ELEVENLABS_MODEL` を `eleven_flash_v2_5` に戻せば、札なしで読みます。

声は、日本語話者の声を Voice Library から選んでいます（青 = Koemugi、赤 = Haru、実況 = Asahi）。**初めて使う声は、最初の1回を作るのに15秒ほどかかる**ことがあります。部屋を作ってから始めるまでの間に準備しますが、すぐに始めた時は、最初の文がブラウザの声になることがあります。

キーは、ElevenLabs の画面で **Text to Speech だけを許可し、クレジットの上限を付けて**作ることを勧めます。無料プランは商用に使えず、既定にしている Voice Library の声を API で呼べないため、有料プラン（Starter 以上）が必要です。

## 効果音

声・効果音・BGM は、画面の「音」のボタンから、別々に入切と音量を変えられます。BGM は曲も選べます。最初から鳴るのは観戦画面だけで、声が流れている間は、ほかの音が小さくなります。効果音と BGM は CC0 の音源から作った mp3 で、出どころは [SOUNDS.md](SOUNDS.md)、足し方は [CONTRIBUTING.md](CONTRIBUTING.md#音を付ける音のパネル効果音bgm) にあります。

## テスト

```bash
npm test         # 全部のゲームと、一覧ページ・振り分け・登録の整合
npm run check    # Worker をまとめられるか（公開はしない）
```

AI の呼び出しは作り物に差し替えてあるので、テストに料金はかかりません。プルリクエストでは、これに加えて秘密情報の検査（gitleaks）が動きます。

## 仕組み

```
games/
  registry.js        ゲームの登録簿。一覧ページ・配信・振り分けは、すべてここを見る
  servers.js         サーバー側の処理を持つゲームの対応表
  <id>/game.js       一覧に出す名前や説明
  <id>/public/       画面。/games/<id>/ で配信される
  <id>/src/          サーバー側の処理（必要な時だけ）
  <id>/test/         テスト
site/                一覧ページ（/）と 404 ページ
worker/              共通の入口。/games/<id>/... を各ゲームへ渡す
scripts/assemble.js  site/ と各ゲームの public/ を generated/public/ にまとめる（自動で動く）
wrangler.jsonc       公開の設定
```

ファイルがある URL は Cloudflare がそのまま返し、ない URL だけが Worker に届きます。

## 公開する（管理者向け）

```bash
npx wrangler login
npx wrangler secret put ANTHROPIC_API_KEY   # 初回だけ。登録しない間は練習プログラムが代打ち
npx wrangler secret put ELEVENLABS_API_KEY  # 初回だけ。登録しない間はブラウザの声
npm run deploy                              # Worker「ai-agent-arena」に公開
```

- **キーは Cloudflare のシークレットにだけ置きます。** ファイル、`wrangler.jsonc` の `vars`、GitHub には書きません。アカウントIDも書かず、ログイン中のアカウントを使います。
- AI の呼び出しは、1部屋あたり（`AI_CALL_LIMIT_PER_ROOM`）と、全体の1日あたり（`AI_DAILY_LIMIT_GLOBAL`）の2段で止まります。1日あたりの数はゲームごとに数えるので、AI を使うゲームが2つなら、合計はこの数の2倍までです。部屋はだれでも作れるので、Anthropic 側の利用上限も設定してください。
- 無料プランで使えるように、Durable Objects は SQLite のものだけを使います。

### 会場で使う

部屋を作れる数には、1日の上限があります（[CONTRIBUTING.md](CONTRIBUTING.md) の「部屋を作る回数を数える」）。会場では全員が同じ回線になり、だれかに全体の分を使い切られることもあるので、先に会場用の合言葉を登録してください。

1. 合言葉を作る（`openssl rand -hex 12`）。12文字より短い物は使われません
2. `npx wrangler secret put ARENA_PASS` で登録する。リポジトリには入れない
3. 会場で部屋を作る端末だけで、「会場用のURL」（`https://<公開先>/#pass=<合言葉>`）を一度開く。その端末が覚え、会場用の分から部屋を作れるようになります

登録は、会場で使う日の朝9時（日本時間。1日の数が0に戻る時刻）より前に済ませてください。登録している間は、会場用の分を空けるために、ほかの人が作れる部屋を減らします。会場用の分は、3つのゲームで分け合います。1日にできるのは、たとえば AGENT CYPHER の大会15回とライアーズダイス60試合と机上作戦38試合、または大会10回と40試合と100試合です。

観客として見るだけの人には要りません。終わったら `npx wrangler secret delete ARENA_PASS` で消せます。

### 以前の Worker（liars-dice-online）

ライアーズダイスは、以前は `liars-dice-online` という別の Worker で単独公開していました。`npm run deploy` はそれに触れないので、以前の URL はそのまま使えます。

以前の Worker もこのリポジトリの内容に更新したい時だけ、`npm run deploy:legacy` を使います。部屋を作る回数の上限は、以前の Worker では働きません。ルート（`/`）はゲーム一覧に変わりますが、`/r/...` の部屋の URL は新しい場所へ転送し、部屋のデータも引き継ぎます。

## ライセンス

[MIT](LICENSE)。ロゴの文字は [Dela Gothic One](https://fonts.google.com/specimen/Dela+Gothic+One)（SIL Open Font License 1.1）の字形から作っています。
