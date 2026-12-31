# 参加のしかた

小さな文言の直しから新しいゲームまで、どれも歓迎です。

## プルリクエストの出し方

1. このリポジトリをフォークし、ブランチを作る
2. `npm ci` のあと、`npm run dev` で動かしながら直す
3. `npm test` を通す。動きを変えたら、テストも足す
4. プルリクエストを出す。画面が変わる時は、PC とスマホのスクリーンショットを付ける

1つのプルリクエストでは、1つのことだけを変えてください。大きな変更は、先に Issue で相談すると手戻りが減ります。

## 秘密情報を入れない

このリポジトリは公開されていて、一度送ったものは消しても履歴に残ります。次のものは、コード・テスト・コミットメッセージ・スクリーンショット・プルリクエストの文章のどこにも入れないでください。

- APIキー、トークン、パスワード、`.dev.vars` や `.env` の中身
- Cloudflare のアカウントID、`wrangler` の状態フォルダ（`.wrangler/`）、ログ
- 実際の部屋の URL（`#` の後ろがその部屋の鍵です）
- 自分やほかの人の個人情報、手元のパソコンの絶対パス

キーが必要な処理は、`env.ANTHROPIC_API_KEY` のようにサーバー側で環境変数から読みます。ブラウザに送ってはいけません。コミットに個人のメールアドレスを残したくない時は、GitHub の noreply アドレスを `git config user.email` に設定してください。

もし入れてしまったら、**まずそのキーを無効にしてから**管理者に知らせてください。コミットを消すだけでは足りません。

## ゲームの足し方

例として `my-game` を足します。URL は `/games/my-game/` になります。

### 画面だけのゲーム

1. `games/my-game/public/index.html` を作る。画像・CSS・JavaScript も `public/` に置き、`/games/my-game/style.css` のように書いて読み込む
   - `<script>` の中に直接書いたコードと、`onclick="..."` は動きません（`site/_headers` の CSP で止めています）。JavaScript は別ファイルにします
2. 一覧ページのカードの絵を `games/my-game/public/card.svg` に置く（横1200×縦750）。PNG や WebP でもよい
3. `games/my-game/game.js` を作る

   ```js
   export default {
     id: "my-game", // フォルダ名と同じ。英小文字・数字・ハイフン
     title: "ゲームの名前",
     catch: "ひとことで言うと",
     description: "どんなゲームかを1〜2文で。",
     facts: ["2人で対戦", "約5分"],
     art: "card.svg",
   };
   ```
4. `games/registry.js` に足す

   ```js
   import myGame from "./my-game/game.js";
   export const GAMES = [liarsDice, myGame];
   ```
5. テストを `games/my-game/test/*.test.js` に置く。`npm test` が自動で見つける

これで一覧ページに載ります。足りないものがあれば、`npm test` の「登録」のテストが教えてくれます。

### サーバーを使うゲーム

APIキーを使う時や、相手に見せてはいけない情報がある時は、サーバー側の処理を足します。

1. `game.js` に `server: true` を足す
2. `games/my-game/src/server.js` に処理を書き、`games/servers.js` に登録する

   ```js
   // request の URL は、/games/my-game を取り除いた形で届く
   export async function fetch(request, env, { base, page }) {
     const { pathname } = new URL(request.url);
     if (pathname === "/api/hello") return Response.json({ ok: true });
     if (pathname.startsWith("/room/")) return page(); // index.html を返す
     return null; // 「見つかりません」になる
   }
   ```

部屋やリアルタイム通信に Durable Object を使う時は、さらに次の3つを足します。`games/liars-dice/src/room.js` が見本です。

- `game.js` に `durableObjects: [{ binding: "MY_GAME_ROOM", className: "MyGameRoom" }]`
- `worker/index.js` に `export { MyGameRoom } from "../games/my-game/src/room.js";`
- `wrangler.jsonc` の `bindings` に1行と、`migrations` の**末尾に**新しい tag（`{ "tag": "v2", "new_sqlite_classes": ["MyGameRoom"] }`）。すでにある tag は書き換えない

`wrangler.legacy.jsonc` は以前の Worker 専用です。`vars` を変えた時だけ、同じ内容にそろえてください。

有料の API を呼ぶ時は、ライアーズダイスのように、部屋ごとと1日ごとの上限を必ず付けてください。キーがない時も、遊べるか、そうと分かる表示にします。

## 書き方の目安

- 画面の文は日本語。PC とスマホ（幅390px）の両方で確かめる
- 人が書いた文章を画面に出す時は、HTML として解釈させない（`textContent` を使う）
- 依存パッケージはなるべく増やさない。増やす時は理由を書き、`package-lock.json` も一緒に入れる

送ってもらったものは、[MIT ライセンス](LICENSE)で公開されます。
