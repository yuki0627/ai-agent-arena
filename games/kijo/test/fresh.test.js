// 決着の直後に開いた観戦の画面へ、会場の画面より先に勝敗を渡さない（src/room.js の fresh）
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { makeRoom, makeServer } from "./helpers.js";
import { SEEN } from "../src/fans.js";

const settle = async () => { for (let i = 0; i < 25; i++) await new Promise(setImmediate); };
const clock = (t) => { mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"], now: Date.UTC(2027, 0, 9) }); t.after(async () => { for (let i = 0; i < 25; i++) await new Promise(setImmediate); mock.timers.reset(); }); }; // 途中の処理が済んでから戻す（seats.js と同じ）
const pass = async (ms) => { for (let i = 0; i < ms / 100; i++) { mock.timers.tick(100); await settle(); } };
const ai = (strategy) => ({ kind: "ai", strategy }), views = (seat) => seat.received.filter((m) => m.type === "state").map((m) => m.view);

// 青が1勝している部屋で、2試合目も青が勝つ。返り値は、決着した瞬間の部屋
async function decided() {
  const room = await makeRoom(makeServer(), { blue: ai("横から回り込む"), orange: ai("守る") }), venue = await room.join("spectator"), man = await room.join("blue"), win = async () => {
    await pass(5000); const b = room.obj.battle, by = b.alive("blue")[0]; for (const u of b.alive("orange")) b.hurt(u, 9, by, 0, 1, "shot"); while (room.obj.battle) await pass(100);
  };
  await room.post("spectator", "start"); await win(); await room.post("spectator", "rematch"); await win(); assert.deepEqual([room.obj.room.phase, room.obj.room.wins.blue], ["over", 2]);
  return { room, venue, man };
}
const hidden = (view, name) => { assert.equal(view.phase, "playing", `${name}: 試合が終わったと分かる`); assert.equal(view.last, null, name); assert.equal(view.answer, null, name); assert.deepEqual(view.wins, { blue: 1, orange: 0 }, `${name}: 勝ち数で分かる`); assert.ok(view.countdown < 0, `${name}: 秒読みの残りが、試合中と違う`); };

test("決着の直後につないだ観戦の画面には、会場の画面に出る頃（SEEN）まで、試合中と同じ中身だけが届く。時刻が来たら、結果が届く", async (t) => {
  clock(t);
  const { room, venue, man } = await decided(); assert.equal(venue.last("state").view.last.winner, "blue", "試合を映していた会場の画面には、決着の場面を作るため、すぐ届く"); assert.equal(man.last("state").view.last.winner, "blue");
  const before = views(venue).findLast((v) => v.phase === "playing"), late = await room.join("spectator"); await settle(); hidden(late.last("state").view, "つないだ時");
  assert.deepEqual(Object.keys(late.last("state").view), Object.keys(before), "項目の並びも、試合中と同じ");
  const other = await room.join("orange"); assert.equal(other.last("state").view.last.winner, "blue", "対戦する人には、いままでどおりすぐ届く"); hidden(late.last("state").view, "だれかが入った時");
  await late.say("sync"); hidden(late.last("state").view, "sync"); hidden(await room.state("spectator"), "HTTP"); assert.equal((await room.state("blue")).last.winner, "blue");
  await venue.say("sync"); assert.equal(venue.last("state").view.last.winner, "blue");
  await pass(SEEN - 400); for (const v of views(late)) hidden(v, "公開の前"); await pass(600);
  const seen = late.last("state").view; assert.deepEqual([seen.phase, seen.last.winner, seen.wins.blue], ["over", "blue", 2]); assert.equal((await room.state("spectator")).phase, "over");
});

test("決着の直後に観戦の画面をいくつ開いても、公開の知らせは1回だけ", async (t) => {
  clock(t);
  const { room, venue } = await decided(), late = []; for (let i = 0; i < 4; i++) { late.push(await room.join("spectator")); await pass(300); } await late[0].leave(); await pass(200);
  const from = views(venue).length; await pass(SEEN); assert.equal(views(venue).length - from, 1); for (const x of late.slice(1)) assert.equal(x.last("state").view.last.winner, "blue");
});

test("決着の直後にサーバーが入れ替わっても、つなぎ直した観戦の画面には、公開の時刻まで結果を渡さない", async (t) => {
  clock(t);
  const { room } = await decided(); room.restart(); const late = await room.join("spectator"); await settle(); hidden(late.last("state").view, "入れ替わった後");
  await pass(SEEN + 200); assert.equal(late.last("state").view.last.winner, "blue");
});

test("待たずに次の試合を始めた時も、公開の時刻までは、開いたばかりの観戦の画面に、前の試合の勝ち数を渡さない。次の試合の決着では、すぐ届く", async (t) => {
  clock(t);
  const { room } = await decided(); await room.post("spectator", "rematch"); const late = await room.join("spectator"); await settle();
  assert.deepEqual([late.last("state").view.matchNo, late.last("state").view.phase, late.last("state").view.wins], [3, "playing", { blue: 1, orange: 0 }]); await pass(SEEN + 200); assert.equal(late.last("state").view.wins.blue, 2);
  await pass(3000); const b = room.obj.battle; for (const u of b.alive("orange")) b.hurt(u, 9, b.alive("blue")[0], 0, 1, "shot"); while (room.obj.battle) await pass(100);
  assert.equal(late.last("state").view.last.winner, "blue", "この試合は最初から映しているので、待たせない");
});
