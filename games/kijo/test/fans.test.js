// 推しの兵士（src/fans.js と部屋のつなぎ）。観客席は、頼まれたことを記録するだけの代用品にする
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { mock, test } from "node:test";
import { makeRoom, makeServer } from "./helpers.js";
import "../../../test/site-modules.js";
import { CHOOSE, Fans, READ, SEEN } from "../src/fans.js";
import { DROP } from "../public/shared/rules.js";

const { inviting, namesOn } = await import("../public/seats.js"), { COUNTDOWN } = await import("../src/room.js");

const settle = async () => { for (let i = 0; i < 25; i++) await new Promise(setImmediate); };
const clock = (t) => { mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"], now: Date.UTC(2027, 0, 9) }); t.after(() => mock.timers.reset()); };
const ai = (strategy) => ({ kind: "ai", strategy }), sides = { blue: ai("横から回り込む"), orange: ai("守る") };
// picks は、観客が選んだ兵士。down なら、どの頼みごとも失敗する
function seats({ picks = [], down = false } = {}) {
  const asked = [], answer = {
    setup: () => ({ here: picks.length, total: picks.length, screen: "s".repeat(22) }), ask: () => ({ here: picks.length, total: picks.length }),
    close: () => ({ total: picks.length, counts: {}, top: [], people: picks.map((pick, id) => ({ id, name: `客${id}`, pick })) }),
  };
  const get = (name) => new Proxy({}, { get: (_, method) => async (...args) => { asked.push([method, ...args, name]); if (down) throw new Error("down"); return (answer[method] ?? (() => ({})))(...args); } });
  return { asked, of: (method) => asked.filter(([m]) => m === method), env: { CROWD_ROOM: { getByName: get } } };
}
const run = async (room, until) => { for (let i = 0; i < 4000 && !until(); i++) { mock.timers.tick(100); if (i % 10 === 0) await settle(); } await settle(); };

test("観戦の画面が開くと推しを聞き、試合が始まったら締め切って声援を出し、最後に一番の働きを発表する。続けて次の試合の推しを聞く", async (t) => {
  clock(t);
  const all = ["blue", "orange"].flatMap((s) => [1, 2, 3, 4, 5].map((n) => `${s}-${n}`)), crowd = seats({ picks: all }), room = await makeRoom(makeServer(crowd.env), sides); await settle(); assert.equal(crowd.asked.length, 0, "観戦の画面が無ければ、観客席は開かない");
  await room.join("spectator"); await settle();
  assert.equal(crowd.of("ask").length, 1); const [, poll, name] = crowd.of("ask")[0];
  assert.equal(name, `kijo:${room.roomId}`); assert.equal(poll.id, "fan-1"); assert.equal(poll.options.length, 10); assert.ok(poll.stay && poll.points && !poll.secret);
  assert.equal((await room.state("spectator")).seat, "s".repeat(22)); for (const s of ["blue", "orange"]) assert.equal("seat" in (await room.state(s)), false, "会場の画面の鍵は、観戦の画面にだけ渡す");

  await pass(CHOOSE); assert.equal((await room.post("spectator", "start")).status, 200);
  await pass(COUNTDOWN - 200); assert.equal(crowd.of("close").length, 0, "秒読みの間は、まだ選べる"); await pass(400); assert.equal(crowd.of("close").length, 1, "試合の前から聞いていたので、始まったら締め切る"); assert.equal(crowd.of("cheer").at(-1)[1].options.length, 10);
  await run(room, () => room.obj.battle?.falls.length); const first = room.obj.battle.falls[0];
  mock.timers.tick(SEEN - 400); await settle(); assert.equal(crowd.of("tell").length, 0, "会場の画面で倒れるより先に、スマホへ出さない"); assert.equal(crowd.of("cheer").at(-1)[1].options.length, 10);
  mock.timers.tick(700); await settle(); const [, pad] = crowd.of("cheer").at(-1); assert.equal(pad.of, undefined, "推しが倒れた人も、途中から来た人も、応援する兵士を選べる"); assert.ok(pad.options.length >= 5 && !pad.options.some((o) => o.id.endsWith(`${first.side}-${first.number}`)), "倒れた兵士は選べない");
  assert.ok(crowd.of("tell").some(([, text, { pick }]) => text.includes("倒れた") && pick === `${first.side}-${first.number}`), "最初に倒れた兵士を推していた人にも知らせる");
  await run(room, () => room.obj.room.phase === "over"); assert.equal(crowd.of("show").length, 0, "決着の場面が終わるまで、発表しない");
  const { best, falls, winner } = room.obj.room.last;
  mock.timers.tick(14000); await settle(); assert.deepEqual(crowd.of("show").map((x) => x.slice(1, 3)), [["fan-1", `${best.side}-${best.number}`], ["win-1", winner]]);
  const about = crowd.of("tell").filter(([, , { poll: of }]) => of === "fan-1"); assert.equal(about.length, falls.reduce((n, f) => n + 1 + (!!f.by && !f.own), 0), "推しが倒した時と倒れた時だけ知らせる");
  mock.timers.tick(12500); await settle(); assert.equal(crowd.of("ask").at(-1)[1].id, "fan-2");
});

test("勝つ方の予想は、差が付く前（推しを締め切った直後）に1回だけ聞く。声援のボタンは、その後ろに用意しておく。見ている人がいなければ、すぐ片付ける。決着したら、勝ち負けが出る前に締め切る", async (t) => {
  clock(t);
  for (const picks of [["blue-1"], []]) {
    const crowd = seats({ picks }), room = await makeRoom(makeServer(crowd.env), sides); await room.join("spectator"); await pass(CHOOSE); await room.post("spectator", "start");
    const bets = () => crowd.of("ask").filter(([, x]) => x.id === "win-1"); await pass(COUNTDOWN + 200); assert.equal(room.obj.battle.falls.length, 0); const order = crowd.asked.slice(crowd.asked.findIndex(([m]) => m === "close")).map(([m, x]) => `${m} ${x?.id ?? x}`).filter((x) => /^(close fan|ask|cheer)/.test(x));
    assert.deepEqual(order.slice(0, 3), ["close fan-1", "ask win-1", "cheer cheer-1"], "予想を先に出し、声援の画面を一瞬見せてから替えることはしない");
    await pass(5400); assert.ok(crowd.of("clear").some(([, id]) => id === "win-1"), "予想は5秒で終わり、すぐ声援の画面へ戻る");
    await run(room, () => room.obj.room.phase === "over"); mock.timers.tick(100); await settle(); assert.equal(bets().length, 1); assert.deepEqual(bets()[0][1].options.map((o) => o.id), ["blue", "orange"]);
    assert.equal(crowd.of("close").filter(([, id]) => id === "win-1").length, picks.length); assert.equal(crowd.of("show").length, 0);
    mock.timers.tick(14000); await settle(); assert.equal(crowd.of("show").filter(([, id]) => id === "win-1").length, picks.length); assert.ok(crowd.of("clear").some(([, id]) => id === "win-1"));
  }
});

test("観客席に渡す物と、観戦の画面に届く物に、対戦する人に不利な情報（作戦の文、まだ動いていない作戦、狙い、行き先）は入らない", async (t) => {
  clock(t);
  const secret = "ひみつの作戦。弱った敵から狙う。残り1人になったら守る。", crowd = seats({ picks: ["blue-1"] }), room = await makeRoom(makeServer(crowd.env), { blue: ai(secret), orange: { kind: "human" }, tricks: { drop: true, rescue: true } }), wide = await room.join("spectator"), man = await room.join("orange"); await settle();
  await room.post("orange", "ready"); await room.post("spectator", "start"); await settle();
  for (let i = 0; i < 700 && room.obj.battle; i++) {
    mock.timers.tick(100); if (i % 5 === 0) await settle();
    const f = man.last("frame"), foe = f?.units.find((u) => u[1] === 0 && u[8] > 0), own = f?.units.find((u) => u[1] === 1 && u[8] > 0);
    if (i % 30 === 0 && foe && own) { man.say({ type: "aim", id: foe[0] }); man.say({ type: "move", id: own[0], x: own[2], z: own[3] - 0.2 }); }
  }
  assert.ok(man.last("mine"), "本人には届く"); assert.equal(wide.last("mine"), undefined);
  const orders = wide.received.filter((m) => m.type === "frame").flatMap((m) => m.events).filter(([n]) => n === "order"); for (const e of orders) assert.equal(e.length, 4, "動いた作戦は、行動の名前だけ");
  assert.doesNotMatch(JSON.stringify([crowd.asked, wide.received]), /ひみつ|"(aim|goals|strategy|rules)":/);
  for (const m of wide.received) if (m.type === "frame") assert.deepEqual(Object.keys(m).filter((k) => /aim|goal|plan|rule/i.test(k)), []);
});

test("勝ち抜きの部屋では、観客席を開かず、ルールが変わる仕掛けも入らない", async (t) => {
  clock(t);
  const crowd = seats({ picks: ["blue-1"] }), room = await makeRoom(makeServer(crowd.env), { blue: { kind: "human" }, orange: { kind: "program", rival: 0 }, tricks: { drop: true, rescue: true } }), man = await room.join("blue"); await room.join("spectator"); await settle(); // 観戦の画面が開いていても、開かない
  await room.post("blue", "ready"); if (room.obj.room.phase !== "playing") await room.post("spectator", "start"); await settle(); assert.equal(room.obj.room.phase, "playing"); await run(room, () => room.obj.room.phase === "over"); mock.timers.tick(30000); await settle();
  assert.equal(crowd.asked.length, 0); const { tricks } = man.last("state").view; assert.equal(tricks.drop || tricks.rescue, false); assert.equal(room.obj.room.last.rescue, undefined);
});

test("答え合わせ: だれも書いていない作戦（見本のまま・空のまま）では出さない", async (t) => {
  clock(t);
  const { SAMPLES } = await import("../public/shared/plan.js"), end = async (blue) => { const room = await makeRoom(makeServer(), { blue: ai(blue), orange: ai(SAMPLES[1].text) }), wide = await room.join("spectator"); await room.post("spectator", "start"); await run(room, () => room.obj.room.phase === "over"); return wide.last("state").view.answer; };
  assert.equal(await end(SAMPLES[0].text), null); assert.equal(await end(""), null); assert.deepEqual((await end("横から回り込む")).need, ["blue"]);
});

test("続けて次の試合を始めても、前の試合の発表は抜けず、新しい推しを聞く", async (t) => {
  clock(t);
  const crowd = seats({ picks: ["blue-1"] }), room = await makeRoom(makeServer(crowd.env), sides); await room.join("spectator"); await settle();
  await room.post("spectator", "start"); await run(room, () => room.obj.room.phase === "over");
  await room.post("spectator", "rematch"); await settle();
  assert.deepEqual(crowd.asked.filter(([m]) => m === "show" || m === "ask").map(([m, x]) => `${m} ${x.id ?? x}`), ["ask fan-1", "ask win-1", "show fan-1", "show win-1", "ask fan-2"]);
});

// 観客席の返事が遅い時。hold に書いた頼みごとは、free() するまで返ってこない。slow.fail に書いた物は、届かない
function slowSeats(hold = "") {
  const asked = [], gate = [], out = { ask: { here: 2, total: 2 }, close: { total: 2, counts: { sugar: 2 }, top: ["sugar"], people: [] } }, slow = { hold };
  const fans = new Fans({ CROWD_ROOM: { getByName: () => new Proxy({}, { get: (_, m) => async (...a) => { const id = `${m} ${a[0]?.id ?? a[0]}`; asked.push(id); if (slow.fail && id.startsWith(slow.fail)) throw new Error("down"); if (id === slow.hold) await new Promise((go) => gate.push(go)); return out[m] ?? {}; } }) } }, "x".repeat(22));
  return { fans, asked, slow, free: async () => { slow.hold = ""; gate.splice(0).forEach((go) => go()); await settle(); } };
}
const pass = async (ms) => { for (let i = 0; i < ms / 100; i++) { mock.timers.tick(100); await settle(); } };

// 試合が始まってから、観戦の画面を開く。推しを聞くのも、それから
const startLate = async (room, at = 2000) => { await room.join("blue"); await room.post("spectator", "start"); await pass(COUNTDOWN + at); await room.join("spectator"); await settle(); };

const BLIND = 1800; // だれかが倒れてから、締め切るまで。会場の画面で倒れるのは、いちばん早くても 2140 ミリ秒後
const strike = (b) => b.hurt(b.alive("orange")[0], 9, b.alive("blue")[0], 0, 1, "shot");

test("試合が始まってから推しを聞いた時は、選ぶ時間（CHOOSE）を取ってから締め切る。その間にだれかが倒れたら、それが会場の画面に出る前に締め切り、予想は開かない", async (t) => {
  clock(t);
  for (const fall of [false, true]) {
    const crowd = seats({ picks: ["blue-1"] }), room = await makeRoom(makeServer(crowd.env), sides), closed = () => crowd.of("close").filter(([, id]) => id === "fan-1").length; await startLate(room); assert.equal(crowd.of("ask").length, 1); const b = room.obj.battle, hurt = b.hurt.bind(b); b.hurt = () => {};
    if (!fall) { await pass(CHOOSE - 400); assert.equal(closed(), 0); await pass(700); assert.equal(closed(), 1); continue; }
    await pass(1000); hurt(b.alive("orange")[0], 9, b.alive("blue")[0], 0, 1, "shot"); await pass(BLIND - 200); assert.equal(closed(), 0); await pass(400); assert.equal(closed(), 1, "倒れたのを会場の画面で見てから、推しを変えられる");
    assert.equal(crowd.of("cheer").at(-1)[1].options.length, 10, "会場の画面で倒れるまでは、倒れた兵士も並べておく"); await pass(SEEN - BLIND + 200); assert.equal(crowd.of("cheer").at(-1)[1].options.length, 9);
    await pass(8000); assert.ok(!b.result); assert.equal(crowd.of("ask").filter(([, x]) => x.id === "win-1").length, 0, "人数の差が付いてから、勝つ方を予想できる");
  }
});

test("勝つ方の予想を受け付けている間にだれかが倒れたら、それが会場の画面に出る前に締め切る。残りの時間の方が短ければ、そのまま", async (t) => {
  clock(t);
  for (const [at, more] of [[1000, BLIND], [4400, 800]]) { // [予想が始まってから倒れるまで, 倒れてから締め切るまで]
    const crowd = seats({ picks: ["blue-1"] }), room = await makeRoom(makeServer(crowd.env), sides), closed = () => crowd.of("close").filter(([, id]) => id === "win-1").length; await room.join("spectator"); await pass(CHOOSE); await room.post("spectator", "start");
    const b = room.obj.battle, hurt = b.hurt; b.hurt = () => {}; for (let i = 0; i < 80 && !crowd.of("ask").some(([, x]) => x.id === "win-1"); i++) await pass(100);
    await pass(at); b.hurt = hurt; strike(b); b.hurt = () => {}; await pass(more - 300); assert.equal(closed(), 0, `${at}: 早すぎる`); await pass(600); assert.equal(closed(), 1, `${at}: 人数の差を見てから、予想を変えられる`);
    assert.equal(crowd.of("cheer").at(-1)[1].options.length, 10); await pass(SEEN); assert.equal(closed(), 1); assert.equal(crowd.of("cheer").at(-1)[1].options.length, 9);
  }
  // 予想を聞いた返事を待つ間に倒れた時も、締め切りは延びない
  const { fans, asked, free } = slowSeats("ask win-1"), units = ["blue", "orange"].map((side, i) => ({ id: i + 1, side, number: 1, dead: i === 1 })); fans.run(() => fans.guess(1)); await pass(500); fans.saw(1, [["die", 2, 0, 1]], units); await pass(1000); await free(); assert.ok(!asked.includes("close win-1")); await pass(1000); assert.ok(asked.includes("close win-1"));
});

test("会場の隅の参加用QRコードは、推しを締め切った後も、だれかが倒れるまで出しておく", () => {
  const cheer = (n) => ({ options: Array(n).fill({}) }), closed = { state: "flipped" };
  assert.deepEqual([{ stay: { state: "open" } }, { stay: closed, cheer: cheer(10) }, { stay: closed, cheer: cheer(9) }, { stay: { state: "shown" }, cheer: null }].map(inviting), [true, true, false, false]);
});

test("推しを早く締め切っても、机に落とす物を最初に聞く時は変わらない（最初の1人が倒れた後か、25秒たってから）", async (t) => {
  clock(t);
  const crowd = seats({ picks: ["blue-1"] }), room = await makeRoom(makeServer(crowd.env), { ...sides, tricks: { drop: true } }), drops = () => crowd.of("ask").filter(([, x]) => x.id.startsWith("drop")).length; await room.join("spectator"); await settle(); await room.post("spectator", "start"); await settle();
  room.obj.battle.hurt = () => {}; await pass(COUNTDOWN + 24500); assert.equal(crowd.of("close").length > 0, true); assert.equal(drops(), 0); await pass(1500); assert.equal(drops(), 1);
});

test("次の試合へ進んだら、順番を待っていた前の試合の投票と予想は開かない", async (t) => {
  clock(t);
  const { fans, asked, free } = slowSeats("tell slow"), told = []; fans.run(() => fans.crowd.tell("slow")); await settle();
  fans.vote(1, 1, [], () => told.push("begin"), (x) => told.push(x)); fans.settle(); fans.ask(2); await free(); await pass(12000);
  assert.deepEqual(asked.filter((x) => /drop-1/.test(x) && !x.startsWith("clear")), []); assert.deepEqual(told.filter(Boolean), []);
  // 推しの締め切りの返事を待つ間に、次へ進んだ時は、予想も聞かない
  const b = slowSeats("close fan-1"); let going = true; b.fans.run(() => b.fans.close(1, () => going)); await settle(); going = false; b.fans.settle(); b.fans.run(() => b.fans.ask(2)); await b.free(); await pass(12000);
  assert.ok(!b.asked.includes("ask win-1")); assert.equal(b.asked.at(-1), "ask fan-2");
});

test("前の試合の投票の返事が、次の試合が始まってから届いても、新しい投票を片付けず、前の結果も出さない", async (t) => {
  clock(t);
  for (const late of ["ask drop-1-1", "close drop-1-1"]) {
    const { fans, asked, free } = slowSeats(late), old = [], now = []; fans.vote(1, 1, [], () => old.push("begin"), (x) => old.push(x)); await settle(); if (late.startsWith("close")) await pass(DROP.vote * 1000 + 300);
    fans.settle(); fans.vote(2, 1, [], () => now.push("begin"), (x) => (now.push(x), true)); old.length = 0; await free(); assert.deepEqual(now, ["begin"]); const from = asked.length;
    await pass(DROP.vote * 1000 - 100); assert.deepEqual(asked.slice(from), [], `${late}: 新しい投票の間に、前の試合の片付けが割り込まない`); assert.deepEqual(old, []);
    await pass(400); assert.deepEqual(asked.slice(from), ["close drop-2-1", "clear drop-2-1"], "締め切ったら、すぐ声援の画面へ戻す"); await pass(SEEN + 3300); assert.deepEqual(asked.slice(from + 2), [], "決まった物を知らせるのは、机に落ちてから"); assert.deepEqual(now, ["begin", "sugar"]);
  }
  const { fans, asked, free } = slowSeats("close win-1"); fans.run(() => fans.guess(1)); await pass(9500); assert.ok(asked.includes("close win-1")); fans.settle(); fans.vote(2, 1, [], () => {}, () => true); await free(); const from = asked.length;
  await pass(5000); assert.deepEqual(asked.slice(from), [], "前の試合の予想の片付けが、新しい投票を消さない");
});

test("投票の片付けが届かなかった時は、次の試合へ進む時に、もう一度片付ける。届いた後は、くり返さない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  const { fans, asked, slow } = slowSeats(), clears = () => asked.filter((x) => x === "clear drop-1-1").length; fans.vote(1, 1, [], () => {}, () => true); slow.fail = "clear drop-1-1"; await pass(DROP.vote * 1000 + SEEN + 3700); assert.equal(clears(), 1);
  fans.settle(); await settle(); assert.equal(clears(), 2, "もう一度"); slow.fail = ""; // まだ届かない
  const now = []; fans.settle(); fans.vote(2, 1, [], () => now.push("begin"), (x) => (now.push(x), true)); await settle(); assert.equal(clears(), 3); assert.deepEqual(now, ["begin"], "新しい投票は、そのまま始まる");
  await pass(DROP.vote * 1000 + SEEN + 3700); fans.settle(); await settle(); assert.equal(clears(), 3); assert.deepEqual(now, ["begin", "sugar"]);
  // 観客席がずっと止まっていても、やり直しは溜まらない（新しい3つだけ）
  const c = slowSeats(); c.slow.fail = "clear drop-"; for (let i = 1; i <= 8; i++) { c.fans.vote(i, 1, [], () => {}, () => true); await settle(); c.fans.settle(); await settle(); } assert.deepEqual([...c.fans.left], ["drop-6-1", "drop-7-1", "drop-8-1"]);
  // 次へ進む時の片付けが届かなくても、前の試合の続きは止まり、次の機会に片付ける
  const b = slowSeats(), old = []; b.fans.vote(1, 1, [], () => old.push("begin"), (x) => old.push(x)); await settle(); b.slow.fail = "clear drop-1-1"; b.fans.settle(); await settle(); b.slow.fail = ""; await pass(DROP.vote * 1000 + 500); assert.deepEqual(old, ["begin"]); b.fans.settle(); await settle(); assert.equal(b.asked.filter((x) => x === "clear drop-1-1").length, 2);
});

test("最初の1人が倒れてすぐ決着した時と、物を落とす投票もある試合では、勝つ方の予想を開かない", async (t) => {
  clock(t);
  for (const drop of [false, true]) {
    const crowd = seats({ picks: ["blue-1"] }), room = await makeRoom(makeServer(crowd.env), { ...sides, tricks: { drop } }); if (drop) { await room.join("spectator"); await settle(); await room.post("spectator", "start"); } else await startLate(room); await pass(1000); const b = room.obj.battle; b.hurt(b.alive("orange")[0], 9, b.alive("blue")[0], 0, 1, "shot"); await pass(300); assert.ok(!b.result, "まだ決着していない");
    if (drop) await run(room, () => room.obj.room.phase === "over"); else for (const u of b.alive("orange")) b.hurt(u, 9, b.alive("blue")[0], 0, 1, "shot");
    await pass(15000); assert.equal(room.obj.room.phase, "over"); assert.equal(crowd.of("ask").filter(([, x]) => x.id === "win-1").length, 0);
  }
});

test("最初の1人が倒れたのと同時に決着した時も、会場の画面に出る前に推しを締め切る。声援のボタンは、会場の画面で倒れるまで減らさない", async (t) => {
  clock(t);
  const crowd = seats({ picks: ["blue-1"] }), room = await makeRoom(makeServer(crowd.env), sides); await startLate(room); await pass(1000); const b = room.obj.battle; assert.equal(b.falls.length, 0); assert.equal(crowd.of("ask").length, 1);
  for (const u of b.alive("orange")) b.hurt(u, 9, b.alive("blue")[0], 0, 1, "shot"); await pass(BLIND - 200); assert.equal(room.obj.room.phase, "over"); assert.equal(crowd.of("close").length, 0); await pass(400); assert.equal(crowd.of("close").length, 1); assert.equal(crowd.of("cheer").at(-1)[1].options.length, 10, "決着したことが、スマホで先に分かる"); await pass(SEEN - BLIND); assert.equal(crowd.of("cheer").at(-1)[1].options.length, 5);
  // 受付中の予想は、決着したらすぐ締め切る。対戦している人の端末には、もう結果が出ているので、待つと、勝った側へ変えて1点を取れる
  const { fans, asked } = slowSeats(); fans.run(() => fans.guess(1)); await pass(500); fans.end(1, null, "blue", 9000, () => {}); await pass(100); assert.ok(asked.includes("close win-1"), "決着の後も、予想を変えられる");
});

// 本物の観客席（worker/crowd/room.js）を、部屋とつなぐ。phone(名前) で観客が入る
async function realSeats() {
  const { CrowdRoom } = await import("../../../worker/crowd/room.js"), db = new DatabaseSync(":memory:"), socks = [];
  const crowd = new CrowdRoom({ storage: { sql: { exec(q, ...a) { const st = db.prepare(q), rows = /^\s*SELECT/i.test(q) ? st.all(...a) : (st.run(...a), []); return { toArray: () => rows }; } }, async setAlarm() {} }, getWebSockets: () => socks, setWebSocketAutoResponse() {}, waitUntil() {} }, {});
  const join = async (hello) => { let note = { since: Date.now(), line: `l${socks.length}` }; const got = [], ws = { readyState: 1, send: (x) => got.push(JSON.parse(x)), close() { this.readyState = 3; }, serializeAttachment: (x) => { note = x; }, deserializeAttachment: () => note }; socks.push(ws); const say = (m) => crowd.webSocketMessage(ws, JSON.stringify(m)); await say({ type: "hello", ...hello }); return { say, got, get view() { return got.findLast((m) => m.type === "state").view; } }; };
  return { crowd, env: { CROWD_ROOM: { getByName: () => crowd } }, screen: () => join({ role: "screen", key: crowd.meta.screen }), phone: (name, key = String(socks.length)) => join({ role: "phone", key: key.padStart(22, "k"), name }) };
}
const can = (p) => p.view.cheer?.options.map((o) => o.id) ?? [], cheer = async (p, option) => { const { id, turn } = p.view.cheer; await p.say({ type: "cheer", id, turn, option, hits: { 0: 1 } }); await pass(400); };

test("本物の観客席を通して: 推しが倒れたら、残っている兵士へ何度でも選び直せる。点は、最初に選んだ兵士と、勝つ方の予想だけで決まる", async (t) => {
  clock(t);
  const seat = await realSeats(), room = await makeRoom(makeServer(seat.env), sides); await room.join("spectator"); await settle();
  const wide = await seat.screen(), [yuki, haru, late] = [await seat.phone("ゆき"), await seat.phone("はる"), await seat.phone("そら")]; await pass(300);
  await yuki.say({ type: "pick", poll: "fan-1", option: "blue-3" }); await haru.say({ type: "pick", poll: "fan-1", option: "blue-1" }); assert.match(yuki.view.stay.note, /最初の推し/, "点の決まり方を、選ぶ前に書いておく");
  await pass(CHOOSE); await room.post("spectator", "start"); await pass(6000); const b = room.obj.battle, hurt = b.hurt.bind(b), at = (id) => b.units.find((u) => `${u.side}-${u.number}` === id), down = (id, by) => hurt(at(id), 9, at(by), 0, 1, "shot"); b.hurt = () => {}; // ここからは、決めた兵士だけが倒れる
  const shouts = () => wide.got.filter((m) => m.type === "cheer").flatMap((m) => m.from.map((x) => x.option));
  assert.equal(haru.view.poll.id, "win-1", "先に、勝つ方の予想"); for (const p of [yuki, haru, late]) await p.say({ type: "pick", poll: "win-1", option: "blue" });
  await pass(3500); assert.equal(haru.view.poll, null, "予想が片付いて、声援の画面になる"); assert.equal(can(haru).length, 10); assert.equal(haru.view.me.to, "blue-1");
  down("blue-1", "orange-1"); await pass(SEEN - 200); assert.equal(can(haru).length, 10, "会場の画面で倒れるより先に、ボタンを減らさない"); await pass(700);
  assert.ok(haru.got.some((m) => m.type === "tell" && /青1番が倒れた/.test(m.text) && /選んで/.test(m.text))); assert.equal(can(haru).length, 9); assert.ok(!can(haru).includes("blue-1")); assert.equal(haru.view.cheer.of ?? null, null); assert.match(haru.view.cheer.title, /最初の推し/);
  await cheer(haru, "blue-2"); await cheer(late, "blue-2"); assert.deepEqual(shouts(), ["blue-2", "blue-2"], "途中から来た人も送れる");
  down("blue-2", "orange-1"); await pass(SEEN + 400); assert.equal(can(haru).length, 8); await cheer(haru, "blue-3"); assert.equal(shouts().at(-1), "blue-3", "2人目が倒れても、また選び直せる");
  for (const id of ["blue-4", "blue-5"]) down(id, "orange-1"); for (let n = 1; n <= 5; n++) down(`orange-${n}`, "blue-3"); await pass(SEEN + 400);
  assert.deepEqual(can(haru), ["blue-3"]); assert.match(haru.view.cheer.title, /^最後の青3番に声援を送ろう/, "1人しか残っていなければ、選ぶボタンは出ないので「選んで」と書かない"); await pass(16000); assert.equal(room.obj.room.phase, "over");
  assert.deepEqual([yuki, haru, late].map((p) => p.view.me.score), [2, 1, 1], "一番の働き（青3番）を後から応援しても、1点は、最初から推していた人だけ");
});

test("本物の観客席を通して: 声援は、その試合で選んだ推しから始まり、前の試合の相手は残らない。会場の画面を開き直しても、名札はいまの応援先のまま", async (t) => {
  clock(t);
  const seat = await realSeats(), room = await makeRoom(makeServer(seat.env), sides); await room.join("spectator"); await settle();
  const wide = await seat.screen(), yuki = await seat.phone("ゆき", "a"), haru = await seat.phone("はる", "b"), names = (w) => Object.fromEntries(namesOn(w.view)); await pass(300);
  const pads = async () => { await room.post("spectator", "start"); await run(room, () => room.obj.battle?.falls.length); await pass(SEEN + 10000); };
  await yuki.say({ type: "pick", poll: "fan-1", option: "blue-3" }); await haru.say({ type: "pick", poll: "fan-1", option: "blue-3" }); await pass(300); assert.deepEqual(names(wide), { "blue-3": ["ゆき", "はる"] });
  await pads(); assert.equal(yuki.view.me.to, "blue-3", "もう一度選ばせない"); const other = can(yuki).find((x) => x !== "blue-3"); await cheer(yuki, other); await pass(300);
  const again = await seat.screen(); await pass(300); assert.deepEqual(names(again), { "blue-3": ["はる"], [other]: ["ゆき"] }, "開き直すと、最初の推しに戻っている");
  await run(room, () => room.obj.room.phase === "over"); await pass(16000); assert.deepEqual(names(again), {});
  await room.post("spectator", "rematch"); await pass(500); assert.equal(yuki.view.stay.id, "fan-2"); await yuki.say({ type: "pick", poll: "fan-2", option: "orange-4" }); await pads(); assert.equal(yuki.view.me.to, "orange-4");
  const back = await seat.phone("はる", "b"); assert.equal(back.view.cheer.id, "cheer-2"); assert.equal(back.view.me.to, null, "選ばなかった試合に、前の試合の推しが残っている");
});

const crash = (room) => { for (const id of room.obj.crew.timers) clearTimeout(id); room.restart(); }; // サーバーが入れ替わる。前のサーバーの時計は、全部止まる

test("本物の観客席を通して: 試合の途中や結果の発表中にサーバーが入れ替わったら、前の試合の投票・予想・声援を片付けてから、次の推しを聞く", async (t) => {
  clock(t);
  for (const when of ["予想", "声援", "落とす物", "結果"]) {
    const seat = await realSeats(), room = await makeRoom(makeServer(seat.env), { ...sides, tricks: { drop: when === "落とす物" } }); await room.join("spectator"); await settle(); const yuki = await seat.phone("ゆき"); await pass(CHOOSE); await room.post("spectator", "start");
    const b = room.obj.battle, hurt = b.hurt; b.hurt = () => {}; const now = () => yuki.view.poll?.id ?? yuki.view.cheer?.id;
    await pass(COUNTDOWN + 1000); if (when === "声援") await pass(8000); if (when === "落とす物") for (let i = 0; i < 400 && !/^drop/.test(now()); i++) await pass(100);
    if (when === "結果") { b.hurt = hurt; for (const u of b.alive("orange")) b.hurt(u, 9, b.alive("blue")[0], 0, 1, "shot"); await pass(2000); assert.equal(room.obj.room.phase, "over"); }
    assert.match(now(), { 予想: /^win-1$/, 声援: /^cheer-1$/, 落とす物: /^drop-1-1$/, 結果: /^(win|cheer)-1$/ }[when], `${when}: ${now()} ${room.obj.battle?.time}秒`);
    crash(room); await sleep(room, 31000 + (when === "結果" ? READ : 0)); // 見回りは30秒ごと。結果の時は、点を付けて、読み終わるのを待ってから片付ける
    assert.equal(yuki.view.poll, null, `${when}: 前の試合の投票が残っている`); assert.equal(yuki.view.cheer, null, `${when}: 前の試合の声援が残っている`); assert.equal(yuki.view.stay.id, "fan-2", when); assert.equal(yuki.view.stay.state, "open");
    await yuki.say({ type: "pick", poll: "fan-2", option: "blue-3" }); crash(room); await room.join("spectator"); await pass(300); assert.equal(yuki.view.stay.pick, "blue-3", `${when}: 準備中にもう一度入れ替わっても、選んだ推しは消さない`);
  }
});

// 観客が2人いる部屋で、決着させる。ゆきは推しも予想も当たり、はるは両方はずれ
async function decided(env = (seat) => seat.env) {
  const seat = await realSeats(), room = await makeRoom(makeServer(env(seat)), sides); await room.join("spectator"); await settle();
  const [yuki, haru] = [await seat.phone("ゆき"), await seat.phone("はる")]; await pass(300); await yuki.say({ type: "pick", poll: "fan-1", option: "blue-1" }); await haru.say({ type: "pick", poll: "fan-1", option: "orange-1" });
  await pass(CHOOSE); await room.post("spectator", "start"); const b = room.obj.battle, hurt = b.hurt.bind(b); b.hurt = () => {}; await pass(COUNTDOWN + 1000);
  await yuki.say({ type: "pick", poll: "win-1", option: "blue" }); await haru.say({ type: "pick", poll: "win-1", option: "orange" }); await pass(6000);
  const by = b.units.find((u) => u.side === "blue" && u.number === 1); for (const u of b.alive("orange")) hurt(u, 9, by, 0, 1, "shot"); await pass(2000); assert.equal(room.obj.room.phase, "over");
  return { seat, room, yuki, haru, scores: () => [yuki, haru].map((p) => p.view.me.score) };
}

test("本物の観客席を通して: 決着してから点を付けるまでの間にサーバーが入れ替わっても、当たった人の点は消えない。会場の画面より先には付けず、二重にも付けない", async (t) => {
  clock(t);
  for (const again of [false, true]) {
    const { room, yuki, scores } = await decided(); assert.deepEqual(scores(), [0, 0]);
    crash(room); await room.join("spectator"); await pass(1000); assert.deepEqual(scores(), [0, 0], "会場の画面に結果が出る前に、点で分かる");
    if (again) { await room.post("spectator", "rematch"); await pass(500); } else await pass(8000); // 待たずに次の試合を始めても、点は消えない
    assert.deepEqual(scores(), [2, 0]); crash(room); await room.join("spectator"); await pass(30000); assert.deepEqual(scores(), [2, 0], "二重に付けている");
    assert.equal(yuki.view.stay.id, again ? "fan-3" : "fan-2"); assert.equal(room.obj.room.due, null); // again: 中断した2試合目の次
  }
});

// 予約された見回り（アラーム）だけで進める。だれも操作せず、開き直しもしない。返り値は、起きた回数
async function sleep(room, ms) {
  let woke = 0;
  for (let i = 0; i < ms / 1000; i++) { mock.timers.tick(1000); await settle(); if (room.ctx.alarmAt !== null && room.ctx.alarmAt <= Date.now()) { room.ctx.alarmAt = null; woke++; await room.obj.alarm(); await settle(); } }
  return woke;
}

test("本物の観客席を通して: 結果の発表中にサーバーが入れ替わり、だれも何もしなくても、予約された見回りが起こし、点を付けて次の推しを聞く。済んだら見回りをやめる", async (t) => {
  clock(t);
  const { room, yuki, scores } = await decided(); await sleep(room, 1000); assert.notEqual(room.ctx.alarmAt, null, "見回りの予約が消えている"); crash(room);
  await sleep(room, 60000); assert.deepEqual(scores(), [2, 0]); assert.equal(yuki.view.stay.id, "fan-2"); assert.equal(yuki.view.cheer, null); assert.equal(room.ctx.alarmAt, null); assert.equal(await sleep(room, 60000), 0, "済んだ後も、起き続けている");
  const quiet = await decided(); await sleep(quiet.room, 60000); assert.deepEqual(quiet.scores(), [2, 0]); assert.equal(quiet.yuki.view.stay.id, "fan-2", "入れ替わらなければ、今までどおり"); assert.equal(quiet.room.ctx.alarmAt, null);
});

test("本物の観客席を通して: 点を付ける知らせが観客席に届かなかった時は、届いてから、次の推しを聞く", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  const state = { down: false }, env = (seat) => ({ CROWD_ROOM: { getByName: () => new Proxy({}, { get: (_, m) => async (...a) => { if (state.down) throw new Error("down"); return seat.crowd[m](...a); } }) } });
  const { yuki, scores } = await decided(env); state.down = true; await pass(20000); assert.deepEqual(scores(), [0, 0]); state.down = false; await pass(20000);
  assert.deepEqual(scores(), [2, 0]); assert.equal(yuki.view.stay.id, "fan-2");
});

test("サーバーが入れ替わった後の片付けが失敗しても、部屋は止まらない。片付けは、届くまでやり直し、その前に次の推しは聞かない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  const crowd = seats({ picks: ["blue-1"] }), seat = crowd.env.CROWD_ROOM.getByName, state = { down: false }, env = { CROWD_ROOM: { getByName: (n) => new Proxy({}, { get: (_, m) => async (...a) => { const out = await seat(n)[m](...a); if (state.down && m === "clear" && a[0] === undefined) throw new Error("down"); return out; } }) } };
  const room = await makeRoom(makeServer(env), sides); await room.join("spectator"); await pass(CHOOSE); await room.post("spectator", "start"); await pass(COUNTDOWN + 1000);
  state.down = true; crash(room); await sleep(room, 31000); const fans = () => crowd.of("ask").filter(([, x]) => x.id === "fan-2").length, sweeps = () => crowd.of("clear").filter((x) => x[1] === null || x.length === 2).length;
  assert.equal(sweeps() > 0, true); assert.equal(fans(), 0); crash(room); // やり直す前に、もう一度入れ替わる
  assert.equal((await room.post("spectator", "start")).status, 200); await pass(COUNTDOWN + 1000); assert.equal(room.obj.room.phase, "playing"); assert.ok(room.obj.battle); assert.equal(fans(), 0);
  state.down = false; const n = sweeps(); await pass(4000); assert.equal(sweeps(), n + 1, "やり直していない"); assert.equal(fans(), 1); await pass(10000); assert.equal(sweeps(), n + 1, "届いた後は、くり返さない");
});

test("片付けが残っている間に別の投票が出ていたら、推しは聞かずに待ち、投票が片付いたら呼び直す。投票を聞けなかった時も、そこで止まらない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  const a = slowSeats(), done = []; a.slow.fail = "ask drop-1-1"; await a.fans.vote(1, 1, [], () => {}, (x) => done.push(x)); assert.deepEqual(done, [null]); assert.equal(a.fans.voted, null, "聞けなかった投票が、出たままの扱いになっている");
  const crowd = seats({ picks: ["blue-1"] }), room = await makeRoom(makeServer(crowd.env), sides); await room.join("spectator"); await settle(); await room.post("spectator", "start"); await pass(1000); crash(room); // 片付けが残る
  const { crew } = room.obj, fans = () => crowd.of("ask").filter(([, x]) => x.id === "fan-2").length, sweeps = () => crowd.of("clear").filter((x) => x.length === 2).length;
  assert.equal(room.obj.room.messy, true); crew.vote(1, 1, [], () => {}, () => {}); await settle(); const n = sweeps(); await room.obj.openSeats(); assert.deepEqual([sweeps(), fans()], [n, 0], "投票を残したまま、推しを聞いている");
  await pass(DROP.vote * 1000 + 500); assert.deepEqual([sweeps(), fans(), room.obj.room.messy], [n + 1, 1, false]); await pass(5000); assert.deepEqual([sweeps(), fans()], [n + 1, 1]);
});

test("試合の直前に推しを聞き、すぐサーバーが入れ替わっても、選ぶ時間（CHOOSE）は変わらない", async (t) => {
  clock(t);
  const crowd = seats({ picks: ["blue-1"] }), room = await makeRoom(makeServer(crowd.env), sides), closed = () => crowd.of("close").length; await room.join("spectator"); await settle(); assert.equal(crowd.of("ask").length, 1);
  await pass(1000); room.restart(); assert.equal((await room.post("spectator", "start")).status, 200); room.obj.battle.hurt = () => {}; await pass(CHOOSE - 1400); assert.equal(crowd.of("ask").length, 1); assert.equal(closed(), 0, "8秒たつ前に締め切った"); await pass(800); assert.equal(closed(), 1);
});

test("本物の観客席を通して: 声援を送った直後に別の兵士が倒れ、ボタンを出し直しても、その声援は会場の画面に届く。倒れた兵士への声援だけは届かない", async (t) => {
  clock(t);
  const seat = await realSeats(), fans = new Fans(seat.env, "x".repeat(22)); await fans.open(); const wide = await seat.screen(), yuki = await seat.phone("ゆき"), haru = await seat.phone("はる"); await fans.pad(1); await pass(300);
  const send = (p, option) => p.say({ type: "cheer", id: "cheer-1", turn: p.view.cheer.turn, option, hits: { 0: 1 } }); await send(yuki, "blue-2"); await send(haru, "orange-3");
  fans.up = fans.up.filter((x) => x.id !== "orange-3"); await fans.pad(1); await pass(12000);
  assert.deepEqual(wide.got.filter((m) => m.type === "cheer").flatMap((m) => m.from.map((x) => x.option)), ["blue-2"]);
});

test("机に落とす物は、会場の画面で落ちた後に、スマホへ1回だけ知らせる。推しの仕掛けがオフの時も同じ。落ちる前に決着したら、知らせない", async (t) => {
  clock(t);
  for (const [fan, early] of [[true, false], [false, false], [true, true]]) {
    const crowd = seats({ picks: ["blue-1"] }), answer = crowd.env.CROWD_ROOM.getByName, env = { CROWD_ROOM: { getByName: (n) => { const seat = answer(n); return new Proxy({}, { get: (_, m) => async (...a) => { const out = await seat[m](...a); return m === "close" ? { ...out, top: ["sugar"] } : out; } }); } } };
    const room = await makeRoom(makeServer(env), { ...sides, tricks: { fan, drop: true } }), name = `推し${fan} 決着${early}`, told = () => crowd.of("tell").map(([, x]) => x).filter((x) => /角砂糖/.test(x)); await room.join("spectator"); await settle(); await room.post("spectator", "start"); await settle();
    const b = room.obj.battle, hurt = b.hurt; b.hurt = () => {}; for (let i = 0; i < 600 && !b.falling; i++) await pass(100); assert.ok(b.falling, name);
    if (early) { await pass(1000); b.hurt = hurt; for (const u of b.alive("orange")) b.hurt(u, 9, b.alive("blue")[0], 0, 1, "shot"); await pass(30000); assert.equal(room.obj.room.phase, "over"); assert.deepEqual(told(), [], name); continue; }
    for (let i = 0; i < 60 && b.falling; i++) await pass(100); await pass(SEEN - 300); assert.deepEqual(told(), [], `${name}: 会場の画面で落ちるより先に出た`); await pass(700); assert.deepEqual(told(), ["角砂糖が机に落ちました"], name); await pass(5000); assert.equal(told().length, 1);
  }
});

test("本物の観客席を通して: 机に落とす物は、会場の画面で落ちるまで、決まった物も割れ方もスマホに出ない。出す時は、当たり・はずれと言わない", async (t) => {
  clock(t);
  const seat = await realSeats(), fans = new Fans(seat.env, "x".repeat(22)); await fans.open(); const yuki = await seat.phone("ゆき"); fans.vote(1, 1, [], () => {}, () => true); await pass(300);
  await yuki.say({ type: "pick", poll: "drop-1-1", option: "sugar" }); const from = yuki.got.length; await pass(DROP.vote * 1000 + 100); assert.equal(yuki.view.poll, null, "締め切ったら、すぐ声援の画面へ戻る");
  await pass(DROP.warn * 1000); fans.saw(1, [["landed", 5, "sugar", []]], []); await pass(SEEN - 300); assert.ok(!yuki.got.slice(from).some((m) => m.type === "tell" || m.view?.poll?.counts || m.view?.poll?.answer), "落ちるより先に出ている");
  await pass(600); assert.deepEqual(yuki.got.slice(from).filter((m) => m.type === "tell").map((m) => m.text), ["角砂糖が机に落ちました"]); assert.equal(yuki.view.me.score, 0);
});

test("落とさなかった時は、投票の結果をスマホに出さない", async (t) => {
  clock(t);
  const { fans, asked } = slowSeats(); fans.vote(1, 1, [], () => {}, () => false); await pass(DROP.vote * 1000 + SEEN + 3700);
  assert.deepEqual(asked, ["ask drop-1-1", "close drop-1-1", "clear drop-1-1"]);
});

test("仕掛けがオフの時と、観客席がない時・落ちている時は、推しなしで最後まで戦う", async (t) => {
  clock(t);
  const off = seats(), room = await makeRoom(makeServer(off.env), { ...sides, tricks: { fan: false } }); await room.join("spectator"); await settle(); assert.equal(off.asked.length, 0);
  await room.post("spectator", "config", { tricks: { fan: true } }); await settle(); assert.equal(off.of("ask").length, 1);
  await room.post("spectator", "config", { tricks: { fan: false } }); await settle(); assert.equal(off.of("clear").length, 1); assert.equal((await room.state("spectator")).seat, null);
  t.mock.method(console, "warn", () => {});
  for (const env of [{}, seats({ down: true }).env]) {
    const r = await makeRoom(makeServer(env), sides); await r.join("spectator"); await settle(); assert.equal((await r.state("spectator")).seat, null);
    assert.equal((await r.post("spectator", "start")).status, 200); await run(r, () => r.obj.room.phase === "over"); assert.equal(r.obj.room.phase, "over");
  }
});

test("推しの締め切りが届かなかった時は、間をあけてやり直し、予想と声援を始める。ずっと届かなければあきらめ、次の試合へは持ち越さない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  const a = slowSeats(), closes = (x) => x.asked.filter((id) => id === "close fan-1").length; a.slow.fail = "close fan-1"; a.fans.run(() => a.fans.close(1, () => true)); await pass(3000); assert.ok(closes(a) >= 2, "やり直していない"); assert.ok(!a.asked.includes("ask win-1"));
  a.slow.fail = ""; await pass(4000); assert.deepEqual(a.asked.filter((id) => /^(ask|cheer)/.test(id)), ["ask win-1", "cheer cheer-1"]); const n = closes(a); await pass(20000); assert.equal(closes(a), n, "届いた後は、くり返さない");
  const b = slowSeats(); b.slow.fail = "close fan-1"; b.fans.run(() => b.fans.close(1, () => true)); await pass(60000); const tries = closes(b); assert.ok(tries >= 4 && tries <= 10, `${tries}回`); await pass(60000); assert.equal(closes(b), tries);
  // やり直しを待つ間に次の試合へ進んだ時と、結果を発表した時は、前の試合の予想も声援も出さない
  for (const go of [(f) => f.settle(), (f) => f.end(1, null, "blue", 0, () => {})]) { const c = slowSeats(); c.slow.fail = "close fan-1"; c.fans.run(() => c.fans.close(1, () => true)); await pass(500); go(c.fans); c.slow.fail = ""; await pass(20000); assert.deepEqual(c.asked.filter((id) => /^(ask win|cheer cheer)/.test(id)), []); }
  // やり直しの返事を待っている間に、次の試合へ進んだ時も
  const d = slowSeats("close fan-1"); d.fans.run(() => d.fans.close(1, () => true)); await settle(); d.fans.settle(); d.fans.run(() => d.fans.ask(2)); await d.free(); await pass(20000); assert.deepEqual(d.asked.filter((id) => /^(ask win|cheer cheer)/.test(id)), []);
});

test("声援のボタンが届かなかった時も、やり直す", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  const { fans, asked, slow } = slowSeats(); slow.fail = "cheer cheer-1"; fans.run(() => fans.close(1)); await pass(1000); slow.fail = ""; const before = asked.length; await pass(5000); assert.deepEqual(asked.slice(before), ["cheer cheer-1"]);
});

test("観客のスマホは、共通のページに、机と紙の見た目（seat.css）を足して出す。青と橙の兵士を2行に分ける色は、渡す色と同じ", async () => {
  const { default: game } = await import("../game.js"); assert.deepEqual(game.crowd, { css: "seat.css", theme: "#0c1013" });
  const css = readFileSync(new URL("../public/seat.css", import.meta.url), "utf8"), pads = [], fans = new Fans({ CROWD_ROOM: { getByName: () => ({ cheer: async (x) => { pads.push(x); return {}; } }) } }, "x".repeat(22));
  assert.doesNotMatch(css, /#seat/); await fans.pad(1); assert.equal(pads[0].options.length, 10); for (const { color } of pads[0].options) assert.ok(css.includes(`button[style*="${color}"]`), color);
});

test("相打ちで全員が倒れたら、声援のボタンを片付ける", async (t) => {
  clock(t);
  const got = [], fans = new Fans({ CROWD_ROOM: { getByName: () => new Proxy({}, { get: (_, m) => async (x) => { if (m === "cheer") got.push(x && x.options.length); return m === "close" ? { people: [] } : {}; } }) } }, "x".repeat(22));
  const units = ["blue", "orange"].map((side, i) => ({ id: i + 1, side, number: 1, dead: false })); fans.saw(1, [], units); await pass(SEEN + 200); fans.run(() => fans.close(1)); await settle(); assert.equal(got.at(-1), 2);
  for (const u of units) u.dead = true; fans.saw(1, [], units); await pass(SEEN + 200); assert.equal(got.at(-1), null);
});
