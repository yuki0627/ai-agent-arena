// 本物の観客席（worker/crowd/room.js）を、部屋とつなぐ代用の通信。届かない・返事だけ消える、も起こせる
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mock } from "node:test";
import { makeRoom, makeServer } from "./helpers.js";
import { CHOOSE } from "../src/fans.js";

const { COUNTDOWN } = await import("../src/room.js"), { CrowdRoom } = await import("../../../worker/crowd/room.js");

export const settle = async () => { for (let i = 0; i < 25; i++) await new Promise(setImmediate); };
export const clock = (t) => { mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"], now: Date.UTC(2027, 0, 9) }); t.after(async () => { await settle(); mock.timers.reset(); }); }; // 途中の処理が済んでから戻す。先に戻すと、本物の時計で何日も先の予約が入り、テストが終わらない
export const pass = async (ms, step = 100) => { for (let i = 0; i < ms / step; i++) { mock.timers.tick(step); await settle(); } }; // step: 時計を進める刻み。計算（50ミリ秒ごと）と配信（100ミリ秒ごと）の間を見る時は、25 にする
export const ai = (strategy) => ({ kind: "ai", strategy }), sides = { blue: ai("横から回り込む"), orange: ai("守る") };

// phone(名前) で観客が入る。fault(操作の名前, 渡した物) が "lost" を返すと届かず、"mute" を返すと、済んだのに返事だけが消える。数を返すと、済んだ後、返事だけがそのミリ秒だけ遅れる
export function realSeats() {
  const db = new DatabaseSync(":memory:"), socks = [], calls = [];
  const crowd = new CrowdRoom({ storage: { sql: { exec(q, ...a) { const st = db.prepare(q), rows = /^\s*SELECT/i.test(q) ? st.all(...a) : (st.run(...a), []); return { toArray: () => rows }; } }, async setAlarm() {}, async deleteAlarm() {}, async deleteAll() { for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) db.exec(`DROP TABLE ${name}`); } }, getWebSockets: () => socks, setWebSocketAutoResponse() {}, waitUntil() {} }, {});
  const seat = {
    crowd, calls, fault: () => null, of: (name) => calls.filter(([m]) => m === name),
    env: { CROWD_ROOM: { getByName: () => new Proxy({}, { get: (_, m) => async (...a) => { const how = seat.fault(m, a[0]); calls.push([m, ...a]); if (how === "lost") throw new Error("lost"); const out = await crowd[m](...a); if (how === "mute") throw new Error("mute"); if (typeof how === "number") await new Promise((go) => setTimeout(go, how)); return out; } }) } },
    screen: () => join({ role: "screen", key: crowd.meta.screen }), phone: (name, key = String(socks.length)) => join({ role: "phone", key: key.padStart(22, "k"), name }),
  };
  const join = async (hello) => { let note = { since: Date.now(), line: `l${socks.length}` }; const got = [], ws = { readyState: 1, send: (x) => got.push(JSON.parse(x)), close() { this.readyState = 3; }, serializeAttachment: (x) => { note = x; }, deserializeAttachment: () => note }; socks.push(ws); const say = (m) => crowd.webSocketMessage(ws, JSON.stringify(m)); await say({ type: "hello", ...hello }); return { say, got, get view() { return got.findLast((m) => m.type === "state").view; } }; };
  return seat;
}

export const crash = (room) => { for (const id of room.obj.crew.timers) clearTimeout(id); room.restart(); }; // サーバーが入れ替わる。前のサーバーの時計は、全部止まる

// 予約された見回り（アラーム）だけで進める。だれも操作せず、開き直しもしない。返り値は、起きた回数
export async function sleep(room, ms) {
  let woke = 0;
  for (let i = 0; i < ms / 1000; i++) { mock.timers.tick(1000); await settle(); if (room.ctx.alarmAt !== null && room.ctx.alarmAt <= Date.now()) { room.ctx.alarmAt = null; woke++; await room.obj.alarm(); await settle(); } }
  return woke;
}

// 観客が2人いる部屋で、決着させる。ゆきは推しも予想も当たり、はるは両方はずれ。返すのは、決着の2秒後
export async function decided() {
  const seat = realSeats(), room = await makeRoom(makeServer(seat.env), sides), venue = await room.join("spectator"); await settle();
  const [yuki, haru] = [await seat.phone("ゆき"), await seat.phone("はる")]; await pass(300); await yuki.say({ type: "pick", poll: "fan-1", option: "blue-1" }); await haru.say({ type: "pick", poll: "fan-1", option: "orange-1" });
  await pass(CHOOSE); await room.post("spectator", "start"); const b = room.obj.battle, hurt = b.hurt.bind(b); b.hurt = () => {}; await pass(COUNTDOWN + 1000);
  await yuki.say({ type: "pick", poll: "win-1", option: "blue" }); await haru.say({ type: "pick", poll: "win-1", option: "orange" }); await pass(6000);
  const by = b.units.find((u) => u.side === "blue" && u.number === 1); for (const u of b.alive("orange")) hurt(u, 9, by, 0, 1, "shot"); await pass(2000); assert.equal(room.obj.room.phase, "over");
  return { seat, room, venue, yuki, haru, scores: () => [yuki, haru].map((p) => p.view.me.score) };
}
