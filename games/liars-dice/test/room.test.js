// 部屋の作成から決着までを、Worker の入口を通して確かめる。
import t, { mock, beforeEach, afterEach } from "node:test";
import a from "node:assert/strict";
import { BASE, ai, human, makeRoom, makeServer, program } from "./helpers.js";
import { sameToken, newToken } from "../src/http.js";
import { revealPlan } from "../public/reveal.js";

const { KEEP_MS, MAX_AUDIENCE, MAX_WAITING, TOUCH_MS, gapOf } = await import("../src/room.js"); // helpers.js の差し替えの後に読む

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

// 次の1手がない時の alarm は、保存期限の時刻だけに予約してある
const idle = (r, why) => { a.equal(r.obj.room.nextAt, null, why); a.equal(r.ctx.alarmAt, r.obj.room.usedAt + KEEP_MS + TOUCH_MS, why); };
// 次に始まる試合への予想
const ballot = (r, voter, side) => r.post("audience", "vote", { voter, side, match: (r.obj.room?.matchNo ?? 0) + 1 });

t("部屋の作成: 128bit の番号とトークン、役割ごとの3つのURLと、鍵のない観客用のURL", async () => {
  const s = makeServer(), r = await makeRoom(s, { mode: "dice", blue: human("たろう"), red: program("ロボ") });
  const all = [r.roomId, ...Object.values(r.tokens)]; a.equal(new Set(all).size, 4); for (const x of all) a.match(x, /^[\w-]{22}$/);
  for (const role of ["spectator", "blue", "red"]) a.equal(r.made.urls[role], `https://dice.test${BASE}/r/${r.roomId}/${role}#${r.tokens[role]}`);
  a.equal(r.made.urls.vote, `https://dice.test${BASE}/r/${r.roomId}/vote`); idle(r);
  const v = await r.state("blue"); a.equal(v.phase, "lobby"); a.equal(v.mode, "dice"); a.equal(v.players.blue.name, "たろう"); a.equal(v.players.red.kind, "program");
});
t("トークン: 違う・空・別の役割・別の部屋のものは、どの入口でも断る", async () => {
  const s = makeServer(), r = await makeRoom(s), r2 = await makeRoom(s);
  for (const [role, token] of [["blue", "x"], ["blue", ""], ["blue", r.tokens.red], ["blue", r.tokens.spectator], ["spectator", r.tokens.blue], ["blue", r2.tokens.blue], ["host", r.tokens.blue], ["__proto__", ""], ["constructor", "x"]]) {
    a.equal((await r.send("GET", "state", role, token)).status, 401); a.equal((await r.send("POST", "start", role, token, {})).status, 401);
    const ws = await r.socket(role, token); a.deepEqual([ws.code, ws.received], [4401, []]);
  }
  for (const headers of [{}, { authorization: r.tokens.blue }, { authorization: `Basic ${r.tokens.blue}` }]) a.equal((await s.call("GET", `/api/rooms/${r.roomId}/state?role=blue`, undefined, headers)).status, 401);
  a.equal((await s.call("GET", `/api/rooms/${newToken()}/state?role=blue`, undefined, { authorization: `Bearer ${r.tokens.blue}` })).status, 404);
  const t1 = newToken(); a.ok(sameToken(t1, t1)); for (const x of [t1 + "a", t1.slice(1), "", null, undefined]) a.ok(!sameToken(x, t1)); a.ok(!sameToken("", ""));
});
t("入口: 知らない道・違う方法・壊れた本文・長すぎる本文・WebSocket でない接続を断る", async () => {
  const s = makeServer(), r = await makeRoom(s);
  a.equal((await s.call("GET", "/api/rooms")).status, 405); a.equal((await s.call("GET", "/api/nothing")).status, 404); a.equal((await s.call("POST", `/api/rooms/${r.roomId}/create`, {})).status, 404);
  a.equal((await r.send("GET", "start", "blue")).status, 405); a.equal((await s.call("POST", "/api/rooms", "{")).status, 400); a.equal((await s.call("POST", "/api/rooms", { blue: { strategy: "あ".repeat(30000) } })).status, 413);
  a.equal((await s.call("GET", `/ws/rooms/${r.roomId}`)).status, 426); a.equal((await s.call("GET", "/r/x/blue")).text, `page ${BASE}/`);
});
t("鍵の渡し方: URL に鍵を載せる古い画面は、鍵が正しくても受け付けず、開き直すよう伝える", async () => {
  const s = makeServer(), r = await makeRoom(s), old = `?role=blue&token=${r.tokens.blue}`;
  for (const [method, action] of [["GET", "state"], ["POST", "start"]]) { const x = await s.call(method, `/api/rooms/${r.roomId}/${action}${old}`, method === "POST" ? {} : undefined); a.deepEqual([x.status, x.body.error.code], [401, "old_client"]); a.match(x.body.error.message, /再読み込み/); }
  a.equal((await s.call("GET", `/ws/rooms/${r.roomId}${old}`, undefined, { upgrade: "websocket" })).status, 401);
  // 新しい画面でも、名乗らない限り何も届かず、人数にも数えない
  const ws = await r.knock(); await r.post("spectator", "config", { mode: "dice" });
  a.deepEqual(ws.received, []); a.equal((await r.state("red")).players.blue.connected, false); await r.obj.webSocketMessage(ws.peer, "sync"); a.equal(ws.code, 4401);
});
t("WebSocket の名乗り: 読めないもの・長すぎるもの・形の違うものは、何も渡さずに切る。名乗った役割は休止しても残る", async () => {
  const r = await makeRoom(makeServer()), hello = { type: "hello", role: "blue", token: r.tokens.blue };
  for (const text of ["", "{", "null", "[]", new ArrayBuffer(8), JSON.stringify({ ...hello, type: "hi" }), JSON.stringify({ ...hello, role: "constructor" }), JSON.stringify({ ...hello, token: undefined }), JSON.stringify({ ...hello, pad: "x".repeat(200) })]) { const ws = await r.knock(); await r.obj.webSocketMessage(ws.peer, text); a.deepEqual([ws.code, ws.received], [4401, []], String(text)); }
  const ws = await r.socket("blue"); r.restart(); await r.obj.webSocketMessage(ws.peer, "sync"); a.deepEqual([ws.received.length, ws.received.at(-1).view.role, ws.received.at(-1).view.players.blue.connected], [2, "blue", true]);
});
t("名乗らない接続: 50本までで、古いものから切る。15秒を過ぎたものも、次の接続の時に切る。使っている画面は切らない", async () => {
  const r = await makeRoom(makeServer()), used = await r.socket("blue"), first = await r.knock(); mock.timers.tick(1);
  for (let i = 1; i < MAX_WAITING; i++) await r.knock(); a.equal(first.code, null); await r.knock(); a.equal(first.code, 4408); a.equal(used.code, null);
  const slow = await r.knock(); mock.timers.tick(15001); await r.obj.webSocketMessage(slow.peer, JSON.stringify({ type: "hello", role: "blue", token: r.tokens.blue })); a.deepEqual([slow.code, slow.received], [4408, []]); // 遅すぎる名乗りは、鍵が正しくても切る
  const late = await r.knock(); a.equal(r.ctx.getWebSockets().length, 2); a.deepEqual([used.code, late.code], [null, null]);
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
  const r = await makeRoom(makeServer(), { blue: human("A"), red: human("B"), tricks: { cups: false } }); a.equal((await r.move("blue", { action: "bid", count: 1, face: 1 })).body.error.code, "not_started");
  await r.post("spectator", "start"); let rounds = 0;
  for (;;) {
    let v = await r.state("spectator"); if (v.phase === "match_over") break;
    const first = v.game.turn, foe = other(first); idle(r);
    a.equal((await r.move(foe, { action: "bid", count: 1, face: 1 })).body.error.code, "not_your_turn"); a.equal((await r.move(first, { action: "doubt" })).status, 400); a.equal((await r.move("spectator", { action: "bid", count: 1, face: 1 })).status, 403);
    const mine = (await r.move(first, { action: "bid", count: 6, face: 6, say: "全部6だ", think: "人の本音は受け取らない" })).body; a.equal(mine.game.dice[foe], null); a.equal(mine.game.bids[0].think, "");
    const seen = await r.state(foe); a.equal(seen.game.dice[first], null); a.ok(!("truth" in seen.game.bids[0])); a.equal(seen.options.low, null); a.equal(seen.options.canDoubt, true);
    a.equal((await r.move(foe, { action: "bid", count: 6, face: 6 })).body.error.code, "not_higher");
    v = (await r.move(foe, { action: "doubt" })).body; rounds++;
    a.ok(v.game.dice[first]); if (v.phase === "reveal") { a.equal(r.ctx.alarmAt - Date.now(), 6600); a.equal(v.since, 0); await r.ring(); }
  }
  const v = await r.state("blue"); a.equal(v.stats.totalMoves, rounds * 2); a.equal(v.stats.totalRounds, rounds); a.equal(v.stats.durationMs, (rounds - 1) * 6600); a.equal(v.stats.aiStats.calls, 0); idle(r);
});
t("練習プログラム同士: alarm だけで決着まで進む。だれも観戦していなければ、間隔は1.5秒。途中で休止しても続く", async () => {
  for (const mode of ["rounds", "dice"]) for (let i = 0; i < 20; i++) {
    const r = await makeRoom(makeServer(), { mode, blue: program("A"), red: program("B") }); await r.post("spectator", "start"); await r.ring();
    let v = await r.state("spectator"); a.equal(v.game.bids.length, 1); a.equal(r.ctx.alarmAt - Date.now(), 1500);
    r.restart(); v = await finish(r); a.equal(v.stats.totalRounds, v.game.history.length); a.ok(v.game.winner); a.equal(v.stats.aiStats.fallbacks, 0); idle(r);
  }
});
t("宣言の間: 観戦画面が開いている間は2.5秒から始まり、宣言が進むほど3.5秒まで延びる。AI が早く答えても縮めない", async () => {
  const s = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }); await s.socket("spectator"); await s.post("spectator", "start"); await s.ring(); a.equal(s.ctx.alarmAt - Date.now(), 2750); a.deepEqual([0, 2, 4, 9].map(gapOf), [2500, 3000, 3500, 3500]);
  mockClaude(); const r = await makeRoom(makeServer({ ANTHROPIC_API_KEY: KEY }), { blue: ai("A"), red: ai("B") }); await r.socket("spectator"); await r.post("spectator", "start"); await r.ring(); const from = Date.now(); await r.ring(); a.equal((await r.state("spectator")).game.bids.length, 2); a.equal(Date.now() - from, 2750);
});
t("alarm が早く来ても、予約がないのに来ても、手は進まない。予約が消えたら入れ直す", async () => {
  const r = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }); await r.obj.alarm(); await r.post("spectator", "start");
  await r.obj.alarm(); a.equal((await r.state("spectator")).game.bids.length, 0); r.ctx.alarmAt = null; await r.state("blue"); a.ok(r.ctx.alarmAt > Date.now());
});
t("WebSocket: 接続直後に役割ごとの状態が届き、手のたびに更新され、プレイヤーには秘密が混ざらない", async () => {
  const r = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }), ws = {};
  for (const role of ["spectator", "blue", "red"]) { ws[role] = await r.socket(role); a.equal(ws[role].received[0].view.role, role); }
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
    const r = await makeRoom(makeServer(), { blue: human("A"), red: ai("B") }), tabs = [await r.socket("red"), await r.socket("red")], seat = await r.socket("blue");
    a.equal((await r.post("blue", "start")).body.phase, "lobby"); await r.obj[how](tabs[0].peer); a.equal((await r.state("blue")).phase, "lobby");
    await r.obj[how](tabs[1].peer); a.equal((await r.state("blue")).phase, "bidding"); a.equal(seat.received.at(-1).view.phase, "bidding");
  }
  let r = await makeRoom(makeServer(), { blue: human("A"), red: human("B") }), ws = await r.socket("red"); await r.post("blue", "start"); await r.obj.webSocketClose(ws.peer); a.equal((await r.state("blue")).phase, "lobby");
  r = await makeRoom(makeServer(), { blue: ai("A"), red: ai("B") }); ws = await r.socket("red"); await r.obj.webSocketClose(ws.peer); a.equal((await r.state("blue")).phase, "lobby"); // だれも準備完了を押していない
});
t("進行の復旧: 予約が消えた時も、時刻を過ぎて動かない時も、sync や state の問い合わせで入れ直して最後まで進む", async () => {
  const r = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }), ws = await r.socket("blue"); await r.post("spectator", "start"); const at = r.ctx.alarmAt;
  const ask = { sync: () => r.obj.webSocketMessage(ws.peer, "sync"), state: () => r.state("blue") };
  for (const how of ["sync", "state"]) { r.ctx.alarmAt = null; await ask[how](); a.equal(r.ctx.alarmAt, at, how); }
  mock.timers.tick(at - Date.now() + 2000); await ask.sync(); a.equal(r.ctx.alarmAt, at); // 少しの遅れでは触らない
  mock.timers.tick(2000); for (const how of ["sync", "state"]) { r.ctx.alarmAt = Date.now() + 60000; await ask[how](); a.equal(r.ctx.alarmAt, Date.now(), how); }
  a.equal((await finish(r)).phase, "match_over"); await ask.sync(); idle(r);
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
  a.equal((await s.call("GET", "/api/rooms/__global_quota__/state?role=spectator")).status, 404);
});
t("全体の回数を確認できない時は、AI を呼ばずに代打ちで続ける", async () => {
  const calls = mockClaude(10), s = makeServer({ ANTHROPIC_API_KEY: KEY }), real = s.env.LIARS_DICE_ROOM; s.env.LIARS_DICE_ROOM = { getByName: (name) => (name === "__global_quota__" ? { takeDailyCall: async () => { throw new Error("down"); } } : real.getByName(name)) };
  const r = await makeRoom(s, { blue: ai("A"), red: ai("B") }); await r.post("spectator", "start"); const v = await finish(r);
  a.equal(calls.length, 0); a.equal(v.aiUsage.used, 0); a.equal(v.game.history[0].bids[0].auto.reason, "AI呼び出し回数を確認できない");
});
t("いま1試合見る: 練習プログラムどうしの試合がすぐ始まり、観戦の鍵だけを渡す。1〜2時間で消え、設定を変えたら14日残る", async () => {
  for (const edit of [false, true]) {
    const s = makeServer(), { status, body } = await s.call("POST", "/api/watch", {}), [, id, token] = body.url.match(/^\/games\/liars-dice\/r\/([\w-]{22})\/spectator#([\w-]{22})$/); a.equal(status, 201); a.deepEqual(Object.keys(body), ["url"]);
    const { ctx, obj } = s.open(id), auth = { authorization: `Bearer ${token}` }, v = (await s.call("GET", `/api/rooms/${id}/state?role=spectator`, undefined, auth)).body; a.equal(v.phase, "bidding"); a.deepEqual([v.players.blue.kind, v.players.red.kind], ["program", "program"]); a.notEqual(v.players.blue.name, v.players.red.name);
    for (let i = 0; i < 200 && obj.room.game.phase !== "match_over"; i++) { mock.timers.tick(Math.max(0, ctx.alarmAt - Date.now())); await obj.alarm(); } a.equal(obj.room.game.phase, "match_over");
    if (edit) { const post = (action, data) => s.call("POST", `/api/rooms/${id}/${action}?role=spectator`, data, auth); await post("rematch", { edit: true }); a.equal((await post("config", { blue: { name: "自分" } })).status, 200); }
    a.equal(ctx.alarmAt - obj.room.usedAt, (edit ? KEEP_MS : 3_600_000) + TOUCH_MS);
  }
});
t("部屋を作る回数: 接続元ごとと全体の1日の上限で止まり、見本と対戦は別に数える。日付が変わると戻る。数えられない時は止めない", async () => {
  const s = makeServer({ ROOM_SOURCE_LIMIT: "2", ROOM_DAILY_LIMIT: "3" }), make = async (path, ip) => { const r = await s.call("POST", path, {}, { "cf-connecting-ip": ip }); return r.body.error?.code ?? r.status; };
  a.deepEqual([await make("/api/watch", "192.0.2.1"), await make("/api/watch", "192.0.2.1"), await make("/api/watch", "192.0.2.1"), await make("/api/watch", "192.0.2.2"), await make("/api/watch", "192.0.2.3")], [201, 201, "source_limit", 201, "daily_limit"]);
  a.deepEqual([await make("/api/rooms", "2001:db8:1:2:3::4"), await make("/api/rooms", "2001:db8:1:2:5::6"), await make("/api/rooms", "2001:db8:1:2:7::8")], [201, 201, "source_limit"]);
  mock.timers.setTime(Date.now() + 86_400_000); a.equal(await make("/api/watch", "192.0.2.1"), 201); a.equal(s.open("__global_quota__").ctx.db.prepare("SELECT count(*) AS n FROM made").get().n, 2, "前の日の接続元は残さない");
  const real = s.env.LIARS_DICE_ROOM; s.env.LIARS_DICE_ROOM = { getByName: (name) => (name === "__global_quota__" ? { takeRoom: async () => { throw new Error("down"); } } : real.getByName(name)) }; for (let i = 0; i < 4; i++) a.equal(await make("/api/rooms", "192.0.2.1"), 201);
  const venue = makeServer(); for (let i = 0; i < 300; i++) a.equal((await venue.call("POST", "/api/watch", {}, { "cf-connecting-ip": "192.0.2.9" })).status, 201);
});
t("仕掛け: 最初はオン。観戦者だけが変えられ、全員の画面に届く。開ける長さの分だけ、次のラウンドまでと、観客への答えを遅らせる", async () => {
  const s = makeServer(), r = await makeRoom(s, { blue: program("A"), red: program("B") }), on = { cups: true, tower: true }; for (const role of ["spectator", "blue"]) a.deepEqual((await r.state(role)).tricks, on);
  a.equal((await r.post("spectator", "config", { tricks: { cups: "はい" } })).status, 400); await r.post("blue", "config", { tricks: { tower: false } }); a.deepEqual((await r.state("red")).tricks, on);
  a.deepEqual((await r.post("spectator", "config", { tricks: { tower: false } })).body.tricks, { cups: true, tower: false }); delete r.obj.room.config.tricks; a.deepEqual((await r.state("red")).tricks, on, "仕掛けができる前に作られた部屋");
  await r.post("spectator", "start"); while (r.obj.room.game.phase === "bidding") await r.ring();
  const h = r.obj.room.game.history[0], plan = revealPlan({ dice: h.dice, bid: h.bids.at(-1), say: h.challenge.say, tricks: on }); a.equal(r.ctx.alarmAt - Date.now(), plan.next); a.deepEqual((await r.send("GET", "state", "audience", null)).body.story.doubt.wait, plan.at.slice(2));
});
t("席を外した人の代わり: 観戦者だけが、いまの場面を1手だけ進められる。戻れば本人が続けられる", async () => {
  const r = await makeRoom(makeServer(), { blue: human("A"), red: human("B") }), go = (role, rev) => r.post(role, "standin", { rev }); a.equal((await go("spectator", 1)).status, 409); await r.post("spectator", "start");
  const { rev, game } = await r.state("spectator"), foe = other(game.turn); for (const role of ["blue", "red"]) a.equal((await go(role, rev)).status, 403); a.equal((await go("spectator", rev - 1)).status, 409);
  const v = (await go("spectator", rev)).body; a.equal(v.game.bids.length, 1); a.equal(v.game.bids[0].auto.reason, "席を外している"); a.equal((await go("spectator", rev)).status, 409, "2度押しで2手進まない");
  a.equal((await r.move(foe, { action: "doubt" })).status, 200);
  const p = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }); await p.post("spectator", "start"); a.equal((await p.post("spectator", "standin", { rev: (await p.state("spectator")).rev })).status, 409);
});
t("設定: 観戦者と本人が別の項目を同時に変えても、両方が残る", async () => {
  const r = await makeRoom(makeServer(), { blue: ai("A", "元の作戦") });
  await Promise.all([r.post("spectator", "config", { blue: { kind: "human" } }), r.post("blue", "config", { strategy: "新しい作戦" }), r.post("spectator", "config", { mode: "dice" })]);
  const v = await r.state("blue"); a.deepEqual([v.mode, v.players.blue.name, v.players.blue.kind, v.players.blue.strategy], ["dice", "A", "human", "新しい作戦"]);
});
t("再戦: 試合が終わるまでは断る。同じURLのまま、すぐ次の試合か、作戦を直す画面へ", async () => {
  const r = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }); a.equal((await r.post("blue", "rematch")).status, 409); await r.post("spectator", "start"); a.equal((await r.post("blue", "rematch")).status, 409); await finish(r);
  let v = (await r.post("red", "rematch")).body; a.deepEqual([v.phase, v.matchNo, v.game.round, v.game.history.length, v.stats.totalMoves], ["bidding", 2, 1, 0, 0]); await finish(r);
  v = (await r.post("blue", "rematch", { edit: true })).body; a.deepEqual([v.phase, v.game, v.stats], ["lobby", null, null]); a.equal((await r.post("blue", "config", { strategy: "練り直した" })).body.players.blue.strategy, "練り直した"); idle(r);
});

/* ---------- 保存期限 ---------- */
const DAY = 24 * 60 * 60 * 1000;
t("保存期限: 最後に使ってから14日で、名前・作戦・トークンごと消える。開いたままの画面は閉じ、その後は 404", async () => {
  a.equal(KEEP_MS, 14 * DAY);
  for (const play of [false, true]) {
    const s = makeServer(), r = await makeRoom(s, { blue: program("A"), red: program("B") }), ws = [await r.socket("blue"), await r.socket("audience", null)]; if (play) { await r.post("spectator", "start"); await finish(r); }
    const at = r.ctx.alarmAt; await r.ring(); a.equal(Date.now(), at); a.deepEqual(r.ctx.tables(), []); a.equal(r.ctx.alarmAt, null); a.deepEqual(ws.map((x) => x.code), [4404, 4404]);
    for (const restart of [false, true]) { if (restart) r.restart(); a.equal((await r.send("GET", "state", "blue")).status, 404); a.equal((await r.post("audience", "vote", { voter: newToken(), side: "blue" })).status, 404); await a.rejects(r.knock(), /404/); await r.obj.alarm(); a.deepEqual(r.ctx.tables(), []); }
  }
});
t("保存期限: 開く・操作する・画面を開き続けるたびに延びる。細かい時刻は書き直さない", async () => {
  const r = await makeRoom(makeServer(), { blue: human("A"), red: human("B") }), born = Date.now(); mock.timers.tick(30 * 60 * 1000); await r.state("blue"); a.equal(r.obj.room.usedAt, born); // 1時間以内は書かない
  const ws = await r.socket("blue"), uses = [() => r.state("blue"), () => r.post("blue", "config", { name: "C" }), () => r.obj.webSocketMessage(ws.peer, "sync"), () => r.send("GET", "state", "audience", null), () => r.socket("red")];
  for (const use of uses) { mock.timers.tick(13 * DAY); await use(); a.equal(r.obj.room.usedAt, Date.now()); r.restart(); a.equal(r.obj.room.usedAt, Date.now()); if (r.ctx.alarmAt <= Date.now() + DAY) { await r.ring(); a.ok(r.obj.room); idle(r); } }
  a.equal((await r.post("spectator", "start")).status, 200); await r.ring(); a.equal(r.obj.room, null); // 人の番のまま放っておいても消える
});
t("保存期限: 最後に開いてから14日より早くは消えない。期限を過ぎたら、alarm が遅れていても開けず、生き返らない", async () => {
  const r = await makeRoom(makeServer()); mock.timers.tick(TOUCH_MS - 1); await r.state("blue"); mock.timers.tick(KEEP_MS - 1); const ws = await r.knock(); r.restart(); a.ok(r.obj.room); a.ok(r.ctx.alarmAt > Date.now());
  a.equal(ws.code, null); mock.timers.tick(TOUCH_MS); a.equal((await r.send("GET", "state", "blue")).status, 404); a.deepEqual(r.ctx.tables(), []); a.equal(ws.code, 4404);
  const r2 = await makeRoom(makeServer(), { blue: human("A"), red: ai("B") }), tab = await r2.socket("red"); await r2.post("blue", "start"); mock.timers.tick(15 * DAY); await r2.obj.webSocketMessage(tab.peer, "sync"); a.equal(tab.code, 4404); a.equal(r2.obj.room, null);
  const r3 = await makeRoom(makeServer(), { blue: human("A"), red: ai("B") }), gone = await r3.socket("red"); await r3.post("blue", "start"); mock.timers.tick(15 * DAY); await r3.obj.webSocketClose(gone.peer); a.equal(r3.obj.room, null); // 切れたことをきっかけに試合を始めない
});
t("保存期限: 自動の進行が止まったままでも、本文を待つ間に期限が来ても、期限を過ぎた部屋は消える", async () => {
  for (const wake of [(r) => r.send("GET", "state", "blue"), (r) => r.ring()]) {
    const r = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }); await r.post("spectator", "start"); a.ok(r.obj.room.nextAt); mock.timers.tick(15 * DAY); await wake(r); a.equal(r.obj.room, null); a.deepEqual(r.ctx.tables(), []);
  }
  for (const rings of [false, true]) {
    const r = await makeRoom(makeServer()); mock.timers.tick(KEEP_MS + TOUCH_MS - 1); let open; const body = new ReadableStream({ start(c) { open = c; } });
    const wait = r.obj.fetch(new Request(`https://x/api/rooms/${r.roomId}/config?role=blue`, { method: "POST", body, duplex: "half", headers: { authorization: `Bearer ${r.tokens.blue}`, "content-type": "application/json" } }));
    await new Promise(setImmediate); mock.timers.tick(1); if (rings) await r.ring(); open.enqueue(new TextEncoder().encode('{"name":"Z"}')); open.close(); a.equal((await wait).status, 404); a.equal(r.obj.room, null);
  }
});
t("保存期限: 止まっていた試合が期限の直前に動き出し、AI の返事を待つ間に期限が来ても、消さずに続ける", async () => {
  let answer, asked; const called = new Promise((ok) => { asked = ok; }); globalThis.fetch = () => { asked(); return new Promise((ok) => { answer = ok; }); };
  const r = await makeRoom(makeServer({ ANTHROPIC_API_KEY: KEY }), { blue: ai("A"), red: ai("B") }), tab = await r.socket("blue"); await r.post("spectator", "start"); mock.timers.tick(KEEP_MS + TOUCH_MS - 1);
  const step = r.obj.alarm(); await called; mock.timers.tick(1); await r.obj.webSocketMessage(tab.peer, "sync"); a.equal((await r.send("GET", "state", "blue")).status, 200); a.equal(tab.code, null);
  answer(reply({ action: "bid", count: 1, face: 2, say: "よし" })); await step; a.equal(r.obj.room.game.bids.length, 1); a.equal(r.obj.room.usedAt, Date.now());
});
t("保存期限: 期限ができる前の部屋は、最初の操作が断られても、そこから数えて消える", async () => {
  const r = await makeRoom(makeServer()); delete r.obj.room.usedAt; r.obj.save(); r.ctx.alarmAt = null; r.restart();
  a.equal((await r.post("audience", "start")).status, 403); r.restart(); a.equal(r.obj.room.usedAt, Date.now()); mock.timers.tick(KEEP_MS + TOUCH_MS); await r.ring(); a.equal(r.obj.room, null);
});
t("保存期限: 鍵が違う問い合わせや、断った操作では延びない", async () => {
  const r = await makeRoom(makeServer()), at = r.obj.room.usedAt; mock.timers.tick(DAY); a.equal((await r.post("audience", "start")).status, 403); a.equal((await r.post("blue", "move", {})).status, 409); a.equal((await r.post("blue", "config", { kind: "x" })).status, 400); await r.send("GET", "state", "blue", newToken()); await r.socket("blue", newToken()); await r.knock(); a.equal(r.obj.room.usedAt, at);
});
t("保存期限: 消すのに失敗したら、部屋を残したまま失敗を伝え、次の alarm で消す", async () => {
  const r = await makeRoom(makeServer()), real = r.ctx.storage.deleteAll; r.ctx.storage.deleteAll = async () => { throw new Error("storage"); }; await a.rejects(r.ring(), /storage/); a.ok(r.obj.room);
  r.ctx.storage.deleteAll = real; await r.obj.alarm(); a.equal(r.obj.room, null);
});
t("前からある部屋: 投票の表も、最後に使った時刻も、キャッチコピーもない保存から、そのまま続けられ、期限も付く", async () => {
  const r = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }), { db } = r.ctx, { config, progress } = db.prepare("SELECT config, progress FROM room").get();
  const old = JSON.parse(config), before = JSON.parse(progress); for (const s of ["blue", "red"]) delete old.sides[s].intro; delete before.usedAt; delete before.covers;
  db.prepare("UPDATE room SET config = ?, progress = ?").run(JSON.stringify(old), JSON.stringify(before)); db.exec("DROP TABLE vote"); r.ctx.alarmAt = null; r.restart();
  const v = await r.state("spectator"); a.equal(v.players.blue.intro, ""); a.ok(v.players.blue.catch); idle(r); a.equal(r.obj.room.usedAt, Date.now());
  a.equal((await ballot(r, newToken(), "red")).status, 200); await r.post("spectator", "start"); a.equal((await finish(r)).votes.total, 1);
});

/* ---------- 勝者予想 ---------- */
t("予想: 始まるまでは選び直せて1つの端末で1票。始まると締め切り、終わると当たった人数が出る", async () => {
  const r = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }), me = newToken(), vote = (voter, side) => ballot(r, voter, side), host = await r.socket("spectator"), fan = await r.socket("audience", null);
  a.equal((await vote(me, "blue")).status, 200); await vote(me, "blue"); const x = (await vote(me, "red")).body; a.deepEqual([x.role, x.votes], ["audience", { open: true, blue: 0, red: 1, total: 1, right: null }]);
  for (let i = 0; i < 3; i++) await vote(newToken(), "blue"); for (const ws of [host, fan]) a.deepEqual(ws.received.at(-1).view.votes, { open: true, blue: 3, red: 1, total: 4, right: null });
  r.restart(); await r.post("spectator", "start"); const late = await vote(newToken(), "blue"); a.deepEqual([late.status, late.body.error.code], [409, "vote_closed"]);
  const v = await finish(r); a.deepEqual(v.votes, { open: false, blue: 3, red: 1, total: 4, right: { blue: 3, red: 1 }[v.game.winner] }); a.deepEqual(fan.received.at(-1).view.votes, v.votes);
});
t("予想: 再戦では必ず0に戻る。すぐの再戦は予想なし、作戦を直す再戦ではまた受け付ける", async () => {
  const r = await makeRoom(makeServer(), { blue: program("A"), red: program("B") }), me = newToken(), vote = () => ballot(r, me, "blue");
  for (const edit of [false, true]) { if ((await r.state("spectator")).phase === "lobby") { await vote(); await r.post("spectator", "start"); } await finish(r); const v = (await r.post("spectator", "rematch", { edit })).body; a.equal(v.votes.total, 0); a.equal(v.votes.open, edit); r.restart(); a.equal((await r.state("spectator")).votes.total, 0); }
  a.equal((await vote()).body.votes.total, 1);
  const { matchNo } = r.obj.room; for (const match of [matchNo, matchNo + 2]) { const x = await r.post("audience", "vote", { voter: newToken(), side: "red", match }); a.deepEqual([x.status, x.body.error.code], [409, "vote_closed"]); } // 前の試合への予想が、遅れて届いた時
  a.equal((await r.state("spectator")).votes.total, 1);
});
t("予想: 形の違うものは断り、観客のURLではほかの操作ができず、ほかの役割は予想できない", async () => {
  const r = await makeRoom(makeServer()), good = { voter: newToken(), side: "blue", match: 1 };
  for (const bad of [{}, { ...good, match: "1" }, { ...good, match: undefined },{ ...good, side: "green" }, { ...good, side: "__proto__" }, { ...good, voter: "x" }, { ...good, voter: 5 }, { ...good, voter: [good.voter] }]) a.equal((await r.post("audience", "vote", bad)).status, 400);
  for (const action of ["config", "start", "move", "rematch"]) a.equal((await r.post("audience", action, {})).status, 403, action);
  for (const role of ["spectator", "blue", "red"]) a.equal((await r.post(role, "vote", good)).status, 403, role); a.equal((await r.state("spectator")).phase, "lobby");
});
t("予想: 票も観客の画面も、上限を超えたら断る。すでに入れた人は選び直せる", async () => {
  const r = await makeRoom(makeServer()), me = newToken(), vote = (voter, side) => ballot(r, voter, side); await vote(me, "blue"); for (let i = 1; i < MAX_AUDIENCE; i++) await vote(newToken(), "blue");
  const x = await vote(newToken(), "blue"); a.deepEqual([x.status, x.body.error.code], [409, "vote_full"]); a.equal((await vote(me, "red")).body.votes.red, 1);
  for (let i = 0; i < MAX_AUDIENCE; i++) a.equal((await r.socket("audience", null)).code, null); a.equal((await r.socket("audience", null)).code, 4429); a.equal((await r.socket("blue")).code, null);
});

/* ---------- 作り話用の手 ---------- */
t("作り話用の手: ラウンドごとに振り、その間は変わらない。AI への指示文にだけ入り、画面には出ない。合わない出目の話は伏せる", async () => {
  const prompts = []; globalThis.fetch = async (_u, init) => { const p = JSON.parse(init.body).messages[0].content; prompts.push(p); const low = p.split("# いま言える宣言")[1].match(/^(\d)の目: (\d)個=/m); return reply(low ? { think: "本音", action: "bid", face: +low[1], count: +low[2], say: "全部1だ。全部2だ。さあ" } : { action: "doubt", say: "ふふ" }); };
  const r = await makeRoom(makeServer({ ANTHROPIC_API_KEY: KEY }), { blue: ai("A"), red: ai("B") }), ws = await Promise.all(["spectator", "blue", "red"].map((x) => r.socket(x))); await r.post("spectator", "start"); await r.ring(); const first = r.obj.room.covers; r.restart(); await r.ring(); await r.ring(); a.deepEqual(r.obj.room.covers, first);
  const v = await finish(r); a.equal(first.at, "1-1"); a.equal(r.obj.room.covers.at, `1-${v.game.history.length}`); for (const p of prompts) a.match(p, /\[[1-6](,[1-6]){2}\] を持っているふり/);
  for (const b of v.game.history[0].bids) { const c = first[b.by], all = (n) => c.every((d) => d === n); a.equal(b.say, all(1) ? "全部1だ。…さあ" : all(2) ? "…全部2だ。さあ" : "…さあ"); }
  for (const x of ws) a.ok(!JSON.stringify(x.received).includes("covers"));
});
t("読み終わるまで待つ設定: 読んでいる間は次の手を出さず、読み終わるか、画面が閉じるか、上限の時刻で進む。既定では待たない", async () => {
  // 練習プログラムの手は毎回変わるので、進んだかどうかは場面の番号（rev）で見る
  const open = async (env) => { const r = await makeRoom(makeServer(env), { blue: program("A"), red: program("B") }), ws = await r.socket("spectator"); await r.post("spectator", "start"); const at = async () => (await r.state("spectator")).rev; return { r, ws, at, tell: async (type, rev) => r.say(ws, JSON.stringify({ type, rev: rev ?? (await at()) })) }; };
  let s = await open({}), n = await s.at(); a.equal((await s.r.state("spectator")).waits, false); await s.tell("reading"); await s.r.ring(); a.equal(await s.at(), n + 1);
  s = await open({ VOICE_WAIT: "1" }); n = await s.at(); a.equal((await s.r.state("spectator")).waits, true);
  await s.tell("reading"); await s.r.ring(); a.equal(await s.at(), n, "まだ読んでいる"); a.ok(!JSON.stringify(await s.r.state("spectator")).includes("held")); await s.tell("read", n - 1); await s.r.ring(); a.equal(await s.at(), n + 1, "上限の時刻で進む");
  await s.tell("reading"); await s.r.ring(); a.equal(await s.at(), n + 1); await s.tell("read"); a.equal(s.r.ctx.alarmAt, Date.now()); await s.r.ring(); a.equal(await s.at(), n + 2, "読み終わると、すぐ進む");
  if ((await s.r.state("spectator")).phase === "match_over") return;
  { await s.tell("reading"); await s.tell("read"); await s.tell("reading"); await s.r.ring(); a.equal(await s.at(), n + 3, "同じ場面で、待つ時間を延ばせない"); if ((await s.r.state("spectator")).phase === "match_over") return; n += 1; }
  const due = s.r.ctx.alarmAt; await s.tell("reading"); await s.tell("read"); a.equal(s.r.ctx.alarmAt, due, "早く読み終わっても、決まった間より速くはならない");
  await s.r.say(s.ws, "{こわれた"); await s.r.say(s.ws, '{"type":"reading"}'); await s.r.ring(); a.equal(await s.at(), n + 3, "読めない知らせでは待たない");
  s = await open({ VOICE_WAIT: "1" }); n = await s.at(); await s.tell("reading"); await s.r.ring(); a.equal(await s.at(), n); await s.r.obj.webSocketClose(s.ws.peer); a.equal(s.r.ctx.alarmAt, Date.now(), "読んでいた画面が閉じたら、すぐ進む");
});
t("待っている手: 休止から戻っても、AI をもう一度呼ばずに同じ手を出す。画面には渡さない", async () => {
  let calls = 0; const real = globalThis.fetch; globalThis.fetch = async () => { calls++; return Response.json({ content: [{ type: "text", text: JSON.stringify({ action: "bid", count: 1, face: 4, say: "ほりゅう中", think: "" }) }] }); };
  try {
    const r = await makeRoom(makeServer({ VOICE_WAIT: "1", ANTHROPIC_API_KEY: "test-key-not-real" }), { blue: ai("A"), red: ai("B") }), ws = await r.socket("spectator"); await r.post("spectator", "start"); const v = await r.state("spectator");
    await r.say(ws, JSON.stringify({ type: "reading", rev: v.rev })); await r.ring(); a.equal(calls, 1); a.ok(!JSON.stringify(await r.state("spectator")).includes("ほりゅう中")); a.equal((await r.state("spectator")).rev, v.rev);
    r.restart(); await r.ring(); a.equal(calls, 1); a.equal((await r.state("spectator")).game.bids[0].say, "ほりゅう中");
  } finally { globalThis.fetch = real; }
});
t("会場の進行: 観戦画面が開いている間は、開始も次の試合も観戦画面から。読み込み直しただけでは始まらず、観戦画面がなければ準備完了で始まる", async () => {
  const r = await makeRoom(makeServer(), { blue: human("A"), red: program("B") }), ws = await r.socket("spectator"); a.equal((await r.post("blue", "start")).body.phase, "lobby"); a.equal((await r.state("blue")).hosted, true);
  ws.close(1000); await r.obj.webSocketClose(ws.peer); a.equal((await r.state("blue")).phase, "lobby"); a.equal((await r.state("blue")).hosted, false); a.equal((await r.post("blue", "start")).body.phase, "bidding");
  const host = await r.socket("spectator"); for (let i = 0; i < 80 && (await r.state("blue")).phase !== "match_over"; i++) { const v = await r.state("blue"); if (v.options) await r.move("blue", v.options.canDoubt ? { action: "doubt" } : { action: "bid", count: 1, face: 1 }); else await r.ring(); }
  a.equal((await r.post("blue", "rematch")).status, 409); host.close(1000); a.equal((await r.post("blue", "rematch")).status, 200);
});
