// 「すぐ戦う」の勝ち抜き: 相手の一覧、強さの順、勝った後の交代、端末に残す進み具合。
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { makeRoom, makeServer } from "./helpers.js";
import { beat, invite, marks, progress, settle, wanted } from "../public/ladder.js";
import { Battle } from "../public/shared/battle.js";
import { Commander } from "../public/shared/commander.js";
import { DEFAULT_PLAN, LIMITS } from "../public/shared/plan.js";
import { RIVALS } from "../public/shared/rivals.js";

const store = (text = null) => ({ text, getItem() { return this.text; }, setItem(_, v) { this.text = v; } });
const human = { name: "あなた", kind: "human" }, foe = (rival) => ({ kind: "program", rival });

test("相手: 6人とも、作戦文が全部読めて、名前が部屋の名前の長さに収まる", () => {
  assert.equal(RIVALS.length, 6); assert.equal(new Set(RIVALS.map((r) => r.name)).size, 6);
  for (const r of RIVALS) { assert.ok([...r.name].length <= LIMITS.name); assert.deepEqual(r.plan.unread ?? [], [], r.name); assert.ok(r.plan.rules.length > 0); }
});

test("相手: 散る決まりのある相手は、手榴弾1つに入る味方が減る。無ければ、いままでと同じ動き", () => {
  const near = (skill) => { let n = 0; for (let i = 0; i < 12; i++) { const b = new Battle({ seed: i * 13 + 7 }), c = new Commander(b, "orange", RIVALS[1].plan, skill); while (b.time < 10) { c.step(); b.step(); } const live = b.alive("orange"); for (const u of live) n += live.filter((o) => o !== u && Math.hypot(o.x - u.x, o.z - u.z) < 0.21).length; } return n; };
  const { apart, ...plain } = RIVALS[1].skill, now = near(RIVALS[1].skill), before = near(plain);
  assert.ok(apart > 0); assert.ok(now < before * 0.8, `${before} → ${now}`); assert.equal(near({ ...plain, apart: 0 }), before);
  assert.deepEqual([0, 3].map((i) => RIVALS[i].skill.apart), [undefined, undefined], "練習の相手と、手榴弾で崩す相手には入れない");
});

test("相手: 最後の相手は、1人目よりずっと強い",() => {
  const wins = (r) => { let n = 0; for (let i = 0; i < 24; i++) { const b = new Battle({ seed: i * 13 + 7, desk: ["night", "breakfast", "workshop"][i % 3] }), c = [new Commander(b, "blue", DEFAULT_PLAN), new Commander(b, "orange", r.plan, r.skill)]; while (!b.result) { c.forEach((x) => x.step()); b.step(); } if (b.result.winner === "orange") n++; } return n; };
  const first = wins(RIVALS[0]), last = wins(RIVALS[5]);
  assert.ok(first <= 6, `1人目は AI に ${first}勝`); assert.ok(last >= first + 6, `最後の相手は ${last}勝`);
});

test("部屋: 人が勝った後の再戦で、次の相手に替わる。負けた時は同じ相手のまま。最後の次は1人目", async (t) => {
  mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.UTC(2027, 0, 9) }); t.after(() => mock.timers.reset());
  const room = await makeRoom(makeServer(), { blue: human, orange: foe(4) }), blue = await room.join("blue");
  const end = (winner) => { const b = room.obj.battle, loser = winner === "blue" ? "orange" : "blue"; for (const u of b.alive(loser)) b.hurt(u, 9, b.alive(winner)[0], 0, 1, "shot"); for (let i = 0; i < 80 && room.obj.battle; i++) mock.timers.tick(100); assert.equal(room.obj.room.last?.winner, winner); };
  const now = () => { const s = blue.last("state").view.sides.orange; return [s.rival, s.name]; };
  assert.deepEqual(now(), [4, RIVALS[4].name]);
  await room.post("blue", "ready"); end("orange"); await room.post("blue", "rematch"); assert.deepEqual(now(), [4, RIVALS[4].name]);
  end("blue"); assert.equal(now()[0], 4, "結果の画面では、倒した相手のまま");
  const { setAlarm } = room.ctx.storage; room.ctx.storage.setAlarm = async () => { throw new Error("down"); };
  for (let i = 0; i < 2; i++) assert.equal((await room.post("blue", "rematch")).status, 500);
  room.ctx.storage.setAlarm = setAlarm; assert.equal(now()[0], 4, "始められなければ、相手は替わらない");
  await room.post("blue", "rematch"); assert.deepEqual(now(), [5, RIVALS[5].name]); assert.equal(room.obj.commanders[0].skill, RIVALS[5].skill);
  end("blue"); await room.post("blue", "rematch", { stay: true }); assert.deepEqual(now(), [5, RIVALS[5].name], "印を取り直す時は、同じ相手のまま");
  end("blue"); await room.post("blue", "rematch", { edit: true }); assert.deepEqual(now(), [0, RIVALS[0].name]);
});

test("進み具合: 同じ相手に別の2部屋で勝っても、次の周で、その結果を開き直しただけでは進まない", () => {
  const s = store(); beat(0, "a", 1, s); beat(0, "b", 1, s); for (let i = 1; i < 6; i++) beat(i, "c", i, s);
  assert.deepEqual(progress(s), { at: 0, best: 6 }); beat(0, "b", 1, s); assert.equal(progress(s).at, 0); beat(0, "d", 1, s); assert.equal(progress(s).at, 1);
});

test("印: 勝った試合だけで取れる。別々の試合で取っても足されて、2回目は新しい印と言わない", () => {
  const s = store(); let no = 0;
  const play = (rival, winner, time, left, to = s) => settle(rival, { winner, time, left: { blue: left, orange: 0 } }, "blue", "m", ++no, to);
  assert.equal(play(2, "orange", 20, 5).fresh, 0); assert.equal(play(2, null, 20, 5).fresh, 0); assert.equal(s.text, null, "勝たなければ、何も覚えない");
  assert.equal(play(2, "blue", 40.6, 3).fresh, 1, "紙に41秒と出る"); assert.equal(play(2, "blue", 40.4, 3).fresh, 2, "紙に40秒と出る");
  assert.deepEqual([play(2, "blue", 90, 4), play(2, "blue", 30, 5).fresh], [{ all: [0, 0, 7, 0, 0, 0], fresh: 4, mine: 7 }, 0]);
  play(0, "blue", 90, 1); assert.deepEqual(progress(s), { at: 1, best: 1 }); assert.equal(wanted({ number: 1 }, s), null, "6人に勝つまでは、始まる前に印の話をしない");
  for (let i = 1; i < 6; i++) beat(i, "a", i, s); assert.equal(wanted({ number: 1 }, s), "残りの印: 40秒以内・4人以上残す"); assert.equal(wanted({ number: 3 }, s), null); assert.deepEqual(marks(s), [1, 0, 7, 0, 0, 0], "勝ち抜きが進んでも、印は消えない");
  for (const text of ["{", "3", "null", '{"marks":[99,"x",-1]}', '{"marks":3}']) assert.ok(marks(store(text)).every((n) => n >= 0 && n <= 7), text);
  assert.equal(play(0, "blue", 10, 5, {}).mine, 7, "保存できなくても、今回の分は見せる");
});

test("部屋: 一覧に無い相手と、練習相手でない側への指定は断る", async () => {
  const server = makeServer(), make = async (orange) => (await server.call("POST", "/api/rooms", { body: { blue: human, orange } })).status;
  for (const rival of [-1, 6, 1.5, "1", null]) assert.equal(await make(foe(rival)), 400, String(rival));
  assert.equal(await make({ kind: "human", rival: 1 }), 400);
  const room = await makeRoom(server, { blue: human, orange: { kind: "program" } }); // ふつうの対戦の部屋を、後から勝ち抜きにはできない
  assert.equal((await room.post("spectator", "config", { orange: foe(5) })).status, 403); assert.equal((await room.post("orange", "config", foe(5))).status, 403); assert.equal((await room.state("blue")).sides.orange.rival, undefined);
});

test("進み具合: 勝つと次の相手へ進み、同じ結果を開き直しても変わらない。全員に勝つと1人目へ戻る", () => {
  const s = store(); assert.deepEqual(progress(s), { at: 0, best: 0 });
  beat(0, "a", 1, s); beat(0, "a", 1, s); assert.deepEqual(progress(s), { at: 1, best: 1 }); assert.match(invite(progress(s)), /^2人目 /);
  beat(1, "b", 1, s); beat(2, "b", 2, s); beat(0, "a", 1, s); assert.deepEqual(progress(s), { at: 3, best: 3 }, "前に勝った部屋の結果を開き直しても、戻らない");
  beat(5, "x", 1, s); beat(0, "old", 1, s); assert.equal(progress(s).at, 3, "いまの相手のほかに勝っても、進まない");
  beat(3, "b", 3, s); beat(4, "b", 4, s); beat(5, "b", 5, s); assert.deepEqual(progress(s), { at: 0, best: 6 }); assert.match(invite(progress(s)), /全部勝った/);
  beat(0, "a", 1, s); assert.equal(progress(s).at, 0, "1周した後に、前の周の結果を開いても進まない"); beat(0, "b", 6, s); assert.deepEqual(progress(s), { at: 1, best: 6 }); assert.match(invite(progress(s)), /^2人目 /);
});

test("進み具合: 保存した物が壊れていても、保存できなくても、1人目から遊べる", () => {
  for (const text of ["{", "[]", "3", "null", '{"at":9,"best":"x"}', '{"at":-1,"best":99}']) assert.equal(progress(store(text)).at, 0, text);
  assert.equal(progress(undefined).at, 0); assert.doesNotThrow(() => beat(0, "a", 1, {}));
});
