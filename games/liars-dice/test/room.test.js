// 部屋の作成から決着までを、Worker の入口を通して確かめる。
import t, { mock, beforeEach, afterEach } from "node:test";
import a from "node:assert/strict";
import { BASE, ai, human, makeRoom, makeServer, program } from "./helpers.js";
import { sameToken, newToken } from "../src/http.js";

const KEY = "test-key-not-real";
const other = (s) => (s === "blue" ? "red" : "blue");
const realFetch = globalThis.fetch;
let logs = [];
beforeEach(() => { mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_800_000_000_000 }); logs = []; for (const k of ["log", "warn", "error"]) mock.method(console, k, (...x) => logs.push(x.join(" "))); });
afterEach(() => { mock.timers.reset(); mock.restoreAll(); globalThis.fetch = realFetch; });

const reply = (move, ms = 0) => { mock.timers.setTime(Date.now() + ms); return Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: typeof move === "string" ? move : JSON.stringify(move) }] }); };
// 指示文を読んで、2個以上の宣言ならダウト、そうでなければ最も低い宣言をする作り物の Claude
function mockClaude(ms = 1200) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body), prompt = body.messages[0].content; calls.push({ url, init, body, prompt });
    const cur = prompt.match(/いまの宣言「(\d)が(\d)個以上」/), low = prompt.split("# いま言える宣言")[1].match(/^(\d)の目: (\d)個=/m);
    return reply(cur && (+cur[2] >= 2 || !low) ? { think: "読み切った", action: "doubt", count: 0, face: 0, say: "ダウト" } : { think: "様子見", action: "bid", face: +low[1], count: +low[2], say: "どうだ" }, ms);
  };
  return calls;
}
async function finish(room, max = 200) { for (let i = 0; i < max; i++) { const v = await room.state("spectator"); if (v.phase === "match_over") return v; await room.ring(); } throw new Error("終わらない"); }

t("部屋の作成: 128bit の番号とトークン、役割ごとの3つのURL", async () => {
  const s = makeServer(), r = await makeRoom(s, { mode: "dice", blue: human("たろう"), red: program("ロボ") });
  const all = [r.roomId, ...Object.values(r.tokens)]; a.equal(new Set(all).size, 4); for (const x of all) a.match(x, /^[\w-]{22}$/);
  for (const role of ["spectator", "blue", "red"]) a.equal(r.made.urls[role], `https://dice.test${BASE}/r/${r.roomId}/${role}#${r.tokens[role]}`);
  const v = await r.state("blue"); a.equal(v.phase, "lobby"); a.equal(v.mode, "dice"); a.equal(v.players.blue.name, "たろう"); a.equal(v.players.red.kind, "program");
});
t("トークン: 違う・空・別の役割・別の部屋のものは、どの入口でも断る", async () => {
  const s = makeServer(), r = await makeRoom(s), r2 = await makeRoom(s);
  for (const [role, token] of [["blue", "x"], ["blue", ""], ["blue", r.tokens.red], ["blue", r.tokens.spectator], ["spectator", r.tokens.blue], ["blue", r2.tokens.blue], ["host", r.tokens.blue], ["__proto__", ""], ["constructor", "x"]]) {
    a.equal((await r.raw("GET", "state", role, token)).status, 401); a.equal((await r.raw("POST", "start", role, token, {})).status, 401); a.equal((await r.socket(role, token)).status, 401);
  }
  a.equal((await s.call("GET", `/api/rooms/${newToken()}/state?role=blue&token=${r.tokens.blue}`)).status, 404);
  const t1 = newToken(); a.ok(sameToken(t1, t1)); for (const x of [t1 + "a", t1.slice(1), "", null, undefined]) a.ok(!sameToken(x, t1)); a.ok(!sameToken("", ""));
});
t("入口: 知らない道・違う方法・壊れた本文・長すぎる本文・WebSocket でない接続を断る", async () => {
  const s = makeServer(), r = await makeRoom(s);
  a.equal((await s.call("GET", "/api/rooms")).status, 405); a.equal((await s.call("GET", "/api/nothing")).status, 404); a.equal((await s.call("POST", `/api/rooms/${r.roomId}/create`, {})).status, 404);
  a.equal((await r.raw("GET", "start", "blue")).status, 405); a.equal((await s.call("POST", "/api/rooms", "{")).status, 400); a.equal((await s.call("POST", "/api/rooms", { blue: { strategy: "あ".repeat(30000) } })).status, 413);
  a.equal((await s.call("GET", `/ws/rooms/${r.roomId}?role=blue&token=${r.tokens.blue}`)).status, 426); a.equal((await s.call("GET", "/r/x/blue")).text, `page ${BASE}/`);
});
t("設定: 自分の分だけ変えられ、字数を超えると断る。ホストは両方とルールを変えられる", async () => {
  const r = await makeRoom(makeServer());
  a.equal((await r.post("blue", "config", { name: "あ".repeat(16), kind: "human", strategy: "い".repeat(1000) })).status, 200);
  for (const bad of [{ name: "あ".repeat(17) }, { strategy: "い".repeat(1001) }, { kind: "robot" }, { name: 5 }]) a.equal((await r.post("blue", "config", bad)).status, 400);
  for (const no of [{ mode: "dice" }, { red: { name: "乗っ取り" } }]) a.equal((await r.post("blue", "config", no)).status, 403);
  a.equal((await r.post("spectator", "config", { mode: "dice", red: { name: "\u202e 新しい\n名前 ", kind: "program" } })).status, 200);
  const v = await r.state("spectator"); a.deepEqual([v.mode, v.players.red.name, v.players.red.kind, v.players.blue.name], ["dice", "新しい 名前", "program", "あ".repeat(16)]);
  await r.post("spectator", "start"); a.equal((await r.post("blue", "config", { name: "後から" })).status, 409); a.equal((await r.post("spectator", "start")).status, 409);
});
t("開始: 人どうしは両方の準備がそろってから。AI の側も、画面を開いている間は待つ", async () => {
  let r = await makeRoom(makeServer(), { blue: human("A"), red: human("B") });
  a.equal((await r.post("blue", "start")).body.phase, "lobby"); a.equal((await r.state("red")).players.blue.ready, true); a.equal((await r.post("red", "start")).body.phase, "bidding");
  r = await makeRoom(makeServer(), { blue: human("A"), red: ai("B") }); a.equal((await r.post("blue", "start")).body.phase, "bidding");
  r = await makeRoom(makeServer(), { blue: human("A"), red: ai("B") }); await r.socket("red"); a.equal((await r.post("blue", "start")).body.phase, "lobby"); a.equal((await r.post("red", "start")).body.phase, "bidding");
});
t("人対人: 決着まで進み、手番・反則・代理の手を断り、相手の出目は最後まで届かない", async () => {
  const r = await makeRoom(makeServer(), { blue: human("A"), red: human("B") }); a.equal((await r.move("blue", { action: "bid", count: 1, face: 1 })).body.error.code, "not_started");
  await r.post("spectator", "start"); let rounds = 0;
  for (;;) {
    let v = await r.state("spectator"); if (v.phase === "match_over") break;
    const first = v.game.turn, foe = other(first); a.equal(r.ctx.alarmAt, null);
    a.equal((await r.move(foe, { action: "bid", count: 1, face: 1 })).body.error.code, "not_your_turn"); a.equal((await r.move(first, { action: "doubt" })).status, 400); a.equal((await r.move("spectator", { action: "bid", count: 1, face: 1 })).status, 403);
    const mine = (await r.move(first, { action: "bid", count: 6, face: 6, say: "全部6だ", think: "人の本音は受け取らない" })).body; a.equal(mine.game.dice[foe], null); a.equal(mine.game.bids[0].think, "");
    const seen = await r.state(foe); a.equal(seen.game.dice[first], null); a.ok(!("truth" in seen.game.bids[0])); a.equal(seen.options.low, null); a.equal(seen.options.canDoubt, true);
    a.equal((await r.move(foe, { action: "bid", count: 6, face: 6 })).body.error.code, "not_higher");
    v = (await r.move(foe, { action: "doubt" })).body; rounds++;
    a.ok(v.game.dice[first]); if (v.phase === "reveal") { a.equal(r.ctx.alarmAt - Date.now(), 2500); await r.ring(); }
  }
  const v = await r.state("blue"); a.equal(v.stats.totalMoves, rounds * 2); a.equal(v.stats.totalRounds, rounds); a.equal(v.stats.durationMs, (rounds - 1) * 2500); a.equal(v.stats.aiStats.calls, 0); a.equal(r.ctx.alarmAt, null);
});
t("練習プログラム同士: alarm だけで決着まで進む。間隔は700ms。途中で休止しても続く", async () => {
  for (const mode of ["rounds", "dice"]) for (let i = 0; i < 20; i++) {
    const r = await makeRoom(makeServer(), { mode, blue: program("A"), red: program("B") }); await r.post("spectator", "start"); await r.ring();
    let v = await r.state("spectator"); a.equal(v.game.bids.length, 1); a.equal(r.ctx.alarmAt - Date.now(), 700);
    r.restart(); v = await finish(r); a.equal(v.stats.totalRounds, v.game.history.length); a.ok(v.game.winner); a.equal(v.stats.aiStats.fallbacks, 0); a.equal(r.ctx.alarmAt, null);
  }
});
t("alarm が早く来ても、予約がないのに来ても、手は進まない。予約が消えたら入れ直す", async () => {
  const r = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }); await r.obj.alarm(); await r.post("spectator", "start");
  await r.obj.alarm(); a.equal((await r.state("spectator")).game.bids.length, 0); r.ctx.alarmAt = null; await r.state("blue"); a.ok(r.ctx.alarmAt > Date.now());
});
t("WebSocket: 接続直後に役割ごとの状態が届き、手のたびに更新され、プレイヤーには秘密が混ざらない", async () => {
  const r = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }), ws = {};
  for (const role of ["spectator", "blue", "red"]) { const res = await r.socket(role); a.equal(res.status, 101); ws[role] = res.webSocket; a.equal(ws[role].received[0].view.role, role); }
  a.deepEqual(ws.spectator.received.at(-1).view.players.red.connected, true); await r.post("spectator", "start"); await finish(r);
  for (const side of ["blue", "red"]) for (const { view: v } of ws[side].received) {
    a.equal(v.role, side); for (const x of v.game ? [...v.game.bids, ...v.game.history.flatMap((h) => [...h.bids, h.challenge])] : []) a.equal("think" in x, x.by === side);
    if (v.phase !== "bidding") continue; a.equal(v.game.dice[other(side)], null);
    for (const b of v.game.bids) a.ok(!("truth" in b) && !("actual" in b) && (b.by === side || !("think" in b)));
  }
  a.ok(ws.spectator.received.some(({ view: v }) => v.phase === "bidding" && v.game.dice.blue && v.game.dice.red)); a.equal(ws.blue.received.at(-1).view.phase, "match_over");
  const n = ws.red.received.length; await r.obj.webSocketMessage(ws.red.peer, "sync"); a.equal(ws.red.received.length, n + 1); await r.obj.webSocketMessage(ws.red.peer, "{壊れた"); a.equal(ws.red.received.length, n + 1);
  await r.obj.webSocketClose(ws.red.peer); a.equal(ws.spectator.received.at(-1).view.players.red.connected, false);
});
t("AI 対 AI: 決着まで進み、呼び出しの形と計測が正しく、作戦は本人の指示文にだけ入る", async () => {
  const calls = mockClaude(1200), r = await makeRoom(makeServer({ ANTHROPIC_API_KEY: KEY }), { blue: ai("蒼", "青の作戦文"), red: ai("紅", "赤の作戦文") });
  await r.post("spectator", "start"); const v = await finish(r), s = v.stats.aiStats;
  a.equal(calls[0].url, "https://api.anthropic.com/v1/messages"); a.equal(calls[0].init.headers["anthropic-version"], "2023-06-01"); a.equal(calls[0].body.model, "claude-haiku-5-5"); a.equal(calls[0].body.max_tokens, 256);
  for (const c of calls) a.ok(c.prompt.includes("青の作戦文") !== c.prompt.includes("赤の作戦文"));
  a.equal(s.calls, calls.length); a.equal(s.calls, v.stats.totalMoves); a.deepEqual([s.fallbacks, s.avgLatencyMs, s.minLatencyMs, s.maxLatencyMs, s.totalLatencyMs], [0, 1200, 1200, 1200, 1200 * calls.length]);
  a.equal(v.aiUsage.used, calls.length); a.ok(v.stats.durationMs > 0); a.equal(v.game.history[0].bids[0].think, "様子見");
});
t("AI の失敗: キー無し・HTTPエラー・通信断・時間切れ・拒否は、理由を残して練習プログラムが代打ち", async () => {
  const cases = [
    ["APIキー未設定", {}, null, 0], ["APIエラー（529）", { ANTHROPIC_API_KEY: KEY }, async () => new Response(`secret detail ${KEY}`, { status: 529 }), 1], ["通信エラー", { ANTHROPIC_API_KEY: KEY }, async () => { throw new TypeError(KEY); }, 1],
    ["時間切れ", { ANTHROPIC_API_KEY: KEY }, (_u, { signal }) => new Promise((_, no) => { signal.addEventListener("abort", () => no(new Error("aborted"))); queueMicrotask(() => mock.timers.tick(15000)); }), 1],
    ["AIが回答を控えた", { ANTHROPIC_API_KEY: KEY }, async () => Response.json({ stop_reason: "refusal", content: [] }), 1],
  ];
  for (const [reason, vars, fake, calls] of cases) {
    globalThis.fetch = fake || (async () => { throw new Error("呼んではいけない"); });
    const r = await makeRoom(makeServer(vars), { blue: ai("A"), red: ai("B") }); await r.post("spectator", "start"); await r.ring();
    const v = await r.state("spectator"); a.deepEqual(v.game.bids[0].auto, { fallback: true, replaced: false, reason }); a.deepEqual([v.stats.aiStats.calls, v.stats.aiStats.fallbacks], [calls, 1]);
    if (reason === "時間切れ") a.equal(v.stats.aiStats.maxLatencyMs, 15000);
    a.equal((await finish(r)).phase, "match_over"); a.ok(!JSON.stringify(await r.state("spectator")).includes(KEY));
  }
  a.ok(logs.length); for (const l of logs) a.ok(!l.includes(KEY) && !l.includes("secret detail"));
});
t("AI の反則: 1回やり直し、2回続けば最も低い宣言に置き換える。代打ちとは別に数える", async () => {
  let n = 0; globalThis.fetch = async () => { n++; return reply(n % 2 ? "JSONではない" : { action: "bid", count: 9, face: 9, say: "勢い" }); };
  const r = await makeRoom(makeServer({ ANTHROPIC_API_KEY: KEY }), { blue: ai("A"), red: ai("B") }); await r.post("spectator", "start"); await r.ring();
  const v = await r.state("spectator"), b = v.game.bids[0]; a.equal(n, 2); a.deepEqual([b.count, b.face, b.say, b.think, b.auto.replaced, b.auto.fallback], [1, 1, "", "", true, false]); a.deepEqual([v.stats.aiStats.calls, v.stats.aiStats.fallbacks], [2, 0]);
});
t("AI の呼び出し上限: 部屋ごとに保存され、休止や再戦をしても超えない", async () => {
  const calls = mockClaude(10), r = await makeRoom(makeServer({ ANTHROPIC_API_KEY: KEY, AI_CALL_LIMIT_PER_ROOM: "3" }), { blue: ai("A"), red: ai("B") });
  await r.post("spectator", "start"); await r.ring(); await r.ring(); r.restart(); let v = await finish(r);
  a.equal(calls.length, 3); a.equal(v.aiUsage.used, 3); a.equal(v.aiUsage.limit, 3); a.ok(v.stats.aiStats.fallbacks > 0);
  a.ok(v.game.history.flatMap((h) => [...h.bids, h.challenge]).some((x) => x.auto?.reason === "この部屋のAI呼び出し上限"));
  r.restart(); await r.post("blue", "rematch"); v = await finish(r); a.equal(calls.length, 3); a.equal(v.stats.aiStats.calls, 0); a.equal(v.matchNo, 2);
});
t("古い操作: 違う場面を見て送った手や、送り直しで二重に届いた手は 409 で断り、何も進めない", async () => {
  const r = await makeRoom(makeServer(), { blue: human("A"), red: human("B") }); await r.post("spectator", "start");
  const { rev, game } = await r.state("spectator"), first = game.turn, bid = { action: "bid", count: 1, face: 1 };
  for (const old of [rev - 1, rev + 1]) { const x = await r.move(first, { ...bid, rev: old }); a.deepEqual([x.status, x.body.error.code], [409, "stale"]); }
  a.equal((await r.move(first, { ...bid, rev })).status, 200);
  for (const [who, move] of [[first, bid], [other(first), { action: "doubt" }]]) { const x = await r.move(who, { ...move, rev }); a.deepEqual([x.status, x.body.error.code], [409, "stale"]); }
  const v = await r.state("spectator"); a.deepEqual([v.phase, v.rev, v.game.bids.length], ["bidding", rev + 1, 1]);
});
t("人の手の形: 型が違うもの、rev がないものは、すべて 400 で断る", async () => {
  const r = await makeRoom(makeServer(), { blue: human("A"), red: human("B") }); await r.post("spectator", "start");
  const { rev, game } = await r.state("spectator"), first = game.turn, bid = { action: "bid", count: 1, face: 1 };
  for (const x of [{}, { action: 5 }, { action: null }, { action: { toString: 1 } }, { action: ["bid"], count: 1, face: 1 }, { action: "fold" }, { action: "bid" }, { ...bid, count: "1" }, { ...bid, count: 1.5 }, { ...bid, count: [1] }, { ...bid, face: null }, { ...bid, face: true }, { ...bid, say: {} }, { ...bid, say: 5 }, { ...bid, rev: String(rev) }, { ...bid, rev: null }]) {
    const res = await r.move(first, x); a.deepEqual([res.status, res.body.error.code], [400, "bad_move"], JSON.stringify(x));
  }
  a.equal((await r.post(first, "move", bid)).body.error.code, "bad_move"); a.equal((await r.post(first, "move", `{"action":"bid","count":1e999,"face":1,"rev":${rev}}`)).body.error.code, "bad_move");
  a.equal((await r.state(first)).game.bids.length, 0); a.equal((await r.move(first, bid)).status, 200);
});
t("人の手の余分な項目: think などに何が入っていても 500 にせず、読まずに捨てる", async () => {
  for (const think of [{ toString: 1, valueOf: 1 }, { toString: null, valueOf: null }, [{ toString: 1, valueOf: 1 }], {}, 5, null, "本音"]) {
    const r = await makeRoom(makeServer(), { blue: human("A"), red: human("B") }); await r.post("spectator", "start");
    const first = (await r.state("spectator")).game.turn, extra = { think, auto: { fallback: true }, truth: true };
    for (const [who, move] of [[first, { action: "bid", count: 6, face: 6, say: "どうだ" }], [other(first), { action: "doubt" }]]) a.equal((await r.move(who, { ...move, ...extra })).status, 200, JSON.stringify(think));
    const { bids, challenge } = (await r.state("spectator")).game.history[0]; a.deepEqual([bids[0].say, bids[0].think, challenge.think], ["どうだ", "", ""]); a.ok(!bids[0].auto && !challenge.auto);
  }
});
t("試合前の切断: 待っていた相手が出ていけば始まる。準備がまだの人間や、残っている画面があれば待つ", async () => {
  for (const how of ["webSocketClose", "webSocketError"]) {
    const r = await makeRoom(makeServer(), { blue: human("A"), red: ai("B") }), tabs = [(await r.socket("red")).webSocket, (await r.socket("red")).webSocket], seat = (await r.socket("blue")).webSocket;
    a.equal((await r.post("blue", "start")).body.phase, "lobby"); await r.obj[how](tabs[0].peer); a.equal((await r.state("blue")).phase, "lobby");
    await r.obj[how](tabs[1].peer); a.equal((await r.state("blue")).phase, "bidding"); a.equal(seat.received.at(-1).view.phase, "bidding");
  }
  let r = await makeRoom(makeServer(), { blue: human("A"), red: human("B") }), ws = (await r.socket("red")).webSocket; await r.post("blue", "start"); await r.obj.webSocketClose(ws.peer); a.equal((await r.state("blue")).phase, "lobby");
  r = await makeRoom(makeServer(), { blue: ai("A"), red: ai("B") }); ws = (await r.socket("red")).webSocket; await r.obj.webSocketClose(ws.peer); a.equal((await r.state("blue")).phase, "lobby"); // だれも準備完了を押していない
});
t("進行の復旧: 予約が消えた時も、時刻を過ぎて動かない時も、sync や state の問い合わせで入れ直して最後まで進む", async () => {
  const r = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }), ws = (await r.socket("blue")).webSocket; await r.post("spectator", "start"); const at = r.ctx.alarmAt;
  const ask = { sync: () => r.obj.webSocketMessage(ws.peer, "sync"), state: () => r.state("blue") };
  for (const how of ["sync", "state"]) { r.ctx.alarmAt = null; await ask[how](); a.equal(r.ctx.alarmAt, at, how); }
  mock.timers.tick(at - Date.now() + 2000); await ask.sync(); a.equal(r.ctx.alarmAt, at); // 少しの遅れでは触らない
  mock.timers.tick(2000); for (const how of ["sync", "state"]) { r.ctx.alarmAt = Date.now() + 60000; await ask[how](); a.equal(r.ctx.alarmAt, Date.now(), how); }
  a.equal((await finish(r)).phase, "match_over"); await ask.sync(); a.equal(r.ctx.alarmAt, null);
});
t("AI を呼んでいる途中で落ちても、部屋の合計と試合の記録がずれない", async () => {
  const r = await makeRoom(makeServer({ ANTHROPIC_API_KEY: KEY }), { blue: ai("A"), red: ai("B") }); await r.post("spectator", "start");
  const called = new Promise((ok) => { globalThis.fetch = () => { ok(); return new Promise(() => {}); }; }); // 返事が来ないまま落ちる
  mock.timers.tick(r.ctx.alarmAt - Date.now()); r.ctx.alarmAt = null; r.obj.alarm(); await called; r.restart();
  let v = await r.state("spectator"); a.deepEqual([v.aiUsage.used, v.stats.aiStats.calls, v.game.bids.length], [1, 1, 0]); a.equal(r.ctx.alarmAt, Date.now());
  const calls = mockClaude(10); v = await finish(r); a.ok(calls.length); a.deepEqual([v.aiUsage.used, v.stats.aiStats.calls], [calls.length + 1, calls.length + 1]);
});
t("全体の上限: 1日の呼び出しを全部の部屋で合計し、届いたら代打ちで試合を続け、日付が変わると戻る", async () => {
  const calls = mockClaude(10), s = makeServer({ ANTHROPIC_API_KEY: KEY, AI_DAILY_LIMIT_GLOBAL: "3" }), cast = { blue: ai("A"), red: ai("B") }, r1 = await makeRoom(s, cast), r2 = await makeRoom(s, cast);
  const reasons = (v) => new Set(v.game.history.flatMap((h) => [...h.bids, h.challenge]).map((x) => x.auto?.reason));
  await r1.post("spectator", "start"); await r1.ring(); await r1.ring(); await r2.post("spectator", "start"); await r2.ring(); a.equal(calls.length, 3); // 2回 + 1回
  for (const [r, used] of [[r1, 2], [r2, 1]]) { const v = await finish(r); a.equal(v.aiUsage.used, used); a.ok(v.stats.aiStats.fallbacks > 0); a.ok(reasons(v).has("全体の1日のAI呼び出し上限")); }
  a.equal(calls.length, 3);
  mock.timers.setTime(Date.now() + 86_400_000); await r2.post("spectator", "rematch"); await finish(r2); a.equal(calls.length, 6);
  a.deepEqual(s.open("__global_quota__").ctx.db.prepare("SELECT used FROM quota").all().map((x) => x.used), [3]); // 前の日の分は残さない
  a.equal((await s.call("GET", "/api/rooms/__global_quota__/state?role=spectator&token=")).status, 404);
});
t("全体の回数を確認できない時は、AI を呼ばずに代打ちで続ける", async () => {
  const calls = mockClaude(10), s = makeServer({ ANTHROPIC_API_KEY: KEY }), real = s.env.LIARS_DICE_ROOM; s.env.LIARS_DICE_ROOM = { getByName: (name) => (name === "__global_quota__" ? { takeDailyCall: async () => { throw new Error("down"); } } : real.getByName(name)) };
  const r = await makeRoom(s, { blue: ai("A"), red: ai("B") }); await r.post("spectator", "start"); const v = await finish(r);
  a.equal(calls.length, 0); a.equal(v.aiUsage.used, 0); a.equal(v.game.history[0].bids[0].auto.reason, "AI呼び出し回数を確認できない");
});
t("設定: 観戦者と本人が別の項目を同時に変えても、両方が残る", async () => {
  const r = await makeRoom(makeServer(), { blue: ai("A", "元の作戦") });
  await Promise.all([r.post("spectator", "config", { blue: { kind: "human" } }), r.post("blue", "config", { strategy: "新しい作戦" }), r.post("spectator", "config", { mode: "dice" })]);
  const v = await r.state("blue"); a.deepEqual([v.mode, v.players.blue.name, v.players.blue.kind, v.players.blue.strategy], ["dice", "A", "human", "新しい作戦"]);
});
t("再戦: 試合が終わるまでは断る。同じURLのまま、すぐ次の試合か、作戦を直す画面へ", async () => {
  const r = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }); a.equal((await r.post("blue", "rematch")).status, 409); await r.post("spectator", "start"); a.equal((await r.post("blue", "rematch")).status, 409); await finish(r);
  let v = (await r.post("red", "rematch")).body; a.deepEqual([v.phase, v.matchNo, v.game.round, v.game.history.length, v.stats.totalMoves], ["bidding", 2, 1, 0, 0]); await finish(r);
  v = (await r.post("blue", "rematch", { edit: true })).body; a.deepEqual([v.phase, v.game, v.stats], ["lobby", null, null]); a.equal((await r.post("blue", "config", { strategy: "練り直した" })).body.players.blue.strategy, "練り直した"); a.equal(r.ctx.alarmAt, null);
});
