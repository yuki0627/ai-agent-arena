// 推しの兵士（src/fans.js と部屋のつなぎ）。観客席は、頼まれたことを記録するだけの代用品にする
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { makeRoom, makeServer } from "./helpers.js";

const settle = async () => { for (let i = 0; i < 60; i++) await new Promise(setImmediate); };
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

test("部屋を作ると推しを聞き、12秒で締め切って声援を出し、最後に一番の働きを発表する。続けて次の試合の推しを聞く", async (t) => {
  clock(t);
  const crowd = seats({ picks: ["blue-1", "orange-2"] }), room = await makeRoom(makeServer(crowd.env), sides), wide = await room.join("spectator"); await settle();
  assert.equal(crowd.of("ask").length, 1); const [, poll, name] = crowd.of("ask")[0];
  assert.equal(name, `kijo:${room.roomId}`); assert.equal(poll.id, "fan-1"); assert.equal(poll.options.length, 10); assert.ok(poll.stay && poll.points && !poll.secret);
  assert.equal((await room.state("spectator")).seat, "s".repeat(22)); for (const s of ["blue", "orange"]) assert.equal("seat" in (await room.state(s)), false, "会場の画面の鍵は、観戦の画面にだけ渡す");

  assert.equal((await room.post("spectator", "start")).status, 200);
  await run(room, () => room.obj.battle?.time >= 11.8); assert.equal(crowd.of("close").length, 0);
  await run(room, () => room.obj.battle?.time >= 12.2); assert.equal(crowd.of("close").length, 1); assert.equal(crowd.of("cheer").at(-1)[1].of, "fan-1"); const shut = room.obj.battle.time;
  await run(room, () => room.obj.room.phase === "over"); assert.equal(crowd.of("show").length, 0, "決着の場面が終わるまで、発表しない");
  const { best, falls } = room.obj.room.last;
  mock.timers.tick(13000); await settle(); assert.deepEqual(crowd.of("show")[0].slice(1, 3), ["fan-1", `${best.side}-${best.number}`]);
  const liked = (u) => ["blue1", "orange2"].includes(u.side + u.number), count = (from) => falls.filter((f) => f.t > from).reduce((n, f) => n + liked(f) + (!!f.by && !f.own && liked(f.by)), 0); // 締め切る前のことは、まだ知らせない
  const told = crowd.of("tell").length; assert.ok(told >= count(shut + 0.15) && told <= count(shut - 0.35), `推しが倒した時と倒れた時だけ知らせる: ${told}`); for (const [, , { poll: of, pick }] of crowd.of("tell")) { assert.equal(of, "fan-1"); assert.ok(["blue-1", "orange-2"].includes(pick)); }
  mock.timers.tick(12500); await settle(); assert.equal(crowd.of("ask").at(-1)[1].id, "fan-2"); assert.ok(wide);
});

test("続けて次の試合を始めても、前の試合の発表は抜けず、新しい推しを聞く", async (t) => {
  clock(t);
  const crowd = seats({ picks: ["blue-1"] }), room = await makeRoom(makeServer(crowd.env), sides); await room.join("spectator"); await settle();
  await room.post("spectator", "start"); await run(room, () => room.obj.room.phase === "over");
  await room.post("spectator", "rematch"); await settle();
  assert.deepEqual(crowd.asked.filter(([m]) => m === "show" || m === "ask").map(([m, x]) => `${m} ${x.id ?? x}`), ["ask fan-1", "show fan-1", "ask fan-2"]);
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
