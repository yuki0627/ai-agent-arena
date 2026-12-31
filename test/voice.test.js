// 読み上げのサーバー側（worker/voice/）。ElevenLabs は偽の応答に差し替えるので、料金はかからない。
import t, { mock } from "node:test";
import a from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import "../games/liars-dice/test/helpers.js"; // cloudflare:workers の代用品を先に入れる

const { VoiceDesk, clean } = await import("../worker/voice/desk.js");
const { TIMEOUT_MS } = await import("../worker/voice/elevenlabs.js");
const { voiceResponse } = await import("../worker/voice/index.js");
const { default: arena } = await import("../worker/index.js");

const KEY = "test-key-not-real", tick = () => new Promise((r) => setImmediate(r));
function makeDesk(vars = {}) {
  const db = new DatabaseSync(":memory:"), box = { alarm: null };
  const ctx = {
    waitUntil() {},
    storage: {
      sql: { exec(q, ...args) { const st = db.prepare(q), rows = /^\s*SELECT/i.test(q) ? st.all(...args) : (st.run(...args), []); return { toArray: () => rows }; } },
      async getAlarm() { return box.alarm; }, async setAlarm(at) { box.alarm = at; },
    },
  };
  const env = { ELEVENLABS_API_KEY: KEY, VOICE_CAST: { blue: "id-blue", red: "id-red", host: "id-host" }, ...vars };
  box.desk = new VoiceDesk(ctx, env); box.env = env; box.db = db;
  box.restart = () => { box.desk = new VoiceDesk(ctx, env); };
  env.VOICE_DESK = { getByName: () => ({ speak: (x) => box.desk.speak(x) }) };
  box.ready = () => { for (const id of ["id-blue", "id-red"]) db.prepare("INSERT INTO ready (voice, at) VALUES (?, ?)").run(box.desk.slot(id), Date.now()); }; // 声の準備が済んでいる状態にする
  box.say = (text, voice = "blue", room = "g:1") => box.desk.speak({ room, voice, text });
  return box;
}
// reply(n) で、n 回目の呼び出しの応答を決める
function eleven(reply = () => mp3()) {
  const calls = [];
  mock.method(globalThis, "fetch", async (url, init) => { calls.push({ url, headers: init.headers, body: JSON.parse(init.body), signal: init.signal }); return reply(calls.length, init); });
  return calls;
}
const mp3 = (bytes = [1, 2, 3]) => new Response(new Uint8Array(bytes), { headers: { "content-type": "audio/mpeg" } });
const quiet = () => mock.method(console, "warn", () => {});
t.afterEach(() => { mock.restoreAll(); mock.timers.reset(); });

t("作る: 名前で選んだ声と日本語の指定で頼み、音声を返す", async () => {
  const calls = eleven(), b = makeDesk(), out = await b.say("三が、二個！", "red");
  a.deepEqual([...out.audio], [1, 2, 3]); a.equal(calls.length, 1);
  a.match(calls[0].url, /^https:\/\/api\.elevenlabs\.io\/v1\/text-to-speech\/id-red\?output_format=mp3_/); a.equal(calls[0].headers["xi-api-key"], KEY);
  a.deepEqual([calls[0].body.text, calls[0].body.model_id, calls[0].body.language_code], ["三が、二個！", "eleven_v4_turbo", "ja"]);
});
t("使い回し: 同じ文は、別の部屋でも、休止から戻った後でも作り直さない。声かモデルが違えば作る", async () => {
  const calls = eleven(), b = makeDesk(); await b.say("ダウト！"); await b.say(" ダウト！ ", "blue", "g:2"); b.restart(); a.ok((await b.say("ダウト！")).audio); a.equal(calls.length, 1);
  await b.say("ダウト！", "red"); b.env.ELEVENLABS_MODEL = "other"; await b.say("ダウト！"); a.equal(calls.length, 3);
});
t("同時: 何人が同時に頼んでも、作るのも数えるのも1回だけ", async () => {
  const calls = eleven(), b = makeDesk(), all = await Promise.all(Array.from({ length: 20 }, () => b.say("せーの")));
  a.ok(all.every((x) => x.audio)); a.equal(calls.length, 1); a.equal(b.db.prepare("SELECT chars FROM usage WHERE room = ''").get().chars, 3);
});
t("上限: 1文・部屋ごと・1日の合計を超える分は呼ばない。日が変われば戻る", async () => {
  quiet(); mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9, 3) });
  const calls = eleven(), b = makeDesk({ VOICE_LINE_LIMIT: "5", VOICE_ROOM_LIMIT: "8", VOICE_DAILY_LIMIT: "12" });
  a.equal((await b.say("あいうえおか")).error, "too_long"); a.ok((await b.say("あいうえお")).audio); a.equal((await b.say("かきくけ")).error, "room_limit"); a.ok((await b.say("かきく")).audio);
  a.equal((await b.say("さしすせそ", "blue", "g:2")).error, "daily_limit"); a.ok((await b.say("さしすせ", "blue", "g:2")).audio); a.equal(calls.length, 3);
  a.ok((await b.say("あいうえお")).audio, "作ってあるものは、上限の後も使える"); a.equal(calls.length, 3);
  mock.timers.setTime(Date.UTC(2027, 0, 10, 3)); a.ok((await b.say("たちつてと")).audio);
});
t("上限: 人が書いた文は別の小さい上限で止まり、ほかの文はその後も読める", async () => {
  quiet(); const calls = eleven(), b = makeDesk({ VOICE_TYPED_LIMIT: "5" }), typed = (text, room) => b.desk.speak({ room, voice: "blue", text, typed: true }); a.ok((await typed("あいう", "g:1")).audio); a.equal((await typed("かきく", "g:2")).error, "typed_limit"); a.ok((await typed("かき", "g:3")).audio); a.ok((await b.say("さしすせそ")).audio); a.equal(calls.length, 3);
  a.equal(b.db.prepare("SELECT chars FROM usage WHERE room = ''").get().chars, 10);
});
t("上限: 壊れた値は既定に戻り、0 なら1文字も作らない", async () => {
  quiet(); const calls = eleven(); a.ok((await makeDesk({ VOICE_DAILY_LIMIT: "たくさん" }).say("あ")).audio); a.equal((await makeDesk({ VOICE_DAILY_LIMIT: "0" }).say("あ")).error, "daily_limit"); a.equal(calls.length, 1);
});
t("同時に作る数: 上限を超えた分は順番を待ち、空かなければブラウザの声に回す", async () => {
  quiet(); mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.UTC(2027, 0, 9) });
  const gates = [], calls = eleven(() => new Promise((ok) => gates.push(() => ok(mp3())))), b = makeDesk({ VOICE_CONCURRENCY: "2" }); b.ready();
  // 端末が混んでいると進みが遅いので、回数でなく、状態がそろうまで待つ。頼んだ順に並ぶとは限らない
  const until = async (ok) => { for (const end = performance.now() + 5000; !ok();) { a.ok(performance.now() < end, "進まない"); await tick(); } };
  const jobs = ["一", "二", "三", "四"].map((x) => b.say(x)); await until(() => gates.length === 2 && b.desk.waiting.length === 2); a.equal(calls.length, 2);
  gates[0](); await until(() => gates.length === 3); a.equal(b.desk.waiting.length, 1); mock.timers.tick(1500); gates[1](); gates[2]();
  const out = await Promise.all(jobs); a.equal(out.filter((x) => x.audio).length, 3); a.deepEqual(out.filter((x) => !x.audio), [{ error: "busy" }]); a.equal(b.desk.running, 0);
});
t("失敗: キーの間違い・クレジット切れの後は1分休む", async () => {
  for (const status of [401, 402, 403]) {
    quiet(); mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) }); const calls = eleven((n) => (n === 1 ? new Response("{}", { status }) : mp3())), b = makeDesk();
    a.equal((await b.say("一")).error, `http_${status}`); a.equal((await b.say("二")).error, "resting"); a.equal(calls.length, 1); mock.timers.tick(60001); a.ok((await b.say("一")).audio); mock.timers.reset(); mock.restoreAll();
  }
});
t("混雑: 声の準備中（409）と、同時に頼みすぎ（429）は、少し待って1回だけ頼み直す", async () => {
  for (const status of [409, 429]) {
    quiet(); mock.timers.enable({ apis: ["setTimeout"] }); const calls = eleven((n) => (n === 2 || n > 4 ? mp3() : new Response("{}", { status }))), b = makeDesk(), settle = async (job) => { for (let i = 0; i < 40; i++) await tick(); mock.timers.tick(700); return job; };
    a.ok((await settle(b.say("一"))).audio); a.equal((await settle(b.say("二"))).error, `http_${status}`); a.equal(calls.length, 4); a.ok((await b.say("二")).audio, "混雑では休まない"); mock.timers.reset(); mock.restoreAll();
  }
});
t("声の準備: 初めての声は1つずつ、いちばん短い文で1回だけ呼ぶ。準備が済むまで、同じ声の文を重ねて頼まない", async () => {
  quiet(); mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) }); const gates = [], calls = eleven(() => new Promise((ok) => gates.push(() => ok(mp3())))), b = makeDesk(), settle = async (n) => { for (const end = performance.now() + 5000; calls.length < n && performance.now() < end;) await tick(); await new Promise((r) => setTimeout(r, 60)); }; // n 回目の呼び出しまで待ち、余分に呼ばないことも見る
  const warm = b.desk.warm(["blue", "blue", "red", "nobody"]), again = b.desk.warm(["blue", "red"]); await settle(1); const line = b.say("一"); await settle(1); a.equal(calls.length, 1); a.equal(calls[0].body.text, "はい。");
  gates[0](); await settle(3); a.deepEqual(calls.map((c) => c.url.match(/id-\w+/)[0]).sort(), ["id-blue", "id-blue", "id-red"]); gates[1](); gates[2](); await Promise.all([warm, again]); a.ok((await line).audio); a.equal(calls.length, 3);
  b.restart(); await b.desk.warm(["blue", "red"]); a.equal(calls.length, 3, "再起動しても、準備したことを忘れない"); mock.timers.tick(7 * 3_600_000); const late = b.desk.warm(["blue"]); await settle(4); gates[3](); await late; a.equal(calls.length, 4);
  a.equal(b.db.prepare("SELECT chars FROM usage WHERE room = 'warm'").get().chars, 9, "準備の分も、1日の文字数に数える");
});
t("演技の札: v4 にだけ付け、文字数に数える。英語1語でないものは付けない", async () => {
  const calls = eleven(), b = makeDesk(), say = (tone, text = "ダウト！") => b.desk.speak({ room: "g:1", voice: "blue", text, tone }); await say("excited"); await say(undefined); await say("sports announcer"); await say("excited] [laughs"); a.deepEqual(calls.map((c) => c.body.text), ["[excited] ダウト！", "ダウト！"]);
  a.equal(b.db.prepare("SELECT chars FROM usage WHERE room = ''").get().chars, 18); b.env.ELEVENLABS_MODEL = "eleven_flash_v2_5"; await say("excited"); a.equal(calls.at(-1).body.text, "ダウト！");
});
t("失敗: ほかの失敗は3回続いたら1分休み、障害の間に1日の文字数を使い切らない。成功すれば数え直す", async () => {
  quiet(); mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) });
  const calls = eleven((n) => (n === 3 ? mp3() : new Response("{}", { status: 500 }))), b = makeDesk(), used = () => b.db.prepare("SELECT chars FROM usage WHERE room = ''").get().chars;
  for (const [x, code] of [["一", "http_500"], ["一", "http_500"], ["一", undefined], ["二", "http_500"], ["二", "http_500"], ["二", "http_500"], ["二", "resting"], ["三", "resting"]]) a.equal((await b.say(x)).error, code);
  a.equal(calls.length, 6); a.equal(used(), 6); a.ok(b.alarm, "1つも作れなくても、記録の片付けを予約する");
});
t("失敗: 受付が再起動しても、続けて失敗した回数と、休んでいることを忘れない", async () => {
  quiet(); mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) }); const calls = eleven((n) => (n <= 3 ? new Response("{}", { status: 500 }) : mp3())), b = makeDesk();
  for (let i = 0; i < 3; i++) { a.equal((await b.say("一")).error, "http_500"); b.restart(); }
  a.equal((await b.say("一")).error, "resting"); a.equal(calls.length, 3); mock.timers.tick(60001); b.restart(); a.ok((await b.say("一")).audio);
});
t("片付け: 音声を作っている間に片付けが動いても、次の予約がなくならない", async () => {
  let ok; eleven(() => new Promise((r) => { ok = () => r(mp3()); })); const b = makeDesk(), job = b.say("一"); for (let i = 0; i < 20; i++) await tick();
  b.alarm = null; ok(); a.ok((await job).audio); a.ok(b.alarm);
});
t("失敗: 時間切れ・通信の失敗・音声でない応答でも例外にせず、壊れたものを取っておかない", async () => {
  quiet(); mock.timers.enable({ apis: ["setTimeout"] });
  const replies = [(init) => new Promise((_, ng) => init.signal.addEventListener("abort", () => ng(new Error("aborted")))), () => Promise.reject(new TypeError("net")), () => Response.json({}), () => mp3([]), () => mp3()];
  eleven((n, init) => replies[n - 1](init)); const b = makeDesk(), slow = b.say("一"); for (let i = 0; i < 20; i++) await tick(); mock.timers.tick(TIMEOUT_MS);
  a.equal((await slow).error, "timeout"); a.equal((await b.say("一")).error, "network"); b.desk.remember(0);a.equal((await b.say("一")).error, "http_200"); a.equal((await b.say("一")).error, "bad_audio"); a.ok((await b.say("一")).audio);
});
t("文: タグと制御文字を除く。空の文と、知らない声は断る", async () => {
  const calls = eleven(), b = makeDesk(); a.equal(clean('待て<break time="3s"/>\n<b>ダウト</b> 3 < 5'), "待て ダウト 3 5"); a.equal(clean("[gunshot] 青 /ˈtə/ 組["), "青 ˈtə 組");
  a.equal((await b.say("<break/>")).error, "empty"); for (const voice of ["narrator", "__proto__", "constructor", undefined]) a.equal((await b.desk.speak({ room: "g:1", voice, text: "あ" })).error, "unknown_voice"); a.equal(calls.length, 0);
});
t("片付け: 30日使われない音声と、前の日の記録を消し、空になれば予約をやめる", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2027, 0, 9) }); eleven(); const b = makeDesk(), rows = (table) => b.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  await b.say("古い"); a.equal(b.alarm, Date.UTC(2027, 0, 10)); mock.timers.setTime(Date.UTC(2027, 0, 20)); await b.say("新しい");
  mock.timers.setTime(Date.UTC(2027, 1, 9)); b.alarm = null; await b.desk.alarm(); a.deepEqual([rows("clips"), rows("usage")], [1, 0]); a.ok(b.alarm);
  mock.timers.setTime(Date.UTC(2027, 1, 20)); b.alarm = null; await b.desk.alarm(); a.equal(rows("clips"), 0); a.equal(b.alarm, null);
});
t("応答: 音声は MP3、作れない時は 503。キーも読む文も、応答と記録に出さない", async () => {
  const seen = quiet(); eleven((n) => (n === 1 ? mp3() : new Response(`secret ${KEY}`, { status: 401 }))); const b = makeDesk(), line = { voice: "blue", text: "ひみつの台詞", tone: "excited" };
  const ok = await voiceResponse(b.env, { game: "g", room: "1", line }); a.deepEqual([ok.status, ok.headers.get("content-type"), ok.headers.get("cache-control")], [200, "audio/mpeg", "no-store"]);
  const ng = await voiceResponse(b.env, { game: "g", room: "1", line: { ...line, voice: "red" } }), text = await ng.text(); a.equal(ng.status, 503); a.equal(JSON.parse(text).error.code, "http_401");
  for (const x of [text, JSON.stringify(seen.mock.calls.map((c) => c.arguments))]) { a.ok(!x.includes(KEY)); a.ok(!x.includes("ひみつ")); }
});
t("応答: キーや受付がない時・受付が落ちた時も 503 で、ElevenLabs を呼ばない", async () => {
  quiet(); const calls = eleven(), { env } = makeDesk(), args = { game: "g", room: "1", line: { voice: "blue", text: "あ" } }, code = async (e) => { const r = await voiceResponse(e, args); a.equal(r.status, 503); return (await r.json()).error.code; };
  a.equal(await code({ ...env, ELEVENLABS_API_KEY: undefined }), "off"); a.equal(await code({ ...env, VOICE_DESK: undefined }), "off"); a.equal(await code({ ...env, VOICE_DESK: { getByName: () => ({ speak: async () => { throw new Error("x"); } }) } }), "unavailable"); a.equal(calls.length, 0);
});
t("入口: 好きな文を読み上げさせられる URL はない", async () => {
  const calls = eleven(), { env } = makeDesk(); env.ASSETS = { fetch: async () => new Response("page") };
  for (const path of ["/voice", "/api/voice", "/games/voice/speak"]) a.equal((await arena.fetch(new Request(`https://arena.test${path}?text=x`, { method: "POST", body: '{"text":"x"}' }), env)).status, 404); a.equal(calls.length, 0);
});
