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

試合の台詞と実況は、ElevenLabs の声で読み上げられます。声は、青・赤のプレイヤーと、2人とは別の実況者の3役です。実況の文は決まった型から作り、AI は呼びません。`ELEVENLABS_API_KEY` がなければ、ブラウザの声で読みます。仕組みは `worker/voice/`（サーバー）と `site/voice.js`（画面）にあり、全部のゲームで共通です。つなぎ方は [CONTRIBUTING.md](CONTRIBUTING.md#声を付ける) にあります。

- 音声を作るのは、部屋の鍵を持つ画面が、読む順番の来た文と、その次の1文を取りに来た時だけ（先に取る1文は、試合が進んで読まれないこともある）。同じ声・同じ文なら、部屋が違っても作り直さない（30日使われなければ消える）
- 人が自分で書いた「ひとこと」は、いつもブラウザの声で読む。部屋はだれでも作れるので、有料の声で好きな文を読ませる入口にしないため。名前（短い）と AI のひとことは、有料の声で読む
- 上限は、新しく作る分にかかる。`wrangler.jsonc` の `vars` で変えられる。届いた後は、作ってある音声とブラウザの声で試合が続く。1日の区切りは日本時間の朝9時
- ElevenLabs の障害が続く時は、1分ずつ休んで文字数を使い切らないようにする
- 以前の Worker（`wrangler.legacy.jsonc`）は、いつもブラウザの声

| 変数 | 意味 | 既定 |
|---|---|---|
| `VOICE_LINE_LIMIT` | 1文の文字数 | 120 |
| `VOICE_ROOM_LIMIT` | 1部屋の、1日の文字数 | 5000 |
| `VOICE_DAILY_LIMIT` | 全部の部屋の合計の、1日の文字数。`0` なら ElevenLabs を使わない | 40000 |
| `VOICE_CONCURRENCY` | 同時に作る数。ElevenLabs のプランの上限以下にする | 4 |
| `ELEVENLABS_MODEL` | モデル | `eleven_flash_v2_5` |
| `VOICE_CAST` | 声の名前と ElevenLabs の voice_id | 青・赤・実況 |

モデルは、日本語に対応し、公称の遅れが約100ミリ秒と短く、文字単価が Multilingual v2 の半分の Flash v2.5 にしています（2026-12-31 に[公式の一覧](https://elevenlabs.io/docs/overview/models)で確認）。同じ速さの Eleven v4 Turbo は、WebSocket 専用の入口なので使っていません。

声は、日本語話者の声を Voice Library から選んでいます（青 = Masataka、赤 = Ren、実況 = Ryusei）。**初めて使う声は、最初の1回を作るのに15秒ほどかかる**ことがあり（しばらく使わなかった後にも起きるかは確かめていません）、その間の文はブラウザの声になります。イベントの当日は、始める前に観戦画面で練習試合を1つ流してください。

キーは、ElevenLabs の画面で **Text to Speech だけを許可し、クレジットの上限を付けて**作ることを勧めます。無料プランは商用に使えず、既定にしている Voice Library の声を API で呼べないため、有料プラン（Starter 以上）が必要です。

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

### 以前の Worker（liars-dice-online）

ライアーズダイスは、以前は `liars-dice-online` という別の Worker で単独公開していました。`npm run deploy` はそれに触れないので、以前の URL はそのまま使えます。

以前の Worker もこのリポジトリの内容に更新したい時だけ、`npm run deploy:legacy` を使います。ルート（`/`）はゲーム一覧に変わりますが、`/r/...` の部屋の URL は新しい場所へ転送し、部屋のデータも引き継ぎます。

## ライセンス

[MIT](LICENSE)。ロゴの文字は [Dela Gothic One](https://fonts.google.com/specimen/Dela+Gothic+One)（SIL Open Font License 1.1）の字形から作っています。
