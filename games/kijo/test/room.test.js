// 部屋: 鍵と役割、見せてよい物、準備から決着まで、AI の上限、中断からの復帰。
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { EMPTY, makeRoom, makeServer, readCommand } from "./helpers.js";
import { DEFAULT_PLAN, SAMPLES } from "../public/shared/plan.js";
import { review } from "../public/shared/review.js";
import { RULES } from "../public/shared/rules.js";
import { allLines, lineOf } from "../src/commentary.js";
import { SEEN } from "../src/fans.js";

const SECRET = "ひみつの作戦。最初に煙幕を使う。", human = { kind: "human" }, program = { kind: "program" }, ai = (strategy = SECRET) => ({ kind: "ai", strategy });
const clock = (t) => { mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.UTC(2027, 0, 9) }); t.after(() => mock.timers.reset()); };
const play = (room, seconds) => { for (let i = 0; i < seconds * 10 && room.obj.battle; i++) mock.timers.tick(100); };

test("部屋を作ると、鍵が # の後ろにある3つのURLが返る。鍵が違えば入れない", async () => {
  const server = makeServer(), room = await makeRoom(server);
  assert.equal(new Set(Object.values(room.tokens)).size, 3);
  for (const [role, url] of Object.entries(room.made.urls)) { const u = new URL(url); assert.equal(u.search, ""); assert.equal(u.pathname, `/games/kijo/r/${room.roomId}/${role}`); assert.equal((await room.state(role)).role, role); }
  assert.equal((await room.raw("GET", "state", {})).status, 401);
  assert.equal((await room.raw("GET", "state", { authorization: `Bearer ${"x".repeat(22)}` })).status, 401);
  assert.equal((await server.call("GET", `/api/rooms/${room.roomId}/state?token=${room.tokens.blue}`)).status, 401, "? に載せた鍵は使えない");
  assert.equal((await server.call("GET", `/api/rooms/${"y".repeat(22)}/state`, { headers: { authorization: `Bearer ${room.tokens.blue}` } })).status, 404);
});

test("おかしな入力は断る", async () => {
  const server = makeServer(), make = async (body) => (await server.call("POST", "/api/rooms", { body })).status;
  assert.equal(await make("{"), 400); assert.equal(await make([]), 400); assert.equal(await make({ blue: { kind: "god" } }), 400);
  assert.equal(await make({ blue: { name: "あ".repeat(17) } }), 400); assert.equal(await make({ blue: { strategy: "あ".repeat(401) } }), 400); assert.equal(await make({ x: "a".repeat(9000) }), 413);
  assert.equal((await server.call("GET", "/api/rooms")).status, 405);
});

test("作戦文と変換結果は、書いた本人にだけ見える", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: ai(), orange: human }), blue = await room.join("blue"), orange = await room.join("orange"), host = await room.join("spectator");
  await room.post("blue", "ready"); await room.post("blue", "ready"); await room.post("orange", "ready");
  play(room, 8);
  assert.equal(room.obj.room.phase, "playing");
  assert.equal(blue.last("state").view.mine.strategy, SECRET); assert.ok(blue.last("mine").log.length > 0);
  for (const other of [orange, host]) { const all = JSON.stringify(other.received); assert.ok(all.length > 1000); assert.doesNotMatch(all, /ひみつ|summary/); }
  assert.deepEqual(orange.last("mine").log, []); assert.equal(host.last("mine"), undefined);
  play(room, RULES.timeLimit + 10);
  // 終わった後は、作戦のまとめと動いた決まりを全員に見せる。作戦文の原文は、終わった後も見せない
  for (const seat of [blue, orange, host]) {
    const { last } = seat.last("state").view, { summary, orders } = last.sides.blue;
    assert.match(summary, /作戦/); assert.ok(orders.length > 0); assert.equal(orders[0].when, "始まったらすぐ"); assert.match(orders[0].do, /煙幕を使う/); assert.ok(orders[0].at[0] < 10);
    assert.ok(last.falls.length > 0); assert.ok(last.best.kills > 0); assert.equal(last.sides.orange.orders, undefined, "人の側には無い");
  }
  for (const other of [orange, host]) assert.doesNotMatch(JSON.stringify(other.received), /ひみつ/);
  await room.post("orange", "rematch", { edit: true });
  for (const role of ["orange", "spectator"]) assert.equal((await room.post(role, "config", { blue: { strategy: "x" } })).status, 403);
});

test("作戦の答え合わせ: 作戦を書いた人が全員「見せる」を押すまで、作戦の文はだれにも届かない", async (t) => {
  clock(t);
  const other = "とっておきの作戦。横から回り込む。", room = await makeRoom(makeServer(), { blue: ai(), orange: ai(other) }), blue = await room.join("blue"), orange = await room.join("orange"), host = await room.join("spectator");
  const press = (role) => room.post(role, "reveal").then((r) => r.status), view = (seat) => seat.last("state").view;
  assert.equal(view(host).tricks.answer, true); assert.equal(view(host).answer, null); assert.equal(await press("blue"), 409, "試合の前は押せない");
  await room.post("spectator", "start"); play(room, 5); assert.equal(await press("blue"), 409, "試合中は押せない"); play(room, RULES.timeLimit + 10);
  assert.deepEqual(view(blue).answer, { need: ["blue", "orange"], shown: [], can: true, texts: null }); assert.equal(view(host).answer.can, false, "本人が画面を開いている側は、観戦から押せない"); assert.equal(await press("spectator"), 409);
  assert.equal(await press("blue"), 200); assert.deepEqual(view(orange).answer, { need: ["blue", "orange"], shown: ["blue"], can: true, texts: null }); assert.equal(view(blue).answer.can, false);
  for (const seat of [orange, host]) assert.doesNotMatch(JSON.stringify(seat.received), /ひみつ/); for (const seat of [blue, host]) assert.doesNotMatch(JSON.stringify(seat.received), /とっておき/);
  assert.equal(await press("orange"), 200); for (const seat of [blue, orange, host]) assert.deepEqual(view(seat).answer.texts, { blue: SECRET, orange: other });
  room.restart(); mock.timers.tick(SEEN); assert.deepEqual((await room.state("spectator")).answer.texts, { blue: SECRET, orange: other }, "開き直しても残る");
  await room.post("spectator", "rematch", { edit: true }); assert.equal((await room.state("spectator")).answer, null);
});

test("作戦の答え合わせ: 書いた本人がいない側は、部屋を作った人の書いた作戦だけを、観戦から見せられる", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: ai(), orange: program }), host = await room.join("spectator"), end = async () => { await room.post("spectator", "start"); play(room, RULES.timeLimit + 10); return host.last("state").view.answer; };
  assert.deepEqual(await end(), { need: ["blue"], shown: [], can: true, texts: null }, "練習プログラムの側は、押さなくてよい");
  assert.equal((await room.post("spectator", "reveal")).status, 200); assert.equal(host.last("state").view.answer.texts.blue, SECRET);
  await room.post("spectator", "rematch", { edit: true }); const blue = await room.join("blue"); await room.post("blue", "config", { strategy: "書き直した作戦" }); await blue.leave();
  assert.equal((await end()).can, false, "本人が書き直した作戦は、本人しか見せられない"); assert.equal((await room.post("spectator", "reveal")).status, 409); assert.doesNotMatch(JSON.stringify(host.received), /書き直した/);
  await room.post("spectator", "rematch", { edit: true }); assert.equal((await room.post("blue", "config", { tricks: { answer: false } })).status, 403); assert.equal((await room.post("spectator", "config", { tricks: { nothing: true } })).status, 400);
  assert.equal((await room.post("spectator", "config", { tricks: { answer: false } })).status, 200); assert.equal(await end(), null, "オフなら出さない");
});

// 観客向けの仕掛けができる前に作られ、そのまま引き継いだ部屋。その時に保存していた物だけを残して、サーバーを入れ替える。paid: 部屋を作った時に数えた分。これを保存し始める前の部屋には無い
function inherit(room, paid) {
  const { db } = room.ctx, { config: { blue, orange, desk }, plans, ready, phase, matchNo, wins, last, notice } = JSON.parse(db.prepare("SELECT state FROM room").get().state);
  db.prepare("UPDATE room SET state = ?").run(JSON.stringify({ config: { blue, orange, desk }, paid, plans, ready, phase, matchNo, wins, last, notice })); room.restart();
}

test("引き継いだ部屋の作戦は、だれが書いたか分からないので、本人が「見せる」を押すまで出さない", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: ai("とりあえず守る"), orange: program }); await room.join("blue").then(async (seat) => { await room.post("blue", "config", { strategy: SECRET }); await seat.leave(); }); inherit(room);
  const host = await room.join("spectator"), end = async () => { await room.post("spectator", "start"); play(room, RULES.timeLimit + 10); return host.last("state").view.answer; };
  assert.deepEqual(await end(), { need: ["blue"], shown: [], can: false, texts: null }); assert.equal((await room.post("spectator", "reveal")).status, 409); assert.doesNotMatch(JSON.stringify(host.received), /ひみつ/);
  room.restart(); mock.timers.tick(SEEN); assert.equal((await room.state("spectator")).answer.can, false, "もう一度入れ替わっても同じ");
  const blue = await room.join("blue"); assert.equal(blue.last("state").view.answer.can, true); assert.equal((await room.post("blue", "reveal")).status, 200); assert.equal((await room.state("spectator")).answer.texts.blue, SECRET);
  // 見本のままの作戦は、引き継いだ部屋でも出さない。新しい部屋は、サーバーが入れ替わっても、作った人が見せられる
  const plain = await makeRoom(makeServer(), { blue: ai(SAMPLES[0].text), orange: program }), fresh = await makeRoom(makeServer(), { blue: ai(), orange: program }); inherit(plain); fresh.restart();
  for (const [r, can] of [[plain, undefined], [fresh, true]]) { const wide = await r.join("spectator"); await r.post("spectator", "start"); play(r, RULES.timeLimit + 10); assert.equal(wide.last("state").view.answer?.can, can); }
});

test("引き継いだ部屋は、観客席を数えていないので、閉じたまま始める。後から開くと、増えた分を数える", async (t) => {
  clock(t);
  const asked = [], calls = [], crowd = { getByName: () => new Proxy({}, { get: (_, m) => async () => { calls.push(m); return m === "setup" ? { screen: "s".repeat(22) } : { here: 1, total: 1 }; } }) }, settle = async () => { for (let i = 0; i < 40; i++) await new Promise(setImmediate); };
  const room = await makeRoom(makeServer({ CROWD_ROOM: crowd, ROOM_DESK: { getByName: () => ({ take: async (x) => { asked.push(x.cost); return null; } }) } }), { blue: ai(), orange: program }); inherit(room); asked.length = 0;
  const wide = await room.join("spectator"); await settle(); const { fan, drop, camera, answer } = wide.last("state").view.tricks; assert.deepEqual([fan, drop, camera, answer], [false, false, true, true]);
  await room.post("spectator", "start"); play(room, RULES.timeLimit + 10); await room.post("spectator", "rematch"); await settle(); assert.deepEqual([calls, asked], [[], []], "再戦だけでは開かない");
  play(room, RULES.timeLimit + 10); await room.post("spectator", "rematch", { edit: true }); assert.equal((await room.post("spectator", "config", { tricks: { fan: true } })).status, 200); await settle();
  assert.deepEqual(asked, [270]); assert.ok(calls.includes("ask"));
});

test("数えた分（paid）を覚えていても、観客席ができる前に作られた部屋なら、閉じたまま始める。受付がいっぱいでも名前は変えられ、観客席を開く時に、増えた分を数える", async (t) => {
  clock(t);
  const asked = [], calls = []; let full = null; const crowd = { getByName: () => new Proxy({}, { get: (_, m) => async () => { calls.push(m); return m === "setup" ? { screen: "s".repeat(22) } : { here: 1, total: 1 }; } }) }, settle = async () => { for (let i = 0; i < 40; i++) await new Promise(setImmediate); };
  const room = await makeRoom(makeServer({ CROWD_ROOM: crowd, ROOM_DESK: { getByName: () => ({ take: async (x) => { asked.push(x.cost); return full; } }) } }), { blue: ai(), orange: program }), paid = { cost: 150, match: 120 }; inherit(room, paid); asked.length = 0;
  const wide = await room.join("spectator"), set = (body) => room.post("spectator", "config", body); await settle(); const { fan, drop, rescue } = wide.last("state").view.tricks; assert.deepEqual([fan, drop, rescue], [false, false, true], "救助は、オンのまま"); assert.deepEqual(room.obj.room.paid, paid); assert.deepEqual(calls, [], "数えていない観客席を開いている");
  full = "source"; assert.equal((await set({ blue: { name: "さくら" } })).status, 200); assert.deepEqual(asked, [], "名前を変えただけで、観客席の分を数えている");
  assert.equal((await set({ tricks: { fan: true } })).status, 429); await settle(); assert.deepEqual([asked, calls], [[270], []]);
  full = null; assert.equal((await set({ tricks: { fan: true } })).status, 200); await settle(); assert.deepEqual(asked, [270, 270]); assert.ok(calls.includes("ask"));
  room.restart(); assert.equal((await room.state("spectator")).tricks.fan, true, "開いた後に入れ替わると、また閉じている"); assert.deepEqual(room.obj.room.paid, { cost: 420, match: 285 });
});

test("答え合わせがオフの時と、勝ち抜きの部屋では、命令の後に倒した人数も出さない", async (t) => {
  clock(t);
  const orders = async (orange, tricks) => { const room = await makeRoom(makeServer(), { blue: ai(), orange, tricks }), wide = await room.join("spectator"); await room.post("spectator", "start"); play(room, RULES.timeLimit + 10); return wide.last("state").view.last.sides.blue.orders; };
  assert.ok((await orders(program, {})).every((o) => o.downs.length === o.at.length));
  for (const [orange, tricks] of [[program, { answer: false }], [{ kind: "program", rival: 0 }, {}]]) { const list = await orders(orange, tricks); assert.ok(list.length); assert.ok(list.every((o) => o.downs === undefined), JSON.stringify(list)); }
});

test("命令の後に倒した人数は、直前の命令1つだけに付ける", async () => {
  const { after, bestOrder, countAfter, scenesOf } = await import("../public/shared/answer.js"), by = { side: "blue", number: 1 }, fall = (t, cause = "shot", more = {}) => ({ t, side: "orange", by, cause, ...more });
  const log = [{ do: "wall", at: 1 }, { do: "frag", at: 10 }, { do: "attack", at: 11 }, { do: "frag", at: 30 }];
  assert.deepEqual(countAfter(log, [fall(3), fall(12.1, "frag"), fall(12.1, "frag"), fall(13), fall(25), fall(31, "frag", { own: true }), fall(32, "frag", { by: { side: "orange", number: 2 } })], "blue"), [1, 2, 1, 0]);
  const sides = { blue: { orders: [{ when: "a", do: "b", at: [1, 9], downs: [0, 2] }] }, orange: {} };
  assert.deepEqual(scenesOf(sides, { limit: 1 }), [{ side: "blue", when: "a", do: "b", at: 9, downs: 2 }]); assert.equal(bestOrder(sides).downs, 2); assert.equal(bestOrder({ blue: {}, orange: {} }), null);
  // 人数を数えていない試合（勝ち抜き）では、「だれも倒れなかった」とも言わない
  const plain = { blue: { orders: [{ when: "a", do: "b", at: [1, 9] }] }, orange: {} }, [scene] = scenesOf(plain); assert.equal(scene.at, 1); assert.equal(after(scene.downs), ""); assert.equal(bestOrder(plain), null);
  assert.equal(after(0), "その後、だれも倒れなかった"); assert.equal(after(2), "その後、2人倒した");
});

test("答え合わせの場面: 同じ命令は1回にまとめ、勝った側の場面を1つは入れる", async () => {
  const { scenesOf } = await import("../public/shared/answer.js"), order = (when, at, downs) => ({ when, do: "x", at, downs }), ran = (list) => list.map((s) => [s.side, s.when, s.at]);
  const blue = { orders: [order("a", [3, 9, 15], [1, 2, 1]), order("b", [5], [1]), order("c", [7], [1])] }, falls = [{ t: 30, side: "blue", by: { side: "orange", number: 4 }, cause: "frag" }, { t: 30, side: "blue", by: { side: "orange", number: 4 }, cause: "frag" }];
  assert.deepEqual(ran(scenesOf({ blue, orange: {} }, { limit: 3 })), [["blue", "b", 5], ["blue", "c", 7], ["blue", "a", 9]]);
  assert.deepEqual(ran(scenesOf({ blue, orange: { orders: [order("d", [20], [1])] } }, { limit: 3, winner: "orange", falls })), [["blue", "b", 5], ["blue", "a", 9], ["orange", "d", 20]]);
  // 勝った側が人や、だれも倒さなかった作戦の時は、最後に倒した所を見せる
  for (const orange of [{}, { orders: [order("d", [20], [0])] }]) assert.deepEqual(scenesOf({ blue, orange }, { limit: 3, winner: "orange", falls }).at(-1), { side: "orange", when: null, do: "4番の手榴弾", at: 28, downs: 2 });
  assert.deepEqual(ran(scenesOf({ blue, orange: {} }, { limit: 3, ok: (at) => at !== 9 })), [["blue", "a", 3], ["blue", "b", 5], ["blue", "c", 7]], "流せない場面は選ばない");
});

test("動いた決まりは、動いた後に、行動の名前だけを観戦の画面へ知らせる。条件と、本人の書いた文は出さない。相手の端末には何も送らない", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: ai(), orange: human }), seats = [await room.join("blue"), await room.join("orange"), await room.join("spectator")];
  const hidden = () => { for (const s of seats.slice(1)) assert.doesNotMatch(JSON.stringify(s.received), /ひみつ|summary/); };
  await room.post("blue", "ready"); await room.post("blue", "ready");
  assert.equal(room.obj.room.phase, "lobby"); assert.ok(room.obj.room.plans.blue, "作戦はできている"); hidden();
  await room.post("orange", "ready"); play(room, 8); assert.equal(room.obj.room.phase, "playing"); hidden();
  play(room, RULES.timeLimit + 10); assert.equal(seats[1].last("state").view.phase, "over");
  for (const s of seats) {
    const orders = s.received.flatMap((m) => m.events ?? []).filter(([name]) => name === "order");
    if (s !== seats[2]) { assert.deepEqual(orders, []); assert.ok(s.received.some((m) => m.events?.length), "ほかの出来事は届く"); continue; }
    assert.ok(orders.length > 0 && orders.length < 12); assert.deepEqual(orders[0], ["order", 0, "blue", "煙幕を使う"]);
    for (const [i, e] of orders.entries()) { assert.equal(e[2], "blue"); assert.doesNotMatch(JSON.stringify(e), /ひみつ|undefined/); assert.notDeepEqual(e, orders[i + 1], "続けて同じ決まりは出さない"); }
  }
  const programs = await makeRoom(makeServer(), { blue: program, orange: program }), host = await programs.join("spectator");
  await programs.post("spectator", "start"); play(programs, 60);
  assert.ok(!host.received.some((m) => m.events?.some(([name]) => name === "order")), "練習プログラムの決まりは出さない");
});

test("AI が作戦文をそのまま summary に書いて返しても、ほかの人には届かない", async (t) => {
  clock(t);
  t.mock.method(globalThis, "fetch", async () => Response.json({ content: [{ type: "text", text: JSON.stringify({ ...DEFAULT_PLAN, summary: SECRET, unread: [SECRET] }) }] }));
  const room = await makeRoom(makeServer({ ANTHROPIC_API_KEY: "test-key" }), { blue: ai(), orange: human }), blue = await room.join("blue"), orange = await room.join("orange"), host = await room.join("spectator");
  await room.post("blue", "ready"); await room.post("blue", "ready"); await room.post("orange", "ready"); play(room, RULES.timeLimit + 10);
  assert.match(JSON.stringify(blue.last("state").view.mine.plan), /ひみつ/);
  for (const other of [orange, host]) { assert.equal(other.last("state").view.phase, "over"); assert.match(other.last("state").view.last.sides.blue.summary, /作戦/); assert.doesNotMatch(JSON.stringify(other.received), /ひみつ/); }
});

test("途中から開いた画面には、始まってから何秒たったかが届く", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: program, orange: program }); await room.join("spectator"); await room.post("spectator", "start"); play(room, 12);
  assert.ok((await room.state("spectator")).countdown < -2000);
});

test("次の試合が始まると、前の試合の作戦のまとめは消える。前の形で保存された結果でも、部屋は開ける", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: program, orange: program }), host = await room.join("spectator");
  await room.post("spectator", "start"); play(room, RULES.timeLimit + 10); assert.ok(host.last("state").view.last.sides.blue.summary);
  await room.post("spectator", "rematch"); assert.equal(host.last("state").view.last, null);
  play(room, RULES.timeLimit + 10);
  const { last } = room.obj.room; delete last.falls; delete last.best; for (const s of ["blue", "orange"]) { delete last.sides[s].orders; delete last.sides[s].summary; }
  room.obj.save(); room.restart(); mock.timers.tick(SEEN);
  const view = await room.state("spectator"); assert.equal(view.phase, "over"); assert.equal(view.last.falls, undefined); assert.equal(review(view.last, "blue", "program"), null);
});

test("AI に任せる側は、変換結果を読んでから、もう一度押して準備完了になる", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: ai(), orange: human }), blue = await room.join("blue"); await room.join("orange");
  await room.post("blue", "ready");
  let v = blue.last("state").view; assert.equal(v.sides.blue.ready, false); assert.equal(v.mine.plan.source, "words"); assert.equal(v.mine.plan.reason, null, "鍵が無いことは出さない"); assert.deepEqual(v.mine.plan.unread, ["ひみつの作戦"]);
  await room.post("blue", "ready"); assert.equal(blue.last("state").view.sides.blue.ready, true);
  await room.post("blue", "config", { strategy: "守る。" }); v = blue.last("state").view; assert.equal(v.sides.blue.ready, false); assert.equal(v.mine.plan, null);
});

test("人対人: 両方の準備で始まり、操作が届き、相手の兵士は動かせず、最後まで進んで再戦できる", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: human, orange: human });
  assert.equal((await room.post("spectator", "start")).status, 409, "人がいない間は始められない");
  const blue = await room.join("blue"), orange = await room.join("orange"), host = await room.join("spectator");
  assert.equal(blue.res.headers.get("sec-websocket-protocol"), "kijo");
  await room.post("blue", "ready"); assert.equal(room.obj.room.phase, "lobby"); await room.post("orange", "ready"); assert.equal(room.obj.room.phase, "playing");
  const [id, , x, z] = blue.last("frame").units[2], move = { type: "move", id, x, z: z - 0.2 };
  await blue.say(move); assert.equal(blue.last("reply"), undefined, "秒読みの間は動けない");
  play(room, 4);
  await orange.say(move); assert.equal(orange.last("reply").ok, false);
  await blue.say(move); assert.equal(blue.last("reply").ok, true);
  await host.say(move); assert.equal(host.last("reply"), undefined);
  assert.equal((await room.post("blue", "config", { name: "x" })).status, 409);
  play(room, RULES.timeLimit + 10);
  const end = host.last("state").view;
  assert.equal(end.phase, "over"); assert.ok(["wipeout", "soldiers", "hp", "draw"].includes(end.last.reason)); assert.equal(end.wins.blue + end.wins.orange, end.last.winner ? 1 : 0);
  await room.post("orange", "rematch"); assert.equal(room.obj.room.matchNo, 2); assert.equal(room.obj.room.phase, "playing");
});

test("AI 対 練習プログラム: だれも画面を開いていなくても、観戦の画面だけで最後まで進む", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: ai(), orange: program }), host = await room.join("spectator");
  assert.equal((await room.post("blue", "start")).status, 403);
  await room.post("spectator", "start"); play(room, RULES.timeLimit + 10);
  assert.equal(host.last("state").view.phase, "over"); assert.equal(room.obj.timer, null, "終わったら計算を止める");
  await room.post("spectator", "rematch", { edit: true }); assert.equal(room.obj.room.phase, "lobby");
});

test("操作の受付: 形の合わない物は捨て、1秒に15個までにする", async (t) => {
  for (const bad of ["{", "null", "[]", '{"type":"constructor"}', '{"type":"move","id":1,"x":"0","z":0}', '{"type":"frag","x":1e9,"z":0}', '{"type":"move","id":1}']) assert.equal(readCommand(bad), null, bad);
  assert.deepEqual(readCommand('{"type":"fire","x":1}'), { type: "fire" });
  clock(t);
  const room = await makeRoom(makeServer(), { blue: human, orange: program }), blue = await room.join("blue");
  await room.post("blue", "ready"); play(room, 5);
  for (let i = 0; i < 40; i++) await blue.say({ type: "cancel" });
  assert.equal(blue.received.filter((m) => m.type === "reply").length, 15);
});

test("AI の呼び出しは試合の前だけ。同じ作戦なら呼び直さず、部屋と1日の上限で止まる", async (t) => {
  clock(t);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return Response.json({ content: [{ type: "text", text: JSON.stringify(DEFAULT_PLAN) }] }); });
  const server = makeServer({ ANTHROPIC_API_KEY: "test-key", AI_CALL_LIMIT_PER_ROOM: "2", AI_DAILY_LIMIT_GLOBAL: "3" }), room = await makeRoom(server, { blue: ai(), orange: program }), blue = await room.join("blue");
  await room.post("blue", "ready"); assert.equal(blue.last("state").view.mine.plan.source, "claude");
  await room.post("blue", "ready"); play(room, RULES.timeLimit + 10); await room.post("blue", "rematch"); play(room, 5);
  assert.equal(calls, 1);
  play(room, RULES.timeLimit + 10); await room.post("blue", "rematch", { edit: true });
  for (const s of ["攻める。", "守る。"]) { await room.post("blue", "config", { strategy: s }); await room.post("blue", "ready"); }
  assert.equal(calls, 2); assert.match(blue.last("state").view.mine.plan.reason, /この部屋/);
  const second = await makeRoom(server, { blue: ai("攻める。"), orange: ai("守る。") }); await second.join("spectator"); await second.post("spectator", "start");
  assert.equal(calls, 3, "1日の上限で止まる"); assert.equal(second.obj.room.phase, "playing", "上限でも試合はできる");
  assert.doesNotMatch(JSON.stringify(blue.received), /test-key/);
});

test("狙える敵（can）は、操作している人がつながっている側だけで計算する。後からつないだ時は、すぐ届く", async (t) => {
  clock(t);
  const spy = (room) => { const b = room.obj.battle, own = b.pickShooter.bind(b), n = { blue: 0, orange: 0 }; let on = false; const aimOf = b.aimOf.bind(b); b.aimOf = (...a) => { on = true; try { return aimOf(...a); } finally { on = false; } }; b.pickShooter = (side, f) => { if (on) n[side]++; return own(side, f); }; return n; };
  const demo = await makeRoom(makeServer(), { blue: ai(), orange: ai("守る。") }); await demo.join("spectator"); const mate = await demo.join("orange"); await demo.post("spectator", "start"); if (demo.obj.room.phase !== "playing") { await demo.post("orange", "ready"); await demo.post("orange", "ready"); await demo.post("spectator", "start"); }
  assert.equal(demo.obj.room.phase, "playing"); const a = spy(demo); play(demo, 14); assert.deepEqual(a, { blue: 0, orange: 0 }, "AI に任せた側では、押す人がいない"); assert.ok(mate.last("mine").log, "作戦の進み具合は、今までどおり届く"); assert.deepEqual(mate.last("mine").aim.can, []);
  const room = await makeRoom(makeServer(), { blue: human, orange: program }), blue = await room.join("blue"); await room.join("spectator"); await room.post("blue", "ready"); if (room.obj.room.phase !== "playing") await room.post("spectator", "start"); const b = spy(room);
  play(room, 12); for (let i = 0; i < 60 && !blue.received.some((x) => x.type === "mine" && x.aim.can.length); i++) play(room, 1); assert.ok(b.blue > 0); assert.equal(b.orange, 0); assert.ok(blue.received.some((m) => m.type === "mine" && m.aim.can.length), "操作する人には、狙える敵が届く");
  await blue.leave(); const { blue: n } = b; play(room, 2); assert.equal(b.blue, n, "つながっていない間は、計算しない");
  const aims = (r) => r.obj.battle.aimOf("blue").can; for (let i = 0; i < 200 && !aims(room).length; i++) play(room, 0.1); const want = aims(room), { blue: m } = b; assert.ok(want.length, "狙える敵がいる場面にならなかった");
  const back = await room.join("blue"); assert.ok(b.blue > m, "つなぎ直したら、また計算する"); assert.deepEqual(back.last("mine").aim.can, want, "つなぎ直したら、いま狙える敵がすぐ届く");
  await back.leave(); const same = await room.join("blue"); assert.deepEqual(same.last("mine")?.aim.can, want, "切れる前と中身が同じでも、送り直す");
  // AI に任せていた側を、次の試合から自分で動かす時も、計算を始める
  const swap = await makeRoom(makeServer(), { blue: ai(), orange: program }), hand = await swap.join("blue"); await swap.post("blue", "ready"); await swap.post("blue", "ready"); play(swap, 12); // 1回目は、作戦を兵士に伝える
  assert.deepEqual(hand.last("mine").aim.can, []); play(swap, RULES.timeLimit + 10); assert.equal(swap.obj.room.phase, "over");
  await swap.post("blue", "rematch", { edit: true }); await swap.post("blue", "config", { kind: "human" }); await swap.post("blue", "ready"); assert.equal(swap.obj.room.phase, "playing"); hand.received.length = 0; const seen = () => hand.received.some((x) => x.type === "mine" && x.aim.can.length); for (let i = 0; i < 60 && !seen(); i++) play(swap, 1); assert.ok(seen(), "人に替えたのに、狙える敵が届かない"); // 敵が見える所へ来るまでの時間は、試合ごとに違う
});

test("試合の途中でサーバーが入れ替わったら、中断を知らせて準備画面に戻し、やり直せる", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: human, orange: program }), blue = await room.join("blue");
  await room.post("blue", "ready"); play(room, 5); assert.ok(room.ctx.alarmAt, "見回りの予約がある");
  room.restart(); await room.obj.alarm();
  assert.equal(blue.last("state").view.phase, "lobby"); assert.match(blue.last("state").view.notice, /中断/);
  await room.post("blue", "ready"); assert.equal(room.obj.room.phase, "playing"); assert.equal(room.obj.room.notice, null);
});

test("準備完了の後に切れた人が戻ってきたら、そこで始まる", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: human, orange: human }), blue = await room.join("blue"); await room.join("orange");
  await room.post("blue", "ready"); await blue.leave(); await room.post("orange", "ready"); assert.equal(room.obj.room.phase, "lobby");
  await room.join("blue"); await new Promise(setImmediate); assert.equal(room.obj.room.phase, "playing");
});

test("AI が一時的に使えない時も、言葉の一致の作戦で始められる。頼み直すのは本人が押した時だけ", async (t) => {
  clock(t);
  let calls = 0, down = true;
  t.mock.method(globalThis, "fetch", async () => { calls++; return down ? new Response("busy", { status: 503 }) : Response.json({ content: [{ type: "text", text: JSON.stringify(DEFAULT_PLAN) }] }); });
  const room = await makeRoom(makeServer({ ANTHROPIC_API_KEY: "test-key" }), { blue: ai(), orange: human }), blue = await room.join("blue"), plan = () => blue.last("state").view.mine.plan; await room.join("orange");
  await room.post("blue", "ready"); assert.equal(plan().source, "words"); assert.equal(plan().retry, true);
  await room.post("blue", "ready"); assert.equal(blue.last("state").view.sides.blue.ready, true); assert.equal(calls, 1);
  down = false; await room.post("blue", "ready", { retry: true }); assert.equal(calls, 2); assert.equal(plan().source, "claude"); assert.equal(blue.last("state").view.sides.blue.ready, false);
  await room.post("blue", "ready", { retry: true }); assert.equal(calls, 2, "成功した作戦は頼み直さない"); assert.equal(blue.last("state").view.sides.blue.ready, true);
});

test("兵士の行き先は、動かした本人にだけ届く", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: human, orange: human }), blue = await room.join("blue"), orange = await room.join("orange"), host = await room.join("spectator");
  await room.post("blue", "ready"); await room.post("orange", "ready"); play(room, 4);
  const [id, , x, z] = blue.last("frame").units[2]; await blue.say({ type: "move", id, x, z: z - 0.2 }); assert.equal(blue.last("reply").ok, true); play(room, 0.3);
  const [goal] = blue.last("mine").goals; assert.equal(goal[0], id);
  assert.deepEqual(orange.last("mine").goals, []); assert.equal(host.last("mine"), undefined);
  for (const other of [orange, host]) assert.ok(!JSON.stringify(other.last("frame")).includes(`${goal[1]},${goal[2]}`));
});

test("始める手続きが途中で失敗しても、試合前のままで、もう一度始められる", async (t) => {
  clock(t); t.mock.method(console, "error", () => {});
  const room = await makeRoom(makeServer(), { blue: program, orange: program }), set = room.ctx.storage.setAlarm;
  await room.join("spectator"); room.ctx.storage.setAlarm = async () => { throw new Error("storage"); };
  assert.equal((await room.post("spectator", "start")).status, 500); assert.equal(room.obj.room.phase, "lobby"); assert.equal(room.obj.battle, null);
  room.ctx.storage.setAlarm = set;
  room.obj.save = () => { throw new Error("disk"); };
  assert.equal((await room.post("spectator", "start")).status, 500); assert.equal(room.obj.battle, null, "保存できなければ試合も進めない"); assert.equal(room.obj.timer, null); assert.equal(room.obj.room.matchNo, 0); assert.equal(room.ctx.alarmAt, null);
  delete room.obj.save; assert.equal((await room.post("spectator", "start")).status, 200); assert.equal(room.obj.room.phase, "playing"); assert.equal(room.obj.room.matchNo, 1);
});

test("再戦を始められなかった時は、戦場も前の試合のままにする", async (t) => {
  clock(t); t.mock.method(console, "error", () => {});
  const room = await makeRoom(makeServer(), { blue: program, orange: program, desk: "turn" }); await room.join("spectator");
  await room.post("spectator", "start"); play(room, RULES.timeLimit + 10);
  const { desk, matchNo } = room.obj.room; assert.equal(room.obj.room.phase, "over");
  const save = room.obj.save; room.obj.save = () => { room.obj.save = save; throw new Error("disk"); };
  assert.equal((await room.post("spectator", "rematch")).status, 500);
  assert.equal(room.obj.room.phase, "over"); assert.equal(room.obj.room.matchNo, matchNo); assert.equal(room.obj.room.desk, desk);
});

test("一度も動かなかった決まりは、試合の後も相手に見せない", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: ai("最初に土のうを積む。残り1秒になったら煙幕を使う。"), orange: program, tricks: { rescue: false } }), host = await room.join("spectator"); await room.join("blue");
  await room.post("blue", "ready"); await room.post("blue", "ready"); if (room.obj.room.phase !== "playing") await room.post("spectator", "start");
  play(room, RULES.timeLimit + 10);
  const { last } = host.last("state").view, { summary, orders } = last.sides.blue;
  assert.ok(last.time < RULES.timeLimit - 1, "煙幕の決まりが動く前に決着している"); assert.match(summary, /土のう/); assert.doesNotMatch(JSON.stringify([summary, orders]), /煙幕/);
});

test("自動で始まる時に失敗したら、準備完了を取り消して理由を出し、押し直せる", async (t) => {
  clock(t); t.mock.method(console, "error", () => {});
  const room = await makeRoom(makeServer(), { blue: human, orange: human }), blue = await room.join("blue"), orange = await room.join("orange"), set = room.ctx.storage.setAlarm;
  await room.post("blue", "ready"); await blue.leave(); await room.post("orange", "ready");
  room.ctx.storage.setAlarm = async () => { throw new Error("storage"); }; await room.join("blue"); await new Promise(setImmediate);
  const v = orange.last("state").view; assert.equal(v.phase, "lobby"); assert.equal(v.sides.orange.ready, false); assert.match(v.notice, /もう一度/);
  room.ctx.storage.setAlarm = set; await room.post("blue", "ready"); await room.post("orange", "ready"); assert.equal(room.obj.room.phase, "playing");
});

test("実況の文は全員に配り、つなぎ直しても前の文は読み直さない", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: program, orange: program }), host = await room.join("spectator"), blue = await room.join("blue");
  await room.post("spectator", "start");
  const said = (seat) => seat.received.filter((m) => m.type === "say").flatMap((m) => m.lines);
  assert.match(said(host)[0].id, /^1\d{3}-start-both-1$/); assert.deepEqual(said(blue), said(host));
  play(room, 10); const again = await room.join("spectator"); assert.deepEqual(said(again), []);
  play(room, 130); assert.equal(room.obj.room.phase, "over");
  const all = said(host), order = host.received.map((m) => (m.type === "say" && m.cut ? "end" : m.type === "state" && m.view.phase === "over" ? "over" : "")).filter(Boolean);
  assert.match(all.at(-1).id, /-(win|draw)-/); assert.deepEqual(order.slice(0, 2), ["end", "over"]); assert.equal(new Set(all.map((l) => l.id)).size, all.length);
});

test("実況で問題が起きても、試合は最後まで進む", async (t) => {
  clock(t); t.mock.method(console, "error", () => {});
  const room = await makeRoom(makeServer(), { blue: program, orange: program }), host = await room.join("spectator");
  assert.equal((await room.post("spectator", "start")).status, 200);
  room.obj.commentator.watch = () => { throw new Error("comment"); };
  play(room, 130); assert.equal(room.obj.room.phase, "over"); assert.ok(host.last("state").view.last.winner !== undefined);
});

test("作戦を変換している間に人がいなくなったら、始めない", async (t) => {
  clock(t);
  let answer; t.mock.method(globalThis, "fetch", () => new Promise((ok) => { answer = () => ok(Response.json({ content: [{ type: "text", text: JSON.stringify(DEFAULT_PLAN) }] })); }));
  for (const [orange, who] of [[program, "spectator"], [human, "orange"]]) {
    const room = await makeRoom(makeServer({ ANTHROPIC_API_KEY: "test-key" }), { blue: ai(), orange }), seats = { spectator: await room.join("spectator") };
    if (who === "orange") seats.orange = await room.join("orange");
    const start = room.post("spectator", "start"); await new Promise((r) => setImmediate(r)); await seats[who].leave(); answer();
    assert.equal((await start).status, 409); assert.equal(room.obj.room.phase, "lobby"); assert.equal(room.obj.battle, null); assert.equal(room.obj.room.matchNo, 0);
  }
});

test("だれも見ていない試合は始めず、途中で全員いなくなったら少し待って中断する", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: program, orange: program });
  assert.equal((await room.post("spectator", "start")).status, 409);
  let host = await room.join("spectator"); await room.post("spectator", "start"); room.obj.battle.hurt = () => {}; play(room, 5); // 途中で決着がつかないよう、だれも傷つかない
  await host.leave(); play(room, EMPTY / 1000 - 5); assert.equal(room.obj.room.phase, "playing"); host = await room.join("spectator"); play(room, 1); assert.equal(room.obj.room.phase, "playing", "戻ってくれば続く");
  await host.leave(); play(room, EMPTY / 1000 + 1); assert.equal(room.obj.timer, null); assert.equal(room.ctx.alarmAt, null); assert.equal(room.obj.room.phase, "lobby");
});

test("待っていた相手が画面を閉じたら、残りの準備だけで始まる", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: human, orange: program }), orange = await room.join("orange"); await room.join("blue");
  await room.post("blue", "ready"); assert.equal(room.obj.room.phase, "lobby");
  await orange.leave(); assert.equal(room.obj.room.phase, "playing");
});

test("作った後に重い設定へ変えると、増えた分だけを数える。行き来しても1回だけ。いっぱいなら断り、設定は変わらない", async () => {
  const asked = [], gate = []; let full = null, slow = false;
  const server = makeServer({ ROOM_DESK: { getByName: () => ({ take: async (x) => { asked.push(x); if (slow) await new Promise((go) => gate.push(go)); return full; } }) } }), ai = { kind: "ai" };
  const light = { blue: ai, orange: program, tricks: { fan: false, drop: false } }, room = await makeRoom(server, light), costs = () => asked.splice(0).map((x) => x.cost);
  assert.deepEqual(costs(), [150]);
  const set = (role, body) => room.post(role, "config", body);
  assert.equal((await set("spectator", { tricks: { drop: true } })).status, 200); assert.deepEqual(costs(), [270], "観客席を開くようにした");
  for (const on of [false, true]) await set("spectator", { tricks: { drop: on } }); await set("blue", { name: "さくら" }); assert.deepEqual(costs(), [], "同じ重さまでは、もう数えてある");
  full = "source"; const no = await set("blue", { kind: "human" }); assert.equal(no.status, 429); assert.equal(no.body.error.code, "source_limit"); assert.equal(room.obj.room.config.blue.kind, "ai"); assert.deepEqual(costs(), [150]);
  assert.equal((await set("blue", { name: "はる" })).status, 200, "いまの重さのままなら、変えられる");
  full = null; assert.equal((await set("blue", { kind: "human" })).status, 200); assert.deepEqual(costs(), [150]);
  room.restart(); await set("spectator", { blue: { kind: "ai" } }); await set("spectator", { blue: { kind: "human" } }); assert.deepEqual(costs(), [], "サーバーが入れ替わっても覚えている");

  // 青と橙が同時に「人」に替える。別々に数えた後、2人とも人になった分も数えてから変わる
  const both = await makeRoom(server, light); costs(); slow = true; const work = Promise.all(["blue", "orange"].map((s) => both.post(s, "config", { kind: "human" })));
  const turn = async (n = 40) => { for (let i = 0; i < n; i++) { await new Promise(setImmediate); gate.splice(0).forEach((go) => go()); } };
  await turn(); assert.deepEqual((await work).map((x) => x.status), [200, 200]); assert.equal(150 + costs().reduce((a, b) => a + b, 0), 480, "人どうしの部屋を、最初から作った時と同じ"); assert.equal(both.obj.room.paid.cost, 480);

  // 受付を待っている間に試合が始まったら、どちらの変更も断る。順番を待っていた方は、数えもしない
  slow = false; const late = await makeRoom(server, light); costs(); await late.join("spectator"); slow = true; const two = Promise.all(["blue", "orange"].map((s) => late.post(s, "config", { kind: "human" })));
  for (let i = 0; i < 10; i++) await new Promise(setImmediate); assert.equal((await late.post("spectator", "start")).status, 200);
  await turn(); assert.deepEqual((await two).map((x) => x.status), [409, 409]); assert.deepEqual(costs(), [150]); assert.equal(late.obj.room.phase, "playing"); assert.deepEqual([late.obj.room.config.blue.kind, late.obj.room.config.orange.kind], ["ai", "program"]); clearInterval(late.obj.timer);
  // 断られた後も、次の人の変更は止まらない。準備完了は、変更の順番を待たない
  slow = false; const next = await makeRoom(server, light); costs(); slow = true; full = "source"; const wait = next.post("blue", "config", { kind: "human" }); for (let i = 0; i < 10; i++) await new Promise(setImmediate);
  const name = next.post("orange", "config", { name: "はやい" }); assert.equal((await next.post("orange", "ready")).status, 200); await turn(); assert.deepEqual([(await wait).status, (await name).status], [429, 200]); full = null;
  assert.equal(next.obj.room.ready.orange, false, "準備完了の後に反映された変更は、いつもどおり準備完了を取り消す"); slow = false; assert.equal((await next.post("blue", "config", { kind: "human" })).status, 200); assert.equal(next.obj.room.config.orange.name, "はやい");
});

test("設定の変更は、来た順に反映する。受付を待つ間に、後から取り消した設定が復活しない。だれも待っていなければ、すぐに変わる", async () => {
  const asked = [], gate = []; let slow = false; const spin = async (n = 40) => { for (let i = 0; i < n; i++) await new Promise(setImmediate); };
  const room = await makeRoom(makeServer({ ROOM_DESK: { getByName: () => ({ take: async (x) => { asked.push(x.cost); if (slow) await new Promise((go) => gate.push(go)); return null; } }) } }), { blue: { kind: "ai" }, orange: program, tricks: { fan: false, drop: false } }), set = (role, body) => room.post(role, "config", body);
  slow = true; const work = [set("blue", { kind: "human" })]; await spin(); for (const on of [true, false]) { work.push(set("spectator", { tricks: { drop: on } })); await spin(); }
  for (let i = 0; i < 10; i++) { gate.splice(0).forEach((go) => go()); await spin(); }
  assert.deepEqual((await Promise.all(work)).map((x) => x.status), [200, 200, 200]); assert.equal(room.obj.room.config.tricks.drop, false, "最後にオフにした"); assert.equal(room.obj.room.config.blue.kind, "human"); assert.deepEqual(asked, [150, 150, 270]);
  // 形の違う依頼と、変えてよい人でない依頼は、順番を待たずに断る
  const wait = set("orange", { kind: "human" }); await spin(); assert.equal((await set("spectator", { desk: "moon" })).status, 400); assert.equal((await set("blue", { tricks: { drop: true } })).status, 403); gate.splice(0).forEach((go) => go()); slow = false; await spin(); gate.splice(0).forEach((go) => go()); assert.equal((await wait).status, 200);
  // だれも待っていない時は、同じ瞬間に押した「始める」より先に変わる
  await room.join("spectator"); await room.join("blue"); await room.join("orange"); const both = await Promise.all([set("spectator", { desk: "breakfast" }), room.post("spectator", "start")]); assert.deepEqual(both.map((x) => x.status), [200, 200]); assert.equal(room.obj.battle.field.desk, "breakfast"); clearInterval(room.obj.timer);
});

test("受付の返事が5秒来なければ、受付が動かない時と同じに、数えた物として進める。遅れて届いた返事では、何も変わらない", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] }); t.after(() => mock.timers.reset());
  const asked = [], gate = []; let slow = false; const spin = async () => { for (let i = 0; i < 40; i++) await new Promise(setImmediate); };
  const room = await makeRoom(makeServer({ ROOM_DESK: { getByName: () => ({ take: async (x) => { asked.push(x.cost); return slow ? new Promise((go) => gate.push(go)) : null; } }) } }), { blue: { kind: "ai" }, orange: program, tricks: { fan: false, drop: false } }); slow = true;
  const got = [], work = ["blue", "orange"].map((s) => room.post(s, "config", { kind: "human" }).then((x) => got.push([s, x.status]))); await spin(); mock.timers.tick(4900); await spin(); assert.deepEqual(got, []);
  mock.timers.tick(200); await spin(); assert.deepEqual(got, [["blue", 200]]); mock.timers.tick(5100); await spin(); assert.deepEqual(got, [["blue", 200], ["orange", 200]]); assert.deepEqual(asked, [150, 150, 180]);
  const kept = JSON.stringify([room.obj.room.config, room.obj.room.paid]); gate.forEach((go) => go("source")); await spin(); assert.equal(JSON.stringify([room.obj.room.config, room.obj.room.paid]), kept); assert.equal(room.obj.room.paid.cost, 480); assert.equal((await room.post("blue", "config", { name: "さくら" })).status, 200); await Promise.all(work);
});

test("勝ち抜きの部屋は、作った後に仕掛けをオンにしても、観客席も落とす物も開かず、数える分も増えない。ふつうの部屋に変えると、増えた分を数える", async () => {
  const asked = [], calls = [], crowd = { getByName: () => new Proxy({}, { get: (_, m) => async () => { calls.push(m); return m === "setup" ? { screen: "s".repeat(22) } : { here: 1, total: 1 }; } }) };
  const room = await makeRoom(makeServer({ CROWD_ROOM: crowd, ROOM_DESK: { getByName: () => ({ take: async (x) => { asked.push(x.cost); return null; } }) } }), { blue: human, orange: { kind: "program", rival: 0 } }), settle = async () => { for (let i = 0; i < 40; i++) await new Promise(setImmediate); };
  const wide = await room.join("spectator"); assert.equal((await room.post("spectator", "config", { tricks: { fan: true, drop: true, rescue: true } })).status, 200); await settle();
  const { tricks, seat } = wide.last("state").view; assert.deepEqual([tricks.fan, tricks.drop, tricks.rescue, seat], [false, false, false, null]); assert.deepEqual(calls, []); assert.deepEqual(asked, [300]);
  await room.post("spectator", "config", { orange: { kind: "ai" } }); await settle(); assert.deepEqual(asked, [300, 270]); assert.ok(calls.includes("ask"), "勝ち抜きでなくなれば、観客席を開く");
});

test("実況の音声: 番号から組み立てた文だけを、鍵のある人に作る。先に作っておくのは1回ずつ", async (t) => {
  clock(t);
  const asked = [], warmed = [], desk = (out) => ({ getByName: () => ({ warm: async (x) => { warmed.push(x); }, speak: async (x) => { asked.push(x); return out(); } }) });
  const server = makeServer({ ELEVENLABS_API_KEY: "test", VOICE_DESK: desk(() => ({ audio: new Uint8Array([1, 2, 3]) })) }), room = await makeRoom(server);
  const get = (id, token = room.tokens.blue) => room.raw("GET", `voice/${id}`, { authorization: `Bearer ${token}` });
  assert.equal((await get("3-die-blue-2")).status, 200); assert.deepEqual(asked, [{ room: `kijo:${room.roomId}`, voice: "host", text: lineOf("3-die-blue-2").text, tone: "excited", typed: false }]);
  assert.deepEqual(warmed, [["host"]], "部屋を作った時に、声を準備しておく");
  assert.equal((await get("3-die-blue-2", "x".repeat(22))).status, 401); assert.equal((await get("3-die-both-2")).status, 404); assert.equal(asked.length, 1);
  await room.join("blue"); await new Promise(setImmediate); assert.equal(asked.length, 1, "対戦する画面だけなら作らない");
  // 文の一覧の目印（ハッシュ）は別のスレッドで計算されるので、回数ではなく、そろうまで待つ。多く作りすぎないことも見るため、その後も少し待つ
  const spin = async (ms, done = () => false) => { for (const from = performance.now(); performance.now() - from < ms && !done();) await new Promise(setImmediate); };
  const wait = async (n) => { await spin(5000, () => asked.length >= n); await spin(150); };
  await room.join("spectator"); await room.join("spectator"); await wait(1 + allLines().length);
  const made = asked.slice(1).map((x) => x.text); assert.equal(made.length, allLines().length); assert.equal(new Set(made).size, made.length);
  // 全部そろったと分かっている間は、次の部屋では1つも確かめない。1日たつと、もう一度だけ確かめる
  asked.length = 0; await (await makeRoom(server)).join("spectator"); await wait(0); assert.equal(asked.length, 0);
  mock.timers.setTime(Date.now() + 25 * 3_600_000); await (await makeRoom(server)).join("spectator"); await wait(allLines().length); assert.equal(asked.length, allLines().length);

  asked.length = 0; const broken = await makeRoom(makeServer({ ELEVENLABS_API_KEY: "test", VOICE_DESK: desk(() => ({ error: "resting" })) }));
  await broken.join("spectator"); await wait(1);
  assert.equal(asked.length, 1, "作れなければ、続けて頼まない");
});

test("部屋を作る回数: 共通の受付に、使う量の見積もりを渡す。いっぱいなら429で、部屋を作らない。受付が動かない時は作る", async () => {
  const asked = []; let full = null; const pass = "for-the-test-hall";
  const server = makeServer({ ARENA_PASS: pass, ROOM_DESK: { getByName: () => ({ take: async (x) => { if (full === "down") throw new Error("down"); asked.push(x); return full; } }) } });
  const make = (body, headers) => server.call("POST", "/api/rooms", { body, headers });
  assert.equal((await make({ blue: human, orange: program })).status, 201); assert.equal((await make({ blue: { kind: "ai" }, orange: program })).status, 201);
  assert.ok(asked[0].cost > asked[1].cost, "人が操作する部屋は、多めに数える"); assert.equal(asked[0].hall, 0);
  assert.equal((await make({ blue: human, orange: human }, { "x-arena-pass": pass })).status, 201); assert.deepEqual([asked[2].cost, asked[2].hall], [750, 405], "人どうしは、もっと多い。会場用の合言葉があれば、1試合の分で数える");
  for (const more of [{ tricks: { fan: false } }, { blue: human, orange: { kind: "program", rival: 0 } }]) assert.equal((await make({ blue: human, orange: program, ...more })).status, 201); assert.deepEqual(asked.splice(3).map((x) => x.cost), [300, 300], "観客席を開かない部屋（仕掛けがオフ・勝ち抜き）には、観客の分を足さない");
  assert.equal((await make({ blue: { kind: "cat" } })).status, 400); assert.equal(asked.length, 3, "形の違う依頼は数えない");
  full = "source"; const no = await make({}); assert.equal(no.status, 429); assert.equal(no.body.error.code, "source_limit"); assert.match(no.body.error.message, /会場用のURL/);
  full = "down"; assert.equal((await make({})).status, 201);
});
