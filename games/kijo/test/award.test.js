// 試合が終わった後の、観客席の順番: 点を付ける → 片付ける → 次の推しを聞く（src/room.js の openSeats）
// 失敗は3つに分けて起こす。届かなかった（lost）・済んだのに返事だけ消えた（mute）・1つの操作だけが失敗した
import assert from "node:assert/strict";
import { test } from "node:test";
import { clock, crash, decided, pass, settle, sleep } from "./seats.js";
import { READ } from "../src/fans.js";

const left = (room) => room.obj.room.due.at - Date.now(); // 会場の画面に結果の紙が出るまでの長さ
const shown = (p) => p.view.stay?.state === "shown" || p.got.some((m) => m.type === "tell" && /予想(が当たり|ははずれ)/.test(m.text));
const calm = (room) => { room.obj.battle.hurt = () => {}; }; // だれも倒れない試合にする

test("待たずに次の試合を始めても、前の試合の結果と点は、会場の画面に出る時刻まで、スマホに出さない。次の推しは、その後に聞く。試合は待たせない", async (t) => {
  clock(t);
  for (const how of ["そのまま", "作戦を直す", "サーバーが入れ替わる"]) {
    const { room, yuki, scores } = await decided(), wait = left(room); assert.ok(wait > 6000, `${wait}`);
    if (how === "サーバーが入れ替わる") { crash(room); await room.join("spectator"); }
    await room.post("spectator", "rematch", { edit: how === "作戦を直す" }); if (how === "作戦を直す") await room.post("spectator", "start"); assert.equal(room.obj.room.phase, "playing", `${how}: 試合を待たせている`); calm(room);
    await pass(wait - 300); assert.deepEqual(scores(), [0, 0], `${how}: 会場の画面より先に、点で分かる`); assert.equal(shown(yuki), false, how); assert.equal(yuki.view.stay.id, "fan-1", `${how}: 次の推しで、結果が出たと分かる`);
    await pass(700); assert.deepEqual(scores(), [2, 0], how); assert.equal(yuki.view.stay.id, "fan-2", how); assert.equal(yuki.view.stay.state, "open");
    await yuki.say({ type: "pick", poll: "fan-2", option: "blue-3" }); await pass(12000); assert.equal(yuki.view.cheer?.id, "cheer-2", `${how}: 2試合目も声援を送れる`); assert.equal(yuki.view.me.to, "blue-3");
  }
});

test("次の推しを聞く前に決着した試合でも、会場の画面に結果の紙が出るまで、次の推しを聞かない。前の試合の点も消えない", async (t) => {
  clock(t);
  const { seat, room, yuki, scores } = await decided(); seat.fault = (m) => (m === "show" ? "lost" : null); t.mock.method(console, "warn", () => {});
  await room.post("spectator", "rematch"); await pass(5000); const b = room.obj.battle; for (const u of b.alive("orange")) b.hurt(u, 9, b.alive("blue")[0], 0, 1, "shot"); await pass(1000); assert.equal(room.obj.room.phase, "over"); seat.fault = () => null;
  await pass(left(room) - 300); assert.equal(yuki.view.stay.id, "fan-1"); await pass(700 + READ); assert.deepEqual(scores(), [2, 0]); assert.equal(yuki.view.stay.id, "fan-3");
});

test("決着してから点を付けるまでの間にサーバーが入れ替わっても、当たった人の点は消えない。二重にも付けない", async (t) => {
  clock(t);
  for (const again of [false, true]) {
    const { room, yuki, scores } = await decided(), wait = left(room); crash(room); await room.join("spectator"); if (again) { await room.post("spectator", "rematch"); calm(room); }
    await pass(wait - 300); assert.deepEqual(scores(), [0, 0]); await pass(700); assert.deepEqual(scores(), [2, 0]);
    crash(room); await room.join("spectator"); await pass(30000); assert.deepEqual(scores(), [2, 0], "二重に付けている"); assert.equal(yuki.view.stay.id, again ? "fan-3" : "fan-2"); assert.equal(room.obj.room.due, null); // again: 中断した2試合目の次
  }
});

test("結果の発表中にサーバーが入れ替わり、だれも何もしなくても、予約された見回りが起こし、点を付けて次の推しを聞く。済んだら見回りをやめる", async (t) => {
  clock(t);
  const { room, yuki, scores } = await decided(); await sleep(room, 1000); assert.notEqual(room.ctx.alarmAt, null, "見回りの予約が消えている"); crash(room);
  await sleep(room, 60000); assert.deepEqual(scores(), [2, 0]); assert.equal(yuki.view.stay.id, "fan-2"); assert.equal(yuki.view.cheer, null); assert.equal(room.ctx.alarmAt, null); assert.equal(await sleep(room, 60000), 0, "済んだ後も、起き続けている");
  const quiet = await decided(); await sleep(quiet.room, 60000); assert.deepEqual(quiet.scores(), [2, 0]); assert.equal(quiet.yuki.view.stay.id, "fan-2", "入れ替わらなければ、今までどおり"); assert.equal(quiet.room.ctx.alarmAt, null);
});

const cheered = (p) => p.got.filter((m) => m.type === "tell" && /予想が当たり/.test(m.text)).length;

test("点を付ける頼みごとだけが失敗した時（ほかは届く）は、付いていないことを覚えておき、付くまでやり直す。付く前に「当たり」と知らせず、次の推しも聞かない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const id of ["fan-1", "win-1"]) {
    const { seat, room, yuki, scores } = await decided(); let n = 3; seat.fault = (m, x) => (m === "show" && x === id && n-- > 0 ? "lost" : null);
    await pass(left(room) + 3500); assert.ok(n < 2 && n > 0, `${id}: ${n}`); assert.ok(room.obj.room.due, `${id}: 付いていないのに、済んだことにしている`); assert.equal(cheered(yuki), 0, id); assert.equal(yuki.view.stay.id, "fan-1");
    await pass(4000); assert.deepEqual(scores(), [2, 0], id); assert.equal(cheered(yuki), 1); assert.equal(room.obj.room.due, null); await pass(READ); assert.equal(yuki.view.stay.id, "fan-2");
  }
});

test("点は付いたのに返事だけが消えた時は、もう一度頼んでも、点は1回だけ", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const id of ["fan-1", "win-1"]) {
    const { seat, room, yuki, scores } = await decided(); let n = 2; seat.fault = (m, x) => (m === "show" && x === id && n-- > 0 ? "mute" : null);
    await pass(left(room) + 5000); assert.ok(n < 0, id); assert.deepEqual(scores(), [2, 0], id); assert.equal(cheered(yuki), 1); await pass(READ); assert.equal(yuki.view.stay.id, "fan-2");
  }
});

test("聞いた物がもう無くて点を付けられない時は、つながっているのに6回付かなければあきらめ、次の推しを聞く。サーバーが入れ替わっても、数え直さない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const swap of [false, true]) {
    const { seat, room, yuki } = await decided(), tries = () => seat.of("show").length; seat.crowd.polls.delete("fan-1"); await pass(left(room) + 3000); assert.equal(tries(), 2);
    if (swap) { crash(room); await room.join("spectator"); } await pass(30000); assert.equal(tries(), 6); assert.equal(room.obj.room.due, null); assert.equal(yuki.view.stay.id, "fan-2");
  }
});

test("観客席が止まっている間は、点を付けるのを待つ。届いてから、次の推しを聞く", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  const { seat, yuki, room, scores } = await decided(); seat.fault = () => "lost"; await sleep(room, 25000); assert.deepEqual(scores(), [0, 0]); seat.fault = () => null; await sleep(room, 60000);
  assert.deepEqual(scores(), [2, 0]); assert.equal(yuki.view.stay.id, "fan-2");
});
