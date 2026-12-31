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

### 声を付ける

試合の台詞を ElevenLabs の声で読む、共通の部品があります。キーがない時・上限に届いた時・遅い時は、自動でブラウザの声に切り替わります。つなぐ所は3つです。

1. **部屋（Durable Object）が、読む文を自分の状態から組み立てる。** 画面に送る状態に `lines: [{ id, voice, text }]` を入れる。`voice` は `blue`・`red`・`host`（実況者）で、`wrangler.jsonc` の `VOICE_CAST` で足せる。文は、ふつうの漢字まじりで書く。数字と短い言葉は読み間違えることがあるので、必ず一度作って確かめる（書き方の向き不向きは、声ごとに違う。いまの赤の声は「4の目」を「しのめ」と読むので、宣言は「よんが、さんこ。」とひらがなで書いている）。`tone: "excited"` のように英語1語を足すと、演技の札 `[excited]` が声だけに付く。画面には `text` だけを出せばよい。数字を言う文に付けると聞き取りにくくなり、長い札は同じ言葉を2回読むことがあった
2. **部屋に、音声を返す道を1つ足す。** 部屋の鍵を確かめた後、届いた `id` の文を、部屋の状態からもう一度組み立てて渡す

   ```js
   import { voiceResponse, warmVoices } from "../../../worker/voice/index.js";
   // GET /api/rooms/<部屋>/voice/<id>
   const line = linesOf(this.room).find((x) => x.id === id);
   if (!line) return failure(404, "no_line", "この文はありません");
   return voiceResponse(this.env, { game: "my-game", room: this.room.id, line });

   // 部屋を作った時と、試合を始める時。使う声を先に準備する（初めての声は、最初の1回に10秒以上かかり、重ねて頼むと断られる）
   this.ctx.waitUntil(warmVoices(this.env, ["blue", "red", "host"]));
   ```
3. **画面で鳴らす。** `voice.el`（入切のボタンと音量）を画面に置き、新しい場面になるたびに `play` を呼ぶ

   ```js
   import { createVoice } from "/voice.js";
   const voice = createVoice({
     audience: role === "spectator", // 会場で重ならないよう、最初から鳴るのは観戦画面だけ
     get: (line, signal) => fetch(`${BASE}/api/rooms/${roomId}/voice/${line.id}`, { signal, headers }),
   });
   voice.play(state.lines); // 前の場面で読み残した文は捨てて、最新の場面へ進む
   ```

   結果の表示を声に合わせる時は `voice.play(lines, { cut, onstart })` を使う。`onstart(line)` は、その文の声が出始めた時に呼ばれる。`cut: true` は、いまの声を止めて割り込む。声を出せない時は `false` が返るので、待たずに結果を出す。読まれずに捨てられる文もあるので、`onstart` を待つ長さには上限を付ける

守ってほしいこと:

- **実況の種類は、乱数でなく文の `id` から選ぶ。** 音声を頼まれるたびに文を組み立て直すので、同じ `id` なら同じ文にする。種類を増やすのは名前も数字も入らない文だけにすると、作った音声を全部の部屋で使い回せる
- **伏せている情報は、文にも、種類の選び方にも使わない。** 言い方が変わるだけで手がかりになる。伏せた情報だけが違う2つの状態で、文が同じになることをテストする（例: `games/liars-dice/test/lines.test.js`）
- **画面から届いた文を `voiceResponse` に渡さない。** だれでも好きな文を読み上げさせられる入口になり、料金がかかります。画面から受け取るのは `id` だけにします
- **人が書いた文を読むのは、ゲームの手として部屋に保存した、短い文だけにする**（ライアーズダイスのひとことは40字まで）。その文には `typed: true` を付ける。全部の部屋の合計で、別の小さい上限で数える。長い文や、手と関係なく何度でも送れる文は、`local: true` を付けて分ける。画面がブラウザの声で読むので、その `id` が届いたら 404 を返す
- 決まった言い回しと、毎回変わるひとことは、別の `id` に分ける。決まった方の音声を使い回せて、試合が速い時に捨てられるのも、ひとことの方になる
- 読む文は、その役割の人に見せてよいものだけにする。相手に隠している手や本音を入れない
- 読む文は ElevenLabs に送られ、作った音声は使い回すためにサーバーに残る（30日使われなければ、1日1回の片付けで消える）。個人情報を入れない
- 画面のコードをテストで読み込む時は、`test/site-modules.js` を import した後に、`await import(...)` で読み込む

ライアーズダイスの `src/lines.js`（文の組み立て）・`src/room.js` の `voice`・`public/room.js` の `speak` が見本です。

### 効果音を付ける

名前を書いて鳴らすだけの、共通の部品があります。声が流れている間は自動で音量が下がり、mp3 がまだない音はブラウザの合成音で鳴ります。

1. **鳴らす音を `games/<id>/sfx.json` に書く。** 名前は英小文字・数字・ハイフン

   ```json
   { "doubt": { "prompt": "Dramatic accusation stinger, deep impact, short", "seconds": 1.4, "scene": "ダウトを言った時", "synth": "hit", "volume": 0.9 } }
   ```

   | 項目 | 意味 |
   |---|---|
   | `prompt` | ElevenLabs に渡す英語の文。動作・場所・雰囲気を書く |
   | `seconds` | 長さ。0.5〜5秒。作る時に1秒40クレジットかかる。1つのゲームの合計は20秒くらいまで |
   | `scene` | 鳴る場面 |
   | `synth` | mp3 がない時の合成音。`tick`・`click`・`shake`・`whoosh`・`hit`・`open`・`win`・`lose`・`rise`・`fanfare`・`alert` |
   | `volume` | 音量。1 が標準（なくてもよい） |
2. **画面で鳴らす。** `sfx.el`（入切のボタンと音量）を画面に置く

   ```js
   import { createSfx } from "/sfx.js";
   const sfx = createSfx({ base: `${BASE}/sfx/`, audience: role === "spectator" }); // 最初から鳴るのは観戦画面だけ
   sfx.play("doubt");
   sfx.play("count", { rate: 1.2, delay: 0.3 }); // 高さを変える・0.3秒後に鳴らす
   sfx.stop(); // 鳴っている音を全部止める
   if (!sfx.chosen()) …; // 手元の画面で、音を出すかを最初に聞く時に使う。答えは、押された時に sfx.turn(true) か sfx.turn(false)
   ```

   画面が一度押されるまでは鳴らない（ブラウザの決まり）。同じ名前を0.09秒以内に続けて呼ぶと、2回目は鳴らない
3. **mp3 を作る（管理者向け）。** `node scripts/make-sfx.js` で、作る音と使うクレジットが出る。`--go` を付けると、ない音と、文か秒数を変えた音だけを作る。キーには Sound Effects の権限が要る

効果音にも、伏せている情報を出さない。相手に見えていない手や出目で、鳴らす音を変えない。出どころのはっきりしない音源をリポジトリに入れない。

## 書き方の目安

- 画面の文は日本語。PC とスマホ（幅390px）の両方で確かめる
- 人が書いた文章を画面に出す時は、HTML として解釈させない（`textContent` を使う）
- 依存パッケージはなるべく増やさない。増やす時は理由を書き、`package-lock.json` も一緒に入れる

送ってもらったものは、[MIT ライセンス](LICENSE)で公開されます。
