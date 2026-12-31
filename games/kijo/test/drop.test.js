// 仕掛け「観客が机に物を落とす」の計算
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { Battle } from "../public/shared/battle.js";
import { cellIndex, dist } from "../public/shared/battlefield.js";
import { Commander, SKILL } from "../public/shared/commander.js";
import { DESKS } from "../public/shared/desks.js";
import { SAMPLES, planFromWords } from "../public/shared/plan.js";
import { DROP, SIDES } from "../public/shared/rules.js";
import { TRICKS } from "../public/tricks.js";
import { makeRoom, makeServer } from "./helpers.js";

const wait = (b, seconds) => { const end = b.time + seconds; while (b.time < end - 1e-6 && !b.result) b.step(); };

for (const desk of Object.keys(DESKS)) test(`${DESKS[desk].name}: 影が出てから${DROP.warn}秒後に落ち、隠れ場所になる。道はふさがらない`, () => {
  for (const kind of Object.keys(DROP.things)) for (let seed = 1; seed <= 6; seed++) {
    const b = new Battle({ seed, desk }), area = b.field.area, spots = b.field.spots.length; b.step();
    assert.ok(b.drop(kind), `${kind} ${seed}: 置く所がない`); const { x, z, cells, h } = b.falling;
    assert.equal(b.drop(kind), false, "落ちてくる間は、次を落とせない"); assert.ok(z < -0.6 && z > -1.75, `両軍の間 ${z}`);
    assert.ok(b.takeEvents().some((e) => e[0] === "shadow" && e[2] === kind)); assert.ok(b.snapshot().drops.at(-1)[5] > 2.9);
    wait(b, DROP.warn - 0.1); assert.equal(b.field.drops.length, 0); wait(b, 0.2); assert.equal(b.field.drops.length, 1); assert.equal(b.snapshot().drops[0][5], 0);
    assert.ok(cells.every((k) => b.field.H[k] >= h - 1e-6 && !b.field.walk[k])); assert.ok(b.field.area > area * 0.85); assert.ok(b.field.spots.length > spots * 0.9);
    assert.ok(b.field.spots.some((p) => dist(p, { x, z }) < 0.25), "そばに隠れる場所ができる");
  }
});

test("下にいた兵士は倒れず、体力もそのままで、重ならない所へ押し出される。狙い撃ちは解ける", () => {
  const b = new Battle({ seed: 2 }); b.step(); assert.ok(b.drop("eraser")); const { x, z, cells } = b.falling, at = b.field.near(x, z), side = b.field.near(x + 0.05, z);
  const [u, v] = b.alive("blue"), foe = b.alive("orange")[0]; Object.assign(u, at, { home: { ...at } }); Object.assign(v, side, { home: { ...side } }); b.team.blue.aim = { shooter: u, foe, from: b.time, place: { ...at, post: "kneel" } };
  b.falling.at = b.time; b.land();
  for (const w of [u, v]) { assert.equal(w.dead, false); assert.equal(w.hp, 3); assert.ok(b.field.ok(w.x, w.z)); assert.ok(!cells.includes(cellIndex(w.x, w.z))); }
  assert.ok(dist(u, v) >= 0.059); assert.equal(b.team.blue.aim, null); assert.ok(b.takeEvents().find((e) => e[0] === "landed")[3].includes(u.id));
});

test("落ちてくる所には、土のうを積めない。終わった試合・知らない物・片方が全滅した時は落とさない", () => {
  const b = new Battle({ seed: 3 }); b.step(); assert.equal(b.drop("piano"), false); assert.equal(b.drop("constructor"), false); assert.ok(b.drop("pencil"));
  const { x, z } = b.falling; assert.equal(b.field.wallCells({ x: x - 0.09, z }, { x: x + 0.09, z }), null);
  const c = new Battle({ seed: 3 }); c.result = { winner: null }; assert.equal(c.drop("eraser"), false);
});

test("動き回っている試合の途中で2回落としても、最後まで決着し、兵士が物の中に残らない", () => {
  for (const desk of Object.keys(DESKS)) for (let seed = 1; seed <= 6; seed++) {
    const b = new Battle({ seed, desk }), sides = SIDES.map((s, n) => new Commander(b, s, planFromWords(SAMPLES[(seed + n) % SAMPLES.length].text), SKILL.ai)); let n = 0;
    while (!b.result) {
      for (const c of sides) c.step(); b.step();
      if (n < DROP.times && b.time > 8 + n * 10 && b.drop(Object.keys(DROP.things)[(seed + n) % 3])) n++;
      if (b.takeEvents().some((e) => e[0] === "landed")) for (const u of b.units) if (!u.dead) assert.ok(b.field.ok(u.x, u.z), `${desk} ${seed}: ${u.side}${u.number}`);
    }
  }
});

/* ---------- 部屋と観客席のつなぎ ---------- */
const settle = async () => { for (let i = 0; i < 60; i++) await new Promise(setImmediate); };
// 1試合を最後まで進める。counts は投票の結果、here は見ている人数。down なら、投票だけ失敗する
async function match(t, { counts = {}, here = 3, down = false, tricks = { drop: true, fan: false } } = {}) {
  mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"], now: Date.UTC(2027, 0, 9) });
  try {
    const asked = [], answer = { setup: () => ({ screen: "s".repeat(22) }), ask: (q) => { if (down && !q.stay) throw new Error("down"); return { here, total: here }; }, close: () => { const left = asked.findLast(([m, q]) => m === "ask" && !q.stay)[1].options.map((o) => o.id).filter((k) => counts[k]); return { total: here, counts, top: left.filter((k) => counts[k] === Math.max(...left.map((x) => counts[x]))), people: [] }; } };
    const env = { CROWD_ROOM: { getByName: () => new Proxy({}, { get: (_, m) => async (...a) => { asked.push([m, ...a]); return (answer[m] ?? (() => ({})))(...a); } }) } };
    const camp = { kind: "ai", strategy: "守る" }, room = await makeRoom(makeServer(env), { blue: camp, orange: camp, tricks }), wide = await room.join("spectator"), man = await room.join("blue"); await settle();
    await room.post("spectator", "start"); const kept = room.obj.battle;
    for (let i = 0; i < 4000 && room.obj.battle; i++) { mock.timers.tick(100); if (i % 5 === 0) await settle(); }
    assert.equal(room.obj.room.phase, "over"); await settle();
    const events = (who) => who.received.filter((m) => m.type === "frame").flatMap((m) => m.events);
    return { votes: asked.filter(([m, q]) => m === "ask" && !q.stay).map(([, q]) => q), stays: asked.filter(([m, q]) => m === "ask" && q.stay).length, events: events(wide), player: events(man), drops: kept.field.drops };
  } finally { mock.timers.reset(); }
}

test("部屋: 最初はオフ。オンの時は、静かになると観客に聞き、一番多い物が落ちる。1試合に2回まで", async (t) => {
  const [trick] = TRICKS.filter((x) => x.id === "drop"); assert.ok(trick.rule && !trick.on, "ルールが変わるので、最初はオフ");
  t.mock.method(console, "error", () => {});
  const on = await match(t, { counts: { sugar: 2, pencil: 1 } }), fell = on.events.filter(([n]) => n === "shadow");
  assert.ok(on.votes.length >= 1 && fell.length >= 1 && fell.length <= DROP.times); assert.deepEqual(fell.map((e) => e[2]), ["sugar", "pencil"].slice(0, fell.length), "一度落ちた物は、もう選べない"); assert.equal(on.stays, 0, "推しがオフなら、推しは聞かない");
  assert.deepEqual(on.votes[0].options.map((o) => o.id), Object.keys(DROP.things)); assert.equal(on.votes[0].ms, DROP.vote * 1000);
  assert.deepEqual(on.player.filter(([n]) => n === "shadow"), fell, "対戦する人にも、同じ時に影が出る");
  const tie = await match(t, { counts: { eraser: 1, pencil: 1 } }); assert.ok(tie.events.filter(([n]) => n === "shadow").every((e) => ["eraser", "pencil"].includes(e[2])), "同じ票数なら、その中から抽選");
});

test("部屋: オフ・だれも答えない・だれも見ていない・観客席が落ちている時は、何も落ちずに最後まで戦う", async (t) => {
  t.mock.method(console, "error", () => {});
  assert.equal((await match(t, { tricks: { drop: false, fan: false } })).votes.length, 0);
  for (const how of [{ counts: {} }, { here: 0, counts: { sugar: 1 } }, { down: true }]) { const r = await match(t, how); assert.equal(r.drops.length, 0); assert.ok(!r.events.some(([n]) => n === "shadow")); }
  const quiet = await match(t, { here: 0 }); assert.ok(!quiet.events.some(([n]) => n === "vote"), "だれも見ていなければ、投票の知らせも出さない");
});
