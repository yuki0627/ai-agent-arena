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
     // clip: "clip.mp4",  // 試合の映像。public/ に置く。音なし・6〜10秒・1.5MB まで・横1200×縦750
     // watch: "?watch",   // 開くとすぐに見本の試合が始まる場所。あると、入口に「見るだけ」のボタンが出る
     // crowd: { css: "seat.css", theme: "#0c1013" }, // 観客のスマホの見た目（「観客がスマホで参加する」を参照）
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

### 部屋を作る回数を数える

部屋はだれでも作れるので、放っておくと、1人が1日の無料枠（Durable Objects の呼び出し10万回。全部のゲームの合計）を使い切れます。部屋を作る前に、共通の受付で数えてください。

```js
// サーバー（src/server.js）。入力を検査した後、部屋を作る直前に1回
import { takeRoom } from "../../../worker/rooms/index.js";
const full = await takeRoom(env, request, { cost: 500, match: 350 }); // 作ってよければ null
if (full) throw new HttpError(429, full.code, full.message);

// 画面（public/）。部屋を作る通信にだけ付ける
import { passHeader } from "/pass.js";
fetch(`${BASE}/api/rooms`, { method: "POST", headers: { ...passHeader(), "content-type": "application/json" }, body });
```

`cost` は、その部屋が使う Durable Object の呼び出しの見積もりです。1試合を最後まで動かして、「HTTP の要求・WebSocket の接続・画面から届いた文・alarm・ほかの Durable Object への呼び出し」を足し、1つの部屋で遊ぶ試合の数を掛けます（サーバーから画面へ送る分は数えません）。軽いゲームと重いゲームを、同じ物差しで足すための数です。`match` は1試合の分で、会場用の合言葉がある人の部屋は、こちらで数えます（書かなければ `cost` と同じ）。部屋を作った後に設定を重くする時は、増えた分だけを渡します。1試合の分が増えないなら `match: 0` で、会場の人は数えずに通ります。部屋を作る時は、必ず1以上にしてください。

| 上限（`worker/rooms/desk.js` の `LIMITS`） | 1日分 | 使う人 |
|---|---:|---|
| `ROOM_SOURCE_LIMIT` | 5,000 | 1つの接続元。同じ家や会場は1つと数える（IPv6 は /64）。会場用の合言葉を登録している間は 3,300 |
| `ROOM_PUBLIC_LIMIT` | 50,000 | 全員の合計。1つの接続元の10倍。会場用の合言葉を登録している間は 12,000 |
| `ROOM_HALL_LIMIT` | 85,000 | 会場用の合言葉がある人だけ。上の2つとは別に数えるので、使い切られた日でも残る |

変える時は `wrangler.jsonc` の `vars` に書きます。ふつうの分は、会場用の分との合計が97,000（`TOTAL`）を超えないよう自動で絞ります。ただし、ふつうの分がもう使われた日の途中に合言葉を登録すると、会場用の分がそのまま足され、合計は最大135,000になって無料枠を超えることがあります。使う日の朝9時（日本時間）より前に登録してください。会場用の85,000は、1日に AGENT CYPHER の20人の大会15回（3,300×15）、ライアーズダイス60試合（350×60）、机上作戦100試合（120×100。人間どうしの対戦は1試合160なので、90試合）ができる数です。3つで分け合うので、ほかを減らせば大会を増やせます（大会20回なら、ほかの2つは40試合ずつ。机上作戦が全部人間どうしなら、机上作戦は31試合）。画面から届いた文は、1通を1回と数えます。Cloudflare の請求の計算では20通で1回ですが、無料枠の上限にも同じ割合が使われるとは、[公式の説明](https://developers.cloudflare.com/durable-objects/platform/pricing/)に書かれていません。数えるのは部屋を作る時だけで、同じ部屋での再戦は数えません。`cost` には3試合ほどの分を入れてください。測る時は、読み上げのキーを入れ、会場と同じ人数のスマホをつなぎます（読み上げは1文につき2回使うので、キーなしで測ると半分以下になります）。日本時間の朝9時に0へ戻ります。接続元のアドレスは数えるためだけに使い、日付が変わって次に数える時に消します。数える所が動かない時は、対戦を止めないよう、数えずに作ります。会場用の合言葉の登録のしかたは、[README](README.md) の「会場で使う」にあります。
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

   結果の表示を声に合わせる時は `voice.play(lines, { cut, onstart })` を使う。`onstart(line)` は、その文の声が出始めた時に呼ばれる。`cut: true` は、いまの声を止めて割り込む。声を出せない時は `false` が返るので、待たずに結果を出す。読まれずに捨てられる文もあるので、`onstart` を待つ長さには上限を付ける。画面が答えを見せるより先に声が言わないようにしたい文には、`{ ...line, after: 3000 }` のように、`play` を呼んでから待つ長さ（ミリ秒）を付ける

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

### 音を付ける（「音」のパネル・効果音・BGM）

声・効果音・BGM は、`/sound.js` の `createSound` がまとめて作ります。`el` を画面に置くと「音」のボタンになり、押すと、3つの入切と音量、BGM の曲を選べます。選んだ内容は次に開いた時も残り、最初から鳴るのは観戦画面だけです。

```js
import { createSound } from "/sound.js";
const { el, voice, sfx, bgm } = createSound({
  audience: role === "spectator",                    // 会場で映す画面だけ true。1人で遊ぶ部屋の手元も true でよい
  voice: { get: (line, signal) => fetchVoice(line.id, signal) }, // 「声を付ける」の createVoice と同じ設定。省くと声なし
  sfx: { base: `${BASE}/sfx/` },
  bgm: { track: "rock" },                            // このゲームの最初の曲（なくてもよい）
});
sfx.play("doubt");
sfx.play("count", { rate: 1.2, delay: 0.3, pan: -0.5, volume: 0.6 }); // 高さ・0.3秒後・左寄り・小さめ
sfx.stop();     // 鳴っている効果音を全部止める
bgm.hush(2);    // 2秒だけ BGM を消す（見せ場の前の静けさ）
bgm.level(0.6); // 場面に合わせて BGM を小さくする（0〜1）
bgm.suggest("trance"); // 場面に合わせて曲を替える（決勝・表彰など）。null で最初の曲に戻す。遊ぶ人が自分で曲を選んだ後は、選んだ曲のまま
sound.close();  // createSound の返り値の close。自分の番や見せ場で、開いたままの「音」のパネルを閉じる（12秒触らない時は、自動で閉じる）
sound.pause();  // いまの音を全部止め、BGM は resume まで始めない（部屋を作れなかった時など）。遊ぶ人の設定は変えない。声と効果音は、次に play を呼べば鳴る
sound.resume(); // BGM をまた始める。読み込めなかった一覧・曲・効果音も取り直す。ボタンが押された時の処理の中で、await より前に呼ぶ
if (!sfx.chosen()) …; // 手元の画面で、音を出すかを最初に聞く時に使う。答えは、押された時に sfx.turn(true) か sfx.turn(false)
```

画面が一度押されるまでは鳴りません（ブラウザの決まり）。その間、ボタンには「画面を押すと音が出ます」と出ます。声が流れている間は、効果音と BGM の音量が自動で下がります。

**効果音を足す。** `games/<id>/sfx.json` に書きます。mp3（`games/<id>/public/sfx/<名前>.mp3`、1つのゲームで合計1MBまで）がない音は、ブラウザの合成音で鳴ります。

```json
{ "slam": { "scene": "カップを伏せる", "synth": "hit", "volume": 0.9, "seconds": 0.6,
    "mix": [{ "file": "impact-sounds/impactWood_heavy_000" }, { "file": "casino-audio/dice-throw-2", "at": 0.03, "volume": 0.35 }] } }
```

| 項目 | 意味 |
|---|---|
| `scene` | 鳴る場面（必ず書く） |
| `synth` | mp3 がない時の合成音。`tick`・`click`・`shake`・`whoosh`・`hit`・`open`・`win`・`lose`・`rise`・`fanfare`・`alert`。ゲーム専用の合成音は `sfx: { synth: { 名前: (audio, out, at, rate) => {} } }` で渡せる |
| `volume` | 音量。1 が標準 |
| `every` | 同じ音を続けて鳴らさない長さ（ミリ秒。標準は90） |
| `max` | 同じ音が同時に鳴る数 |
| `mix`・`seconds` | 重ねる音源と、できあがりの長さ。音源ごとに `at`（始まりの秒）・`rate`（高さ）・`volume`・`low`（この高さより上を削る）を付けられる |
| `source` | `mix` を使わずに自分で mp3 を作った時の、出どころとライセンス |

`node scripts/make-sound.js --from <音源のフォルダ>` が、`mix` のとおりに重ね、大きさをそろえて mp3 にします（ffmpeg が要ります）。

**BGM の曲を足す。** mp3 を `site/bgm/` に置き、`site/bgm/tracks.json` に1行足すと、全部のゲームのパネルに出ます。

```json
{ "id": "night", "name": "夜の街", "file": "night.mp3", "author": "作者", "page": "https://配布ページ", "license": "CC0 1.0" }
```

- 大きさは -23 LUFS くらいにそろえる。曲は全部で8MBまで
- 繰り返す範囲は `loop: [始まり, 終わり]`（秒）。省くと全体を繰り返す。mp3 は頭と終わりに短い無音が付くので、途切れさせたくない時は、曲の前後に続きの音を0.25秒ずつ足し、その内側を `loop` にする。元の曲と長さが分かれば、`source`・`length` を書いて `make-sound.js` で作れる

**音源の決まり。** 使えるのは、CC0 か、自分で作った音だけです。出どころを必ず書き、[SOUNDS.md](SOUNDS.md) にも足してください。有料サービスで作った音は、単体のファイルとして配ることを禁じている場合があるので入れません。効果音にも、伏せている情報を出さない（相手に見えていない手や出目で、鳴らす音を変えない）でください。

### 仕掛けを付ける（オン・オフを選べる演出や特別ルール）

ゲームごとに仕掛けの一覧を1つ書き、画面とサーバーの両方で読みます。`games/<id>/public/tricks.js` に置きます。

```js
export const TRICKS = [
  { id: "cups", name: "カップを1つずつ開ける", note: "どんな仕掛けかを1、2文で", on: true },  // on = 最初の設定
  { id: "fate", name: "運命のサイコロ", note: "…", rule: true },                             // rule = 勝ち負けやルールが変わる物
  { id: "leak", name: "心の声", note: "…", not: ["cups"] },                                  // not = 一緒に使えない物（片方だけに書く）
];
```

部屋が持つ値は `{ cups: true, fate: false, leak: false }` の形です。

```js
// サーバー（src/）。site/tricks.js を相対パスで読む
import { mergeTricks, startOf } from "../../../site/tricks.js";
config.tricks = startOf(TRICKS);                               // 新しい部屋
const next = mergeTricks(TRICKS, config.tricks, body.tricks);  // 変えたい物だけを受け取って重ねる。形が正しくなければ null（400 を返す）
view.tricks = mergeTricks(TRICKS, config.tricks);              // 画面に渡す値。後から足した仕掛けも、最初の設定で入る

// 画面（public/）
import { createTricks, ruleNotice } from "/tricks.js";
const tricks = createTricks({ list: TRICKS, value: view.tricks, key: "<ゲームの id>", onchange: (patch) => save({ tricks: patch }) });
form.append(tricks.el);              // 閉じた1行。開くとオン・オフを選べる
tricks.value();                      // いまの値。部屋を作る時に送る
tricks.update(view.tricks);          // サーバーの値に合わせる
lobby.append(ruleNotice(TRICKS, view.tricks) ?? "");  // ルールが変わる物がオンの時だけ、「今日の特別ルール」を出す
```

- `value` を省くと、その端末で前に選んだ値から始まります（なければ最初の設定）。部屋を作る画面では省いてください
- 見せ方だけの物は `on: true`、ルールが変わる物はオフから始めます。ルールが変わる物がオンの時は、`ruleNotice` を全員の画面（会場・手元）の試合の前に出してください
- 設定を開かなくても、そのまま始められるようにします。観客が少なくても、だれも参加しなくても、試合が止まらないようにします
- 伏せている情報を、仕掛けの動きや音で漏らさないでください。点滅は1秒に3回までにし、「動きを減らす」設定（`prefers-reduced-motion`）では止めます
- 全部をオンにした試合と、全部をオフにした試合の両方を、最後まで通して確かめてください

### 観客がスマホで参加する

会場の QR コードを読むと、`/crowd/<ゲームの id>/<部屋>` が開き、名前を入れた人の「名札」が会場の画面に並びます。名前の登録・人数・投票・声援・点数は、共通の部品が受け持ちます。ゲームの部屋は、聞きたい時に頼むだけです。部屋の id は22文字の乱数（`newToken()` の形）を使ってください。

**サーバー（ゲームの部屋の Durable Object）**

```js
import { crowdOf } from "../../../worker/crowd/index.js";
const crowd = crowdOf(this.env, "my-game", this.room.id); // 1つの部屋に、1つの観客席

const opened = await crowd.setup({ title: "ゲームの名前" }); // 部屋を作った時に1回。何度呼んでもよい。opened?.screen は会場の画面の鍵

// 聞く → 締め切ってめくる → 正解を出す → 片付ける
const seat = await crowd.ask({ id: "doubt-3", title: "いまの宣言は、ウソ？ 本当？", options: [{ id: "lie", label: "ウソ", color: "#c8304f" }, { id: "true", label: "本当", color: "#1f7a5c" }], ms: 5000, points: true });
if (!seat?.here) …;                                        // null か 0人なら、待たずに進む
await crowd.close("doubt-3", { flip: true });              // 名札が一斉にめくれる
await crowd.show("doubt-3", "lie");                        // 当たった人に1点。はずれた人の連続は0に戻る
await crowd.clear("doubt-3");
await crowd.best(1);                                       // [{ name, score, best, … }] 点の多い順。best は、続けて当てた数の最高
```

| 呼び方 | すること |
|---|---|
| `setup({ title, join })` | 観客席を開く。`join: false` なら、`admit` の鍵を持つ人だけが入れる（途中で替えると、前からいた観客は出る）。返り値の `screen` は、**観戦（司会）の画面だけ**に渡す |
| `ask({ id, title, note, options, ms, points, secret, stay, except, only, before, mark })` | 聞く。返り値は `{ here, total }`（`here` は、いま見ていて、答えられる人の数）。`options` は1〜24個の `{ id, label, note, color }`（`color` は `#rrggbb`。文字は白）。`ms` を省くと `close` まで受け付ける。`secret: false` は、割れ方を受付中から見せる。`except` は答えられない人、`only` はその人たちだけが答えられる人（どちらも `admit` の `who` の配列。両方に書いた人は答えられない）。`before` に時刻を渡すと、それより後に初めて入った観客は、点の付く質問に答えられない（下の `deviceSeat`）。`mark` は質問の中身を表す文で、同じ `id` で聞き直すことがある時に付ける。聞き直す前の質問への答えは、遅れて届いても数えない |
| `exclude(id, who, { before })` | 聞いている途中で、答えられない人を足す（`who` と `before` は `ask` の `except` と `before` と同じ形）。もう答えていたら取り消す。出場者の手元の画面が、質問の後に開かれた時に使う |
| `close(id, { flip, at, mark })` | 締め切る。`mark` に、いちばん新しい `ask` と同じ文を渡すと、聞き直しが届かずに前の質問が残っていた時は、その票を数えず、0人の結果を返す。`at` に締め切りの時刻（`Date.now()` の値）を渡すと、合図が遅れて届いても、それより後に選んだ答えは数えず、その時刻の答えに正確に戻す（送り直す時も、最初の時刻を渡す）。そのために選び直しを全部覚えるので、1つの質問で1人が選べるのは200回まで。締め切りより前に送った `ask` は、後から届いても受け付けない。聞き直したい時は、もう一度 `ask` を呼ぶ。`{ total, counts, top, people }` を返す。`top` はいちばん多い答えの配列（同数なら全部、だれも答えなければ空）なので、抽選はゲームの側でする |
| `show(id, answer, { vote, at, except, before, mark })` | 正解を見せ、`points` なら点を入れる。`close` が届いていないかもしれない時は、`at` に締め切りの時刻を渡すと、まだ締め切っていなければ、その時刻の答えに戻してから確定する。`exclude` が届いていないかもしれない時は、`except` と `before` に同じ物を渡すと、点を入れる前にその人の答えを取り消す。`mark` は `close` と同じ。`vote: true` を付けると、答え合わせではなく、投票で決まった物として見せる。スマホにも会場にも「◯◯に決まりました」と出し、当たり・はずれと言わず、点も、続けて当てた数も動かさない |
| `clear(id)` | 片付ける。`id` を省くと、声援のボタンも含めて全部。答えは次に聞くまで残る |
| `cheer({ id, title, options, words, of, start, carry, except })` | 声援のボタンを出す。`options` は応援する相手、`words` は送れる言葉（1〜6個）。`of` に `ask` の id を書くと、そこで選んだ相手だけを応援する（だれの推しかが会場に出るので、めくった後か、`secret: false` で聞いた物だけ。それまでボタンは出ない）。`except` は送れない人（`admit` の `who` の配列。その人にはボタンも出ない）。`cheer(null)` で片付ける |
| `tell(text, { poll, pick, buzz })` | スマホに短い知らせを出す。`poll` と `pick` で、その答えを選んだ人だけに届く |
| `admit({ who, name })` | 出場者を入れる。`{ id, key }` を返すので、`key` は**その人の画面だけ**に渡す |
| `best(n)`・`reset()`・`status()` | 点の多い人／点と答えを消す（名前は残る）／`{ here, total }` |

`stay: true` を付けて聞いた物は、試合の間ずっと残ります（推しを選ぶ、勝つ方を予想する）。途中で別の投票をしても、`clear` すると元の画面に戻ります。`stay` の物と、そうでない物は、それぞれ1つずつ出せます。

声援の相手は、書き方で3通りになります。

- **何も書かない**: スマホで相手を選んでから送る。次の `cheer` にも同じ `id` の相手がいれば、選んだまま続く
- **`start: "fan-3"`**: `ask` の `fan-3` で選んだ相手から始まり、後で替えられる。選んでいない人は、相手を選ぶ所から。前の `cheer` の相手は残らない。`of` と同じく、`fan-3` をめくるまで（`secret: false` なら、すぐ）ボタンは出ない。`of` と一緒には書けない
- **`carry: false`**: 前の `cheer` の相手を残さず、毎回、選ぶ所から

相手が1人だけの時は、選ばなくても、その相手へ送れます。

同じ `id` で `cheer` を出し直すと（倒れた選手を `options` から外す時など）、応援先はそのまま続きます。次の試合や、`words` を替える時は、`id` を変えてください。

**会場の画面**

```js
import { crowdBoard } from "/crowd.js";
const board = crowdBoard({ game: "my-game", room: roomId, key: screen, onview: (view) => {}, oncheer: ({ option, word, n, id }) => {} });
lobby.append(board.join);   // QR コードと、いまの人数。試合の前に大きく出す
stage.append(board.el);     // 聞いている物と名札。聞いている間だけ出る（stay の物は、受付中と、めくった時、vote で決まった時）。9人からは割合の帯も出る
footer.append(board.seats); // 客席。声援を送った人の名札が跳ね、言葉が飛ぶ
```

声援が集まった相手を光らせるような演出は、`oncheer` を受けてゲームの側で描きます。色や紙の質感は、置いた所の CSS で `--crowd-paper`・`--crowd-ink`・`--crowd-gold`・`--crowd-text` を書き換えると、ゲームに合わせられます。

だれがいま、どの相手を応援しているかは、`board.view().people[].to` で分かります（声援のボタンが出ている間だけ。まだ選んでいない人は `null`）。声援が届くたびに新しくなり、サーバーが覚えているので、画面を開き直しても戻りません（サーバーが作り直された時だけ、直前の10秒に替えた分が戻ることがあります）。`options` から外した相手も、そのまま返します。

QR コードの行き先は、`crowdBoard({ …, url })` で替えられます（213バイトまで）。省くと `/crowd/<ゲームの id>/<部屋>` です。

**観客のスマホの見た目**は、`game.js` に `crowd: { css: "seat.css", theme: "#0c1013" }` と書くと、ゲームに合わせられます。`css` は `public/` に置いたファイルで、共通の `/crowd.css` の後に読み込みます。同じセレクタで書けば、ゲームの側が勝ちます（色の変数、背景、`.crowd-phone button` の色と文字の色など。中身の並びは [site/crowd.css](site/crowd.css) を見てください）。`theme` は、スマホの上の帯の色です。書かなければ、[site/crowd/looks.js](site/crowd/looks.js) にあるゲーム（AGENT CYPHER とライアーズダイス）は、`site/crowd/` の CSS の見た目になり、ほかのゲームは共通の見た目のままです。ゲームの画面の色や書体を変えた時は、この CSS もそろえてください。URL も QR コードも変わりません。

**出場者の手元の画面**にも同じ部品を埋め込めます（出番のない時に、声援や投票をしてもらう時など）。

```js
import { crowdPhone } from "/crowd.js";
crowdPhone({ root: box, game: "my-game", room: roomId, key, title: false }); // key は、admit で受け取って、その人にだけ渡した物
```

`key` に渡せるのは、`admit` が発行した鍵だけです。ほかの物を渡すと、入れません。`/crowd/…` のページは、URL の `#` の後ろを読みません（好きな番号で入って、除外を通り抜けられないように）。

`admit` を使わない時は、出場者の手元の画面を開いた時に `const seat = deviceSeat({ game, room })`（同じ `/crowd.js`）を1回呼び、**通信のたびに `seat()` を呼んで、その結果を、ゲームの部屋への全部の通信（HTTP も、WebSocket の名乗りも）に付けて**ください。`seat(名前)` と呼ぶと、その端末の観客席での名前も覚えます。URL には載せません。部屋は、手や出目など、観客に見せない物を返す前に、鍵を確かめて、その番号を登録します。**番号のない通信には、何も返さないでください。** 見せた後に番号を送らせると、送らない端末や、その前に切れた端末が、答えを知ったまま投票できます（見本は `games/liars-dice/src/room.js` の `seat`）。その番号を `ask` の `except` に並べると、その端末で開いた観客席からは（先に開いていても、後から開いても）答えられません。聞いている途中で番号が届いた時は、`exclude` で足してください。出番が終われば、点も名前もそのままで、また答えられます。別の端末や、別のブラウザで開いた観客席までは分かりません。

番号は `localStorage` に残し、残せなければ（拒否・容量不足）Cookie に残します。どちらも読み戻して確かめ、両方とも残せないブラウザでは、手元の画面と観客席の番号をそろえられません。その観客席からは、**点の付く質問（`points: true`）には答えられません**（`ask` の `here` にも数えません）。点の付かない質問と声援は、ふつうに使えます。`admit` で入れた人には関係ありません。

手元を開いた後で保存できるようになると（Cookie を許可した、空きができた）、同じブラウザの観客席が、手元とは別の番号を先に作ることがあります。そのため `seat()` の結果は、次の3つの形になります。部屋は、全部の形を受け取れるようにしてください（見本は `games/liars-dice/src/room.js` の `seatOf`・`heed`・`unsyncedSince`）。

| 結果 | 意味 | 部屋がすること |
|---|---|---|
| `番号` | 残せている | 登録する |
| `番号,番号` | 途中で、別の番号と分かった（4つまで） | 全部を登録する |
| 最後に `,apart` | まだ残せていない | 番号を登録し、その端末を最初に見た時刻を `ask`・`exclude`・`show` の `before` に渡す。`,apart` が取れたら、渡すのをやめる |

逆に、観客席へ入った後で保存を止められると、手元の画面は観客席の番号を読めず、別の番号を作ります。こちらは観客席の画面が自分で気付くので、ゲームの側ですることはありません。画面を切り替えた時、点の付く質問が届いた時、それに答える直前に、残っている番号と照らし合わせます。別の番号が残っていれば観客席のサーバーに伝え、`except` にどれか1つでもあれば外します。何も読めず、残し直すこともできなければ、点の付く質問には答えられません。番号を残せるようになれば、また答えられます（`before` を渡している間は、そろうまで待ちます）。

`before` を渡している間は、その時刻より後に観客席へ入った人と、番号を残せるようになった人は、関係のない観客でも、点の付く質問に答えられません。同じブラウザかどうか、見分けられないためです。先に入っていた人は答えられます。結果が変わった時に早くそろうよう、部屋から状態が届いた時、画面を切り替えた時（`visibilitychange`・`focus`）、`storage` イベントでも `seat()` を呼び、変わっていたら部屋へ送ってください（見本は `games/liars-dice/public/live.js` の `resync`）。

守ってほしいこと:

- **観客がいなくても、つながらなくても、試合を止めない。** どの呼び出しも、失敗した時と2秒たっても返事がない時は `null` を返します（渡す物の形が違う時だけは、例外になります）。試合の進行は、ゲームの側の時計で決めてください
- **観客のスマホに鍵はない**（鍵がいるのは、会場の画面だけ）。URL を知っていれば、出場者も別の端末で開けます。相手の手や、まだ動いていない作戦を、`title`・`options`・`tell` に入れないでください
- **観客に聞いている間は、出場者の手元にも答えを送らないでください。** 画面で隠すだけでは、通信の中身から分かります。答えだけを変えた2つの状態を比べ、開ける前にどの役割へ送る物も（操作を断る返事の文も）同じになることを、テストで確かめてください
- `secret` のままなら、めくるまで、割れ方も、だれが何を選んだかも、どの画面にも送られません。答えた人の数と、答えたかどうかだけが出ます
- 観客が自由に書けるのは、会場に出る名前（10文字まで）だけです。声援の言葉は、ゲームが決めた物から選ばれます
- スマホからの通信は、声援を連打しても、応援する相手ごとに2秒に1回までにまとめています。人数が増えると間隔を延ばし（20人で8秒、21人から10秒）、会場全体の通信の数がほぼ変わらないようにします。最初の1回は、すぐに届きます。1日の無料枠は、部屋の通信と共通です
- 最後に使ってから1日たつと、名前ごと消えます

## 書き方の目安

- 画面の文は日本語。PC とスマホ（幅390px）の両方で確かめる
- 人が書いた文章を画面に出す時は、HTML として解釈させない（`textContent` を使う）
- 依存パッケージはなるべく増やさない。増やす時は理由を書き、`package-lock.json` も一緒に入れる

送ってもらったものは、[MIT ライセンス](LICENSE)で公開されます。
