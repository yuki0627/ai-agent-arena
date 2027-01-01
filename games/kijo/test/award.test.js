// 試合が終わった後の、観客席の順番: 点を付ける → 片付ける → 次の推しを聞く（src/room.js の openSeats）
// 失敗は3つに分けて起こす。届かなかった（lost）・済んだのに返事だけ消えた（mute）・1つの操作だけが失敗した
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { makeRoom, makeServer } from "./helpers.js";
import { clock, crash, decided, pass, realSeats, settle, sides, sleep } from "./seats.js";
import { CHOOSE, READ } from "../src/fans.js";
const { COUNTDOWN } = await import("../src/room.js");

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

test("待たずに次の試合を始めたら、前の試合の声援のボタンは、会場の画面に決着が出る頃に片付ける。次の推しを聞く前にだれかが倒れた試合でも、声援は送れる（点は付かない）", async (t) => {
  clock(t);
  const { room, yuki, scores } = await decided(), wait = left(room); assert.equal(yuki.view.cheer?.id, "cheer-1"); await room.post("spectator", "rematch"); await pass(1000); assert.equal(yuki.view.cheer?.id, "cheer-1", "ボタンが消えて、会場の画面より先に決着が分かる");
  await pass(1500); assert.equal(yuki.view.cheer, null, "前の試合のボタンが残っている"); await pass(2000); const b = room.obj.battle, hurt = b.hurt.bind(b), [one] = b.alive("orange"); b.hurt = () => {}; hurt(one, 9, b.alive("blue")[0], 0, 1, "shot"); assert.ok(left(room) > 0);
  await pass(wait); assert.deepEqual(scores(), [2, 0]); assert.equal(yuki.view.cheer?.id, "cheer-2"); assert.equal(yuki.view.cheer.options.length, 9); assert.match(yuki.view.cheer.title, /点は付きません/); assert.notEqual(yuki.view.stay?.id, "fan-2", "差が付いた後に、推しを聞いている");
});

test("声援だけの試合（点の付かない試合）でも、決着の発表の時刻に、声援のボタンを片付ける。会場の画面が閉じていても、1回届かなくても", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const lost of [false, true]) {
    const { seat, room, venue, yuki } = await decided(), wait = left(room); await room.join("blue"); await room.post("spectator", "rematch"); await pass(4500); const b = room.obj.battle, hurt = b.hurt.bind(b), by = b.alive("blue")[0]; b.hurt = () => {}; hurt(b.alive("orange")[0], 9, by, 0, 1, "shot");
    await pass(wait); assert.match(yuki.view.cheer.title, /点は付きません/); await venue.leave(); for (const u of b.alive("orange")) hurt(u, 9, by, 0, 1, "shot"); await pass(500); assert.equal(room.obj.room.phase, "over"); let n = lost ? 1 : 0; seat.fault = (m, x) => (m === "cheer" && x === null && n-- > 0 ? "lost" : null);
    await pass(left(room) - 300); assert.ok(yuki.view.cheer, "会場の画面より先に、決着が分かる"); await pass(3000); assert.equal(yuki.view.cheer, null, `届かない${lost}: 終わった試合のボタンが残っている`); assert.equal(room.obj.room.due, null);
  }
});

test("推しを聞いてから1日たっても、観客席が残っていれば、聞き直さない（集まった推しを消さない）", async (t) => {
  clock(t);
  const { seat, room, yuki } = await decided(); await pass(left(room) + READ + 500); await yuki.say({ type: "pick", poll: "fan-2", option: "blue-3" }); mock.timers.tick(25 * 3_600_000);
  await room.join("spectator"); await settle(); assert.equal(seat.of("ask").filter(([, x]) => x.id === "fan-2").length, 1); assert.equal(yuki.view.stay.pick, "blue-3");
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

// 推しをまだ選べる間に、最初の1人が倒れてすぐ決着した部屋。ゆきは、pick（ふつうは、はずれの橙1番）を選んでいる
async function sudden(pick = "orange-1") {
  const seat = realSeats(), room = await makeRoom(makeServer(seat.env), sides), venue = await room.join("spectator"); await settle(); const yuki = await seat.phone("ゆき"); await yuki.say({ type: "pick", poll: "fan-1", option: pick });
  await room.post("spectator", "start"); await pass(COUNTDOWN + 500); const b = room.obj.battle, by = b.units.find((u) => u.side === "blue" && u.number === 1); for (const u of b.alive("orange")) b.hurt(u, 9, by, 0, 1, "shot"); while (room.obj.battle) await pass(100);
  assert.equal(room.obj.room.phase, "over"); assert.equal(yuki.view.stay.state, "open"); return { seat, room, venue, yuki, change: () => yuki.say({ type: "pick", poll: "fan-1", option: "blue-1" }) };
}

test("決着の直後に、再戦する・準備に戻る・サーバーが入れ替わる、のどれがあっても、推しは会場の画面に決着が出る前に締め切る。結果を見てから変えられない", async (t) => {
  clock(t);
  for (const how of ["そのまま", "再戦", "準備に戻る", "入れ替わる"]) {
    const { room, yuki, change } = await sudden(); if (how === "入れ替わる") { crash(room); await room.join("spectator"); } else if (how !== "そのまま") await room.post("spectator", "rematch", { edit: how === "準備に戻る" }); if (how === "再戦") calm(room);
    await pass(2100); assert.notEqual(yuki.view.stay.state, "open", `${how}: まだ選べる`); await change(); assert.equal(yuki.view.stay.pick, "orange-1", how); await pass(left(room) + 500); assert.equal(yuki.view.me.score, 0, how);
  }
});

test("決着の時の締め切りが届かなければ、届くまでやり直す。会場の画面に決着が出た後に変えた答えには、点を付けない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const [again, fails] of [[false, 2], [true, 1], [false, 99], [true, 99]]) { // 再戦しなければ、試合中からの締め切りと、決着の時の締め切りの、2つが届かなかった時
    const { seat, room, yuki, change } = await sudden(); let n = fails; seat.fault = (m, x) => (m === "close" && x === "fan-1" && n-- > 0 ? "lost" : null); if (again) { await room.post("spectator", "rematch"); calm(room); }
    await pass(2500); await change(); assert.equal(yuki.view.stay.pick, "blue-1"); if (fails < 99) { await pass(2500); assert.notEqual(yuki.view.stay.state, "open", "やり直していない"); }
    await pass(left(room) + 500); assert.equal(yuki.view.me.score, 0, `再戦${again} 失敗${fails}回: 結果を見てから変えて、点を取れる`); await pass(READ + 500); assert.equal(room.obj.room.due, null); assert.equal(yuki.view.stay.id, "fan-2");
  }
});

const bets = (p) => p.got.filter((m) => m.type === "tell" && /予想/.test(m.text)).map((m) => m.text);

test("勝つ方の予想が当たったかは、結果を読む間に2回知らせる（知らせは4秒で消え、届かないこともある）。すぐ次の試合を始めた時は、1回だけ", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const how of ["そのまま", "1回目が届かない", "すぐ再戦"]) {
    const { seat, room, yuki, haru } = await decided(); let n = how === "1回目が届かない" ? 2 : 0; seat.fault = (m, x) => (m === "tell" && /予想/.test(x) && n-- > 0 ? "lost" : null);
    const wait = left(room); if (how === "すぐ再戦") { await room.post("spectator", "rematch"); calm(room); }
    await pass(wait + READ + 5000); const times = how === "そのまま" ? 2 : 1; assert.equal(yuki.view.stay.id, "fan-2");
    assert.deepEqual(bets(yuki), Array(times).fill("予想が当たり！ 勝ったのは青軍（+1点）"), how); assert.deepEqual(bets(haru), Array(times).fill("予想ははずれ… 勝ったのは青軍"), how);
  }
  // 結果を読んでいる途中で次の試合を始めたら、2回目は出さない
  const { room, yuki } = await decided(); await pass(left(room) + 3000); assert.equal(bets(yuki).length, 1); await room.post("spectator", "rematch"); calm(room); await pass(8000); assert.equal(bets(yuki).length, 1);
});

test("引き分けの時は、勝つ方の予想を選んだ人に、点が付かないことを知らせる", async (t) => {
  clock(t);
  const { room, yuki, haru, scores } = await decided(); room.obj.room.due.winner = null; await pass(left(room) + 500);
  for (const p of [yuki, haru]) assert.deepEqual(bets(p), ["引き分けでした。勝つ方の予想に、点は付きません"]); assert.deepEqual(scores(), [1, 0]);
});

test("聞いた物がもう無くて点を付けられない時は、つながっているのに6回付かなければあきらめ、次の推しを聞く。サーバーが入れ替わっても、数え直さない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const swap of [false, true]) {
    const { seat, room, yuki, scores } = await decided(), tries = (id = "fan-1") => seat.of("show").filter(([, x]) => x === id).length; seat.crowd.polls.delete("fan-1"); await pass(left(room) + 3000); assert.equal(tries(), 2);
    if (swap) { crash(room); await room.join("spectator"); } await pass(30000); assert.equal(tries(), 6); assert.equal(room.obj.room.due, null); assert.equal(yuki.view.stay.id, "fan-2");
    assert.deepEqual(scores(), [1, 0], "残っている予想の点まで、あきらめている"); assert.equal(tries("win-1"), 1, "付け終わった予想を、くり返し頼んでいる");
  }
});

test("推しに点を付ける頼みごとが、ずっと届かない時や、返事が必ず時間切れになる時も、勝つ方の予想には点を付け、当たり・はずれを知らせる。次の推しも聞く", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const [how, points] of [["lost", 1], [2500, 2]]) { // 返事だけが遅れる時は、推しの点も、観客席では付いている
    const { seat, room, yuki, haru, scores } = await decided(); seat.fault = (m, x) => (m === "show" && x === "fan-1" ? how : null);
    await pass(left(room) + 30000 + READ + 2000); assert.deepEqual(scores(), [points, 0], `${how}`); assert.equal(seat.of("show").filter(([, x]) => x === "win-1").length, 1, `${how}`);
    assert.ok(cheered(yuki) > 0, `${how}: 予想が当たったことを知らせていない`); assert.equal(cheered(haru), 0); assert.equal(room.obj.room.due, null); assert.equal(yuki.view.stay.id, "fan-2", `${how}`);
  }
});

test("推しの受付は始まったのに返事だけが遅れた時や消えた時、聞き直す前に選んだ推しは消えず、当たれば点が付く", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const how of [null, 2500, "mute"]) { // null は、通信が正常な時
    const { seat, room, yuki, haru, scores } = await decided(), asks = () => seat.of("ask").filter(([, x]) => x.id === "fan-2").length; assert.deepEqual(scores(), [0, 0]); let n = how ? 1 : 0; seat.fault = (m, x) => (m === "ask" && x.id === "fan-2" && n-- > 0 ? how : null);
    await pass(left(room) + READ + 1000); assert.equal(asks(), 1, `${how}: もう聞き直している`); assert.equal(yuki.view.stay.id, "fan-2"); assert.deepEqual(scores(), [2, 0]);
    await yuki.say({ type: "pick", poll: "fan-2", option: "blue-1" }); await haru.say({ type: "pick", poll: "fan-2", option: "orange-1" }); assert.equal(yuki.view.stay.pick, "blue-1");
    await pass(4500); assert.equal(asks(), how ? 2 : 1, `${how}`); assert.deepEqual([yuki, haru].map((p) => p.view.stay.pick), ["blue-1", "orange-1"], `${how}: 聞き直して、選んだ推しが消えた`); assert.equal(yuki.view.stay.state, "open");
    await room.post("spectator", "rematch"); const b = room.obj.battle, hurt = b.hurt.bind(b); b.hurt = () => {}; await pass(COUNTDOWN + 9000); const by = b.units.find((u) => u.side === "blue" && u.number === 1); for (const u of b.alive("orange")) hurt(u, 9, by, 0, 1, "shot");
    await pass(500); assert.equal(room.obj.room.phase, "over"); await pass(left(room) + 500); assert.deepEqual(scores(), [3, 0], `${how}`);
  }
});

// 決着の後、待たずに次の試合を始め、その途中で次の推しを聞く所まで進める。how: 推しを聞く頼みごとの、毎回の失敗のしかた ／ lost: 2試合目の推しについて、届かない頼みごと
async function hurried(how, lost = []) {
  const all = await decided(), { seat, room } = all, asks = () => seat.of("ask").filter(([, x]) => x.id === "fan-2").length; seat.fault = (m, x) => (m === "ask" && x.id === "fan-2" ? how : x === "fan-2" && lost.includes(m) ? "lost" : null);
  await room.post("spectator", "rematch"); const b = room.obj.battle, hurt = b.hurt.bind(b), by = b.units.find((u) => u.side === "blue" && u.number === 3); b.hurt = () => {};
  for (let i = 0; i < 200 && !asks(); i++) await pass(100); assert.equal(asks(), 1); assert.equal(room.obj.battle, b, "2試合目の途中で、推しを聞いている状態を作れていない");
  return { ...all, asks, fall: (n) => { for (const u of b.alive("orange").slice(0, n)) hurt(u, 9, by, 0, 1, "shot"); } };
}

test("すぐ再戦し、推しの受付が始まった返事を受け取れないうちに、だれかが倒れたり決着したりしても、倒れる前に選んだ推しには点が付く。倒れた後に変えた推しには付けない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const [how, ends, lost] of [[null, false, []], [2500, false, []], ["mute", false, []], [2500, true, []], [2500, false, ["has"]], [2500, false, ["has", "close"]], [2500, true, ["has", "close"]]]) { // how が null なら、通信は正常。ends: 全員が同時に倒れて決着する
    const { seat, room, yuki, haru, scores, fall } = await hurried(how, lost), name = `返事${how} 決着${ends} 届かない${lost}`; await pass(1000); assert.deepEqual(scores(), [2, 0], name);
    await yuki.say({ type: "pick", poll: "fan-2", option: "blue-3" }); await haru.say({ type: "pick", poll: "fan-2", option: "orange-1" }); assert.deepEqual([yuki, haru].map((p) => p.view.stay.pick), ["blue-3", "orange-1"], name);
    await pass(1500); assert.equal(room.obj.room.asked, how ? 1 : 2, `${name}: 返事を受け取れていない状態を作れていない`); fall(ends ? 5 : 1);
    await pass(500); await haru.say({ type: "pick", poll: "fan-2", option: "blue-3" }); assert.equal(haru.view.stay.pick, "blue-3", `${name}: まだ受け付けている状態を作れていない`); await pass(2500);
    if (!lost.includes("close")) { assert.notEqual(yuki.view.stay.state, "open", `${name}: 締め切っていない`); assert.equal(room.obj.room.asked, 2, name); }
    if (!ends) { assert.equal(room.obj.room.phase, "playing", name); if (!lost.includes("close")) assert.match(yuki.view.cheer.title, /最初の推しで決まる/, `${name}: 点が付く試合なのに、付かないと書いている`); fall(5); await pass(500); }
    assert.equal(room.obj.room.phase, "over", name); await pass(left(room) + 1000); assert.deepEqual(scores(), [3, 0], name); assert.equal(seat.of("show").filter(([, x]) => x === "fan-2").length, 1, name);
    assert.equal(room.obj.room.due, null, name); await pass(READ + 1000); assert.equal(yuki.view.stay.id, "fan-3", name);
  }
});

test("受付が始まっていたかを確かめる返事を待つ間に決着しても、点を付ける前に次の推しを聞かない（前の答えを消さない）", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  const { seat, room, yuki, scores, fall } = await hurried(2500), { fault } = seat; seat.fault = (m, x) => (m === "has" ? 1000 : fault(m, x)); await pass(1000); await yuki.say({ type: "pick", poll: "fan-2", option: "blue-3" }); await pass(1500); fall(1);
  for (let i = 0; i < 50 && !seat.of("has").length; i++) await pass(100); assert.equal(seat.of("has").length, 1); assert.equal(room.obj.room.phase, "playing"); fall(5); await pass(1500); assert.equal(room.obj.room.phase, "over");
  await pass(left(room) - 300); assert.equal(yuki.view.stay.id, "fan-2", "点を付ける前に、次の推しを聞いている"); await pass(1300); assert.deepEqual(scores(), [3, 0]); await pass(READ + 1000); assert.equal(yuki.view.stay.id, "fan-3");
});

test("すぐ再戦し、推しを聞く頼みごとが届かないまま、だれかが倒れたり決着したりした時は、後から受付を始めず、点の付かない試合として進める。次の推しは待たせない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const ends of [false, true]) {
    const { seat, room, yuki, scores, asks, fall } = await hurried("lost"), name = `決着${ends}`; await pass(2500); const n = asks(); fall(ends ? 5 : 1); await pass(6000); assert.equal(asks(), n, `${name}: 倒れた後に、推しを聞いている`);
    if (!ends) { assert.equal(room.obj.room.phase, "playing"); assert.match(yuki.view.cheer.title, /点は付きません/); fall(5); await pass(500); }
    assert.equal(room.obj.room.phase, "over", name); await pass(left(room) + 1000); assert.deepEqual(scores(), [2, 0], name); assert.equal(seat.of("show").filter(([, x]) => x === "fan-2").length, 0, name); assert.equal(room.obj.room.due, null, name);
    await pass(READ + 1000); assert.equal(yuki.view.stay.id, "fan-3", name);
  }
});

test("推しの締め切りが届かないまま、最初の1人が倒れた後に40回選び直しても、倒れる前に選んだ推しで点が付く", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const fails of [0, 2]) { // 倒れた時刻の知らせが、届かない回数
    const seat = realSeats(), room = await makeRoom(makeServer(seat.env), { ...sides, tricks: { rescue: false } }); await room.join("spectator"); await settle(); const yuki = await seat.phone("ゆき"); await yuki.say({ type: "pick", poll: "fan-1", option: "blue-1" }); // 救助があると、倒れた兵士が戻る
    let n = fails; seat.fault = (m, x) => (x !== "fan-1" ? null : m === "close" ? "lost" : m === "mark" && n-- > 0 ? "lost" : null); await room.post("spectator", "start");
    const b = room.obj.battle, hurt = b.hurt.bind(b), by = b.units.find((u) => u.side === "blue" && u.number === 1), fall = (list) => { for (const u of list) hurt(u, 9, by, 0, 1, "shot"); }; b.hurt = () => {}; await pass(COUNTDOWN + 500); fall(b.alive("orange").slice(0, 1)); await pass(300);
    for (let i = 0; i < 40; i++) { const option = i % 2 ? "blue-2" : "orange-1"; await yuki.say({ type: "pick", poll: "fan-1", option }); assert.equal(yuki.view.stay.pick, option, `${i + 1}回目: まだ受け付けている状態を作れていない`); await pass(400); }
    assert.equal(seat.of("mark").length, fails + 1); fall(b.alive("orange")); await pass(500); assert.equal(room.obj.room.phase, "over"); await pass(left(room) + 3000); assert.equal(yuki.view.stay.pick, "blue-1", `${fails}回`); assert.equal(yuki.view.me.score, 1, `${fails}回`);
  }
});

test("推しを聞く頼みごとの返事が無かった時は、試合が始まるまで放っておかず、すぐ聞き直す。その後に選んだ推しは消えない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const how of ["lost", "mute"]) {
    const { seat, room, yuki } = await decided(), asks = () => seat.of("ask").filter(([, x]) => x.id === "fan-2").length; let n = 1; seat.fault = (m, x) => (m === "ask" && x.id === "fan-2" && n-- > 0 ? how : null);
    await pass(left(room) + READ + 500); assert.equal(asks(), 1, how); await pass(2200); assert.equal(asks(), 2, how); assert.equal(yuki.view.stay.id, "fan-2");
    await yuki.say({ type: "pick", poll: "fan-2", option: "blue-3" }); await room.post("spectator", "rematch"); await pass(3000); assert.equal(asks(), 2, how); assert.equal(yuki.view.stay.pick, "blue-3", how);
  }
});

test("途中の投票の片付けだけが届かず、声援の画面が隠れたままの時も、片付いてから次の推しを聞く", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const how of ["lost", "mute"]) {
    const { seat, room, yuki } = await decided(), order = () => seat.calls.map(([m, x]) => `${m} ${x?.id ?? x}`); seat.fault = (m, x) => (m === "clear" && x === "win-1" ? how : null);
    room.obj.crew.left.add("win-1"); await pass(left(room) + READ + 3000); assert.ok(!order().includes("ask fan-2"), `${how}: 片付けが届いたか分からないうちに、次の推しを聞いている`);
    seat.fault = () => null; const from = order().length; await pass(3000); const after = order().slice(from); assert.ok(after.indexOf("clear win-1") >= 0 && after.indexOf("clear win-1") < after.indexOf("ask fan-2"), after.join()); assert.equal(yuki.view.poll, null); assert.equal(yuki.view.stay.id, "fan-2"); assert.equal(room.obj.crew.left.size, 0);
  }
});

test("観戦の画面が全部閉じていても、終わった試合の点は付ける。次の推しは、観戦の画面が開いてから聞く", async (t) => {
  clock(t);
  for (const swap of [false, true]) {
    const { room, venue, yuki, scores } = await decided(); await venue.leave(); if (swap) crash(room);
    await sleep(room, 60000); assert.deepEqual(scores(), [2, 0], `入れ替わり${swap}`); assert.notEqual(yuki.view.stay?.id, "fan-2"); assert.equal(room.ctx.alarmAt, null, "点が付いた後も、見回っている");
    await room.join("spectator"); await settle(); assert.equal(yuki.view.stay.id, "fan-2");
  }
});

test("通信が正常でも、最初の1人が倒れたのを対戦者の画面で見てから、締め切り（1.8秒後）までに変えた推しと予想には、点を付けない。倒れる前に選んだ答えの点は、後で触っても残る", async (t) => {
  clock(t);
  for (const [poll, good, bad] of [["fan-1", "blue-1", "orange-1"], ["win-1", "blue", "orange"]]) for (const wait of [200, 1000, 1600]) { // wait: 倒れてから、答えを変えるまで
    const seat = realSeats(), room = await makeRoom(makeServer(seat.env), sides), name = `${poll} ${wait}ミリ秒後`, player = await room.join("orange"); await room.join("spectator"); await settle();
    const all = []; for (const who of ["ゆき", "はる", "そら", "なお"]) all.push(await seat.phone(who)); const [yuki, haru, sora, nao] = all, pick = (p, option) => p.say({ type: "pick", poll, option }), saw = () => player.received.some((m) => m.type === "frame" && m.events.some(([n]) => n === "die"));
    if (poll === "win-1") await pass(CHOOSE); await room.post("spectator", "start"); // すぐ始めれば、推しをまだ選べる間に倒れる
    const b = room.obj.battle, hurt = b.hurt.bind(b), by = b.units.find((u) => u.side === "blue" && u.number === 1), fall = (list) => { for (const u of list) hurt(u, 9, by, 0, 1, "shot"); }; b.hurt = () => {}; await pass(COUNTDOWN + 500);
    await pick(yuki, good); await pick(haru, bad); await pick(sora, good); await pass(100); assert.equal(saw(), false, name); fall(b.alive("orange").slice(0, 1)); await pass(wait); assert.ok(saw(), `${name}: 対戦者の画面に、まだ出ていない`);
    await pick(haru, good); await pick(nao, good); await pick(sora, bad); await pick(yuki, bad); await pick(yuki, good); const now = seat.crowd.polls.get(poll); assert.equal(now.state, "open", name); assert.deepEqual([...now.picks.values()], [good, good, bad, good], `${name}: まだ受け付けている状態を作れていない`);
    await pass(3000); assert.notEqual(now.state, "open", name); fall(b.alive("orange")); await pass(500); assert.equal(room.obj.room.phase, "over", name); await pass(left(room) + 500);
    assert.deepEqual(all.map((p) => p.view.me.score), [1, 0, 1, 0], name); if (poll === "win-1") assert.deepEqual(all.map(cheered), [1, 0, 1, 0], name);
  }
});

test("最初の1人が倒れてから、次の配信までの間に変えた推しと予想にも、点を付けない。倒れる前に選んだ答えの点は残る", async (t) => {
  clock(t);
  for (const how of ["計算の途中", "狙い撃ち"]) for (const [poll, good, bad] of [["fan-1", "blue-1", "orange-1"], ["win-1", "blue", "orange"]]) for (const wait of [25, 75]) { // wait: 倒れてから、答えを変えるまで
    const seat = realSeats(), room = await makeRoom(makeServer(seat.env), { ...sides, ...(how === "狙い撃ち" && { blue: { kind: "human" } }) }), name = `${how} ${poll} ${wait}ミリ秒後`, player = await room.join("blue"); await room.join("spectator"); await settle();
    const [yuki, haru] = [await seat.phone("ゆき"), await seat.phone("はる")], pick = (p, option) => p.say({ type: "pick", poll, option }), saw = () => player.received.some((m) => m.type === "frame" && m.events.some(([n]) => n === "die"));
    if (poll === "win-1") await pass(CHOOSE); assert.equal((await room.post("spectator", "start")).status, 200, name); // すぐ始めれば、推しをまだ選べる間に倒れる
    const b = room.obj.battle, hurt = b.hurt.bind(b), by = b.units.find((u) => u.side === "blue" && u.number === 1), fall = (list) => { for (const u of list) hurt(u, 9, by, 0, 1, "shot"); }; b.hurt = () => {}; await pass(COUNTDOWN + 500);
    await pick(yuki, good); await pick(haru, bad); await pass(100); let at = 0;
    if (how === "計算の途中") { // 奇数回目の計算で倒れる。配信は偶数回目なので、50ミリ秒後になる
      const step = b.step.bind(b); b.step = () => { step(); if (!at && b.tick % 2) { at = Date.now(); fall(b.alive("orange").slice(0, 1)); } }; while (!at) await pass(25, 25);
    } else { // 青の人が狙い撃ちで倒す。計算と計算の間に、操作が届いた時に倒れる
      const [foe] = b.alive("orange"), { random } = b; foe.hp = 1; b.team.blue.aim = { shooter: by, foe, from: b.time, place: null }; Object.assign(b, { hurt, random: () => 0 }); b.field.visible = () => 1; // 必ず見えて、必ず当たる
      at = Date.now(); await player.say({ type: "fire" }); Object.assign(b, { hurt: () => {}, random }); delete b.field.visible; assert.equal(player.last("reply").hit, true, name);
    }
    assert.equal(b.falls.length, 1, name); assert.equal(Date.now(), at, name); await pass(wait, 25); if (wait === 25) assert.equal(saw(), false, `${name}: 配信の前の状態を作れていない`);
    await pick(yuki, bad); await pick(haru, good); assert.deepEqual([...seat.crowd.polls.get(poll).picks.values()], [bad, good], `${name}: まだ受け付けている状態を作れていない`);
    if (poll === "fan-1") assert.deepEqual(seat.of("mark").map((x) => x.slice(1)), [["fan-1", at]], `${name}: 観客席に知らせた時刻が、倒れた時刻と違う`);
    await pass(3000); assert.ok(saw(), name); fall(b.alive("orange")); await pass(500); assert.equal(room.obj.room.phase, "over", name); assert.equal(room.obj.room.due.fell, at, name);
    await pass(left(room) + 500); assert.deepEqual([yuki, haru].map((p) => p.view.me.score), [1, 0], name);
  }
});

test("最初の1人が倒れた後に変えた推しには、決着の前に締め切れても、点を付けない", async (t) => {
  clock(t);
  for (const [wait, score] of [[0, 1], [500, 0], [3000, 0]]) { // wait: だれかが倒れてから、推しを変えて、締め切りが届くまで。0 は、倒れる直前に変えた時
    const seat = realSeats(), room = await makeRoom(makeServer(seat.env), sides); await room.join("spectator"); await settle(); const yuki = await seat.phone("ゆき"); await pass(300); await yuki.say({ type: "pick", poll: "fan-1", option: "orange-1" });
    await pass(CHOOSE); seat.fault = (m, id) => (m === "close" && id === "fan-1" ? "lost" : null); await room.post("spectator", "start");
    const b = room.obj.battle, hurt = b.hurt.bind(b), by = b.units.find((u) => u.side === "blue" && u.number === 1), fall = (list) => { for (const u of list) hurt(u, 9, by, 0, 1, "shot"); }; b.hurt = () => {}; await pass(COUNTDOWN + 1000);
    const change = () => yuki.say({ type: "pick", poll: "fan-1", option: "blue-1" }); if (!wait) await change(); fall(b.alive("orange").slice(0, 1)); await pass(wait); if (wait) await change(); assert.equal(yuki.view.stay.pick, "blue-1"); seat.fault = () => null; await room.obj.crew.lock(1); await pass(5000);
    assert.equal(room.obj.room.phase, "playing"); assert.equal(room.obj.room.locked, 1); fall(b.alive("orange")); await pass(20000); assert.equal(yuki.view.me.score, score, `${wait}ミリ秒後`);
  }
});

test("推しは間に合うように締め切れたのに、返事だけが遅れた時や、消えてやり直した時も、当たった人に点を付ける", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const ends of [true, false]) for (const [how, times] of [[500, 1], ["mute", 2]]) { // ends: 全員が同時に倒れて決着する。false なら、1人だけ倒れて、試合は続く
    const seat = realSeats(), room = await makeRoom(makeServer(seat.env), sides), name = `決着${ends} 返事${how}`; await room.join("spectator"); await settle(); const yuki = await seat.phone("ゆき"); await yuki.say({ type: "pick", poll: "fan-1", option: "blue-1" }); await room.post("spectator", "start");
    const b = room.obj.battle, hurt = b.hurt.bind(b), by = b.units.find((u) => u.side === "blue" && u.number === 1), fall = (list) => { for (const u of list) hurt(u, 9, by, 0, 1, "shot"); }; b.hurt = () => {}; await pass(COUNTDOWN + 500); const open = () => seat.crowd.polls.get("fan-1").state === "open"; assert.ok(open(), name);
    let n = times; seat.fault = (m, x) => (m === "close" && x === "fan-1" && n-- > 0 ? how : null); fall(b.alive("orange").slice(0, ends ? 5 : 1));
    await pass(2100); assert.ok(!open(), `${name}: 締め切りが遅い`); assert.notEqual(room.obj.room.locked, 1, `${name}: 返事が、もう届いている`); await pass(6000); assert.equal(room.obj.room.locked, 1, name);
    if (!ends) { assert.equal(room.obj.room.phase, "playing"); fall(b.alive("orange")); } await pass(20000); assert.equal(yuki.view.me.score, 1, `${name}: 正しく締め切れたのに、点が付かない`);
  }
});

test("前のバージョンが保存した試合（最初の1人が倒れた時刻 fell が無く、決着の時刻 over だけ）でも、締め切りが間に合ったかを見分ける", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const late of [true, false]) { // late: 決着の後に、当たりへ変える。false なら、始めから当たりを選んでいる
    const { seat, room, yuki, change } = await sudden(late ? "orange-1" : "blue-1"), { due } = room.obj.room; due.over = due.fell; delete due.fell; room.obj.save(); crash(room); if (late) seat.fault = (m, x) => (m === "close" && x === "fan-1" ? "lost" : null);
    await room.join("spectator"); await settle(); assert.ok(room.obj.room.due.over && room.obj.room.due.fell === undefined); if (late) { await pass(2500); await change(); } assert.equal(yuki.view.stay.pick, "blue-1"); seat.fault = () => null;
    await pass(2500); assert.notEqual(yuki.view.stay.state, "open"); await pass(left(room) + 500); assert.equal(yuki.view.me.score, late ? 0 : 1, late ? "結果を見てから変えて、点を取れる" : "間に合ったのに、点が付かない");
  }
});

test("推しの締め切りの返事が、結果の発表まで一度も届かなくても、間に合った推しには点を付ける。会場の画面で倒れた後に変えた推しには付けない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const how of ["mute", 3000, "lost"]) { // 締め切れたのに返事だけが消える・返事が必ず時間切れになる・締め切り自体が届かない
    const seat = realSeats(), room = await makeRoom(makeServer(seat.env), sides); await room.join("spectator"); await settle(); const [yuki, haru] = [await seat.phone("ゆき"), await seat.phone("はる")]; await yuki.say({ type: "pick", poll: "fan-1", option: "blue-1" }); await haru.say({ type: "pick", poll: "fan-1", option: "orange-1" });
    await room.post("spectator", "start"); const b = room.obj.battle, hurt = b.hurt.bind(b), by = b.units.find((u) => u.side === "blue" && u.number === 1); b.hurt = () => {}; await pass(COUNTDOWN + 500); assert.equal(seat.crowd.polls.get("fan-1").state, "open", `${how}`);
    seat.fault = (m, x) => (m === "close" && x === "fan-1" ? how : null); for (const u of b.alive("orange")) hurt(u, 9, by, 0, 1, "shot");
    await pass(2500); assert.equal(room.obj.room.phase, "over"); await haru.say({ type: "pick", poll: "fan-1", option: "blue-1" }); assert.equal(haru.view.stay.pick, how === "lost" ? "blue-1" : "orange-1", `${how}`);
    await pass(left(room) + 6000); assert.notEqual(room.obj.room.locked, 1, `${how}: 返事が届いている`); assert.deepEqual([yuki, haru].map((p) => p.view.me.score), [1, 0], `${how}`); assert.equal(room.obj.room.due, null);
  }
});

test("勝つ方の予想の締め切りが届かなくても、倒れた・決着したのを見てから変えた予想には、点を付けず、「当たり」とも知らせない。間に合った予想には付ける", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const [falls, wait, score] of [[1, 500, 0], [1, 2500, 0], [5, 1000, 0]]) { // 何人倒れて、その何ミリ秒後に、はるが予想を変えるか。5人なら決着で、対戦している人の端末には、もう結果が出ている
    const seat = realSeats(), room = await makeRoom(makeServer(seat.env), sides), name = `${falls}人 ${wait}ミリ秒後`; await room.join("spectator"); await settle(); const [yuki, haru] = [await seat.phone("ゆき"), await seat.phone("はる")]; await pass(CHOOSE);
    await room.post("spectator", "start"); const b = room.obj.battle, hurt = b.hurt.bind(b), by = b.units.find((u) => u.side === "blue" && u.number === 1), fall = (list) => { for (const u of list) hurt(u, 9, by, 0, 1, "shot"); }; b.hurt = () => {};
    await pass(COUNTDOWN + 500); await yuki.say({ type: "pick", poll: "win-1", option: "blue" }); await haru.say({ type: "pick", poll: "win-1", option: "orange" }); assert.equal(haru.view.poll?.pick, "orange", name); await pass(100);
    seat.fault = (m, x) => ((m === "close" || m === "clear") && x === "win-1" ? "lost" : null); fall(b.alive("orange").slice(0, falls)); await pass(wait);
    await haru.say({ type: "pick", poll: "win-1", option: "blue" }); assert.equal(haru.view.poll?.pick, "blue", `${name}: まだ受け付けている状態を作れていない`); seat.fault = () => null;
    await pass(3000); fall(b.alive("orange")); await pass(500); assert.equal(room.obj.room.phase, "over", name); await pass(left(room) + 500);
    assert.deepEqual([yuki, haru].map((p) => p.view.me.score), [1, score], name); assert.deepEqual([yuki, haru].map(cheered), [1, score], name);
  }
});

test("だれも見ていないので次の試合を中断した時も、前の試合の点の見回りは残る", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  const { seat, room, venue, scores } = await decided(); seat.fault = () => "lost"; await room.post("spectator", "rematch"); await venue.leave(); await pass(21000); assert.equal(room.obj.room.phase, "lobby");
  assert.ok(room.obj.room.due); assert.notEqual(room.ctx.alarmAt, null); crash(room); seat.fault = () => null; await sleep(room, 40000); assert.deepEqual(scores(), [2, 0]);
});

test("観客席が止まったままなら、見回りは20回（10分）でやめる。サーバーが入れ替わっても数え直さない。観戦の画面を開くと、また続きをする", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  const { seat, room, venue, scores } = await decided(); seat.fault = () => "lost"; let woke = await sleep(room, 200000); crash(room); woke += await sleep(room, 900000);
  assert.ok(woke === 20, `${woke}回`); assert.equal(room.ctx.alarmAt, null); assert.ok(room.obj.room.due); seat.fault = () => null; await venue.leave(); await room.join("spectator"); await sleep(room, 3000); assert.deepEqual(scores(), [2, 0]);
});

test("観客席が期限切れで消えていたら、作り直して新しい鍵を会場の画面に渡し、推しを聞く", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const when of ["準備中", "点を付ける前"]) {
    const { seat, room, venue } = await decided(); if (when === "準備中") { await pass(left(room) + READ + 500); await room.post("spectator", "rematch", { edit: true }); await settle(); assert.equal(room.obj.room.asked, 2); mock.timers.tick(25 * 3_600_000); }
    const old = venue.last("state").view.seat; assert.ok(old); seat.crowd.meta.usedAt = 0; await seat.crowd.alarm(); assert.equal(seat.crowd.meta, null);
    crash(room); const wide = await room.join("spectator"); await sleep(room, 60000); const { seat: key } = wide.last("state").view; assert.notEqual(key, old, when); assert.equal(key, seat.crowd.meta.screen); assert.ok([...seat.crowd.polls.values()].some((x) => x.id === "fan-2" && x.on), when); assert.equal(room.ctx.alarmAt, null, when);
  }
});

test("物を落とす投票だけの部屋でも、観客席が期限切れで消えていたら、観戦の画面を開き直した時に作り直し、試合の前からスマホで入れる。1日たつまでは、確かめ直さない", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  for (const [swap, old] of [[true, false], [false, false], [true, true]]) { // swap: サーバーが入れ替わる ／ old: 確かめた時刻（seatAt）を残す前に作られた部屋
    const seat = realSeats(), room = await makeRoom(makeServer(seat.env), { ...sides, tricks: { fan: false, drop: true } }), name = `入れ替わり${swap} 前の部屋${old}`, venue = await room.join("spectator"); await settle();
    const before = venue.last("state").view.seat; assert.ok(before, name); await venue.leave(); mock.timers.tick(3_600_000); const again = await room.join("spectator"); await settle(); assert.equal(seat.of("setup").length, 1, `${name}: 開くたびに確かめている`); await again.leave();
    mock.timers.tick(26 * 3_600_000); await seat.crowd.alarm(); assert.equal(seat.crowd.meta, null, name); if (old) { delete room.obj.room.seatAt; room.obj.save(); } if (swap) crash(room);
    const wide = await room.join("spectator"); await settle(); assert.equal(room.obj.room.phase, "lobby"); assert.ok(seat.crowd.meta, `${name}: 作り直していない`); const { seat: key } = wide.last("state").view; assert.notEqual(key, before, name); assert.equal(key, seat.crowd.meta.screen, name);
    const yuki = await seat.phone("ゆき"); assert.equal(yuki.view.me.name, "ゆき", name); assert.equal(seat.of("ask").length, 0, `${name}: 推しを聞いている`);
  }
});

test("観客席が止まっている間は、点を付けるのを待つ。届いてから、次の推しを聞く", async (t) => {
  clock(t); t.mock.method(console, "warn", () => {});
  const { seat, yuki, room, scores } = await decided(); seat.fault = () => "lost"; await sleep(room, 25000); assert.deepEqual(scores(), [0, 0]); seat.fault = () => null; await sleep(room, 60000);
  assert.deepEqual(scores(), [2, 0]); assert.equal(yuki.view.stay.id, "fan-2");
});
