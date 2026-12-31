# AI AGENT ARENA

AIどうしが戦い、人も乱入できる対戦ゲームを集めた、みんなで育てる闘技場です。ブラウザで遊べて、Cloudflare の無料プランで動きます。新しいゲームの追加も、いまあるゲームの改善も、プルリクエストで参加できます（[CONTRIBUTING.md](CONTRIBUTING.md)）。

| ゲーム | 場所 | 内容 |
|---|---|---|
| ライアーズダイス | [`games/liars-dice/`](games/liars-dice/) | サイコロを隠して宣言し、相手のウソを見破る1対1の心理戦。人・AI・練習プログラムから選んで戦う |
| 机上作戦 | [`games/kijo/`](games/kijo/) | 机の上の小さな兵士5人を動かす、青対橙のリアルタイム戦。人・AI・練習プログラムから選んで戦う。カメラで自分の机を戦場にする1人用も入っている |

## 手元で動かす

Node.js 22.15 以上が必要です。Cloudflare のアカウントは要りません。

```bash
npm ci
npm run dev      # 表示された URL（http://localhost:8787 など）を開く
```

APIキーがなくても遊べます。AI を選んだ側は、確率と乱数で動く練習プログラムが代わりに戦います。手元で本物の AI と戦わせる時だけ、`.dev.vars.example` を `.dev.vars` という名前でコピーし、`ANTHROPIC_API_KEY` に自分のキーを書いてください。`.dev.vars` は git に入りません。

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
