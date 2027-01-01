// 作戦タイム: 選んだ部屋だけで働くこと、止まる・動き出す時、見せてよい相手、命令と兵士の動き、画面。
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { makeRoom, makeServer } from "./helpers.js";
import { Battle } from "../public/shared/battle.js";
import { Commander, LINE } from "../public/shared/commander.js";
import { COUNCIL, COUNCIL_PLAN, FIRST, ORDERS, TIMES, autoOrder, report, tidyRead } from "../public/shared/council.js";
import { DEFAULT_PLAN, planFromWords } from "../public/shared/plan.js";
import { RULES, SIDES, STEP } from "../public/shared/rules.js";

const { readOrder } = await import("../src/room.js");
const human = { kind: "human" }, program = { kind: "program" }, ai = { kind: "ai", strategy: "ひみつの作戦。最初に煙幕を使う。" };
const clock = (t) => { mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.UTC(2027, 0, 9) }); t.after(() => mock.timers.reset()); };
const play = (room, seconds) => { for (let i = 0; i < seconds * 10 && room.obj.battle; i++) mock.timers.tick(100); };
const councils = (seat) => seat.received.filter((m) => m.type === "council");
const LONGEST = RULES.timeLimit + TIMES * (COUNCIL.think + 1) + 10; // 毎回、両方が時間切れになった時の長さ

// 人どうしの部屋を作り、1回目の作戦タイムが開いた所まで進める
async function opened(calm = false) {
  const room = await makeRoom(makeServer(), { blue: human, orange: human, strategyTime: true });
  const blue = await room.join("blue"), orange = await room.join("orange"), host = await room.join("spectator");
  await room.post("blue", "ready"); await room.post("orange", "ready");
  if (calm) room.obj.battle.hurt = () => {}; // 途中で決着がつかないよう、だれも傷つかない
  play(room, 4);
  return { room, blue, orange, host };
}
const tell = (seat, no, order, read = "") => seat.say({ type: "council", no, order, read });

test("はじめは「なし」。選ばない部屋では、作戦タイムは開かず、手での操作も従来どおり", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: human, orange: program }), blue = await room.join("blue");
  assert.equal((await room.state("blue")).strategyTime, false);
  await room.post("blue", "ready"); play(room, 5);
  assert.ok(room.obj.battle.time > 1); assert.deepEqual(councils(blue), []); assert.equal(room.obj.commanders.length, 1, "人の側は、自分で動かす");
  await blue.say({ type: "cancel" }); assert.equal(blue.last("reply").ok, true);
});

test("部屋を作る時か、観戦の画面で選べる。替えると準備完了は取り消し。対戦する人は替えられず、おかしな値は断る", async () => {
  const server = makeServer(), make = async (strategyTime) => (await server.call("POST", "/api/rooms", { body: { strategyTime } })).status;
  assert.equal(await make("yes"), 400); assert.equal(await make(1), 400); assert.equal(await make(true), 201);
  const room = await makeRoom(server, { blue: human, orange: human }); await room.join("blue"); await room.join("orange");
  await room.post("blue", "ready"); assert.equal((await room.state("blue")).sides.blue.ready, true);
  assert.equal((await room.post("blue", "config", { strategyTime: true })).status, 403);
  assert.equal((await room.post("spectator", "config", { strategyTime: true })).status, 200);
  const view = await room.state("orange"); assert.equal(view.strategyTime, true); assert.equal(view.sides.blue.ready, false);
});

test("両方が命令を出すまで試合の時計は止まり、出した瞬間に動き出す。次は20秒後", async (t) => {
  clock(t);
  const { room, blue, orange } = await opened(true), open = blue.last("council");
  assert.equal(open.open, true); assert.equal(open.no, 1); assert.equal(open.of, TIMES); assert.ok(open.left > 0 && open.left <= COUNCIL.think * 1000); assert.ok(open.lines.length >= 5);
  play(room, 10); assert.equal(room.obj.battle.time, 0);
  await tell(blue, 1, "attack"); assert.equal(blue.last("reply").ok, true); play(room, 5); assert.equal(room.obj.battle.time, 0, "片方だけでは動かない");
  await tell(blue, 1, "retreat"); assert.equal(blue.last("reply").ok, false, "出し直しはできない");
  await tell(orange, 1, "flank"); assert.equal(room.obj.council, null);
  assert.deepEqual(SIDES.map((s) => room.obj.commanders.find((c) => c.side === s).told), ["attack", "flank"]);
  play(room, 1); assert.ok(room.obj.battle.time > 0.8);
  await tell(blue, 1, "defend"); assert.equal(blue.last("reply").ok, false, "動いている間は出せない");
  play(room, COUNCIL.every); assert.equal(room.obj.council.no, 2); assert.ok(Math.abs(room.obj.battle.time - COUNCIL.every) < 0.06);
  await tell(blue, 1, "defend"); assert.equal(blue.last("reply").ok, false, "前の回への命令は、次の回に入らない"); assert.equal(room.obj.council.orders.blue, null);
});

test("相手の命令と読みは、対戦する人には最後まで送らない。観戦の画面には、そろった時に両方を送る", async (t) => {
  clock(t);
  const { room, blue, orange, host } = await opened(true);
  await tell(blue, 1, "flank", "ひみつの青の読み"); play(room, 1);
  for (const seat of [orange, host]) assert.doesNotMatch(JSON.stringify(seat.received), /ひみつ|flank|回り込む/, "出したことだけが伝わる");
  assert.equal(orange.last("council").foe, true); assert.deepEqual(host.last("council").given, { blue: true, orange: false });
  assert.deepEqual(blue.last("council").mine, { order: "flank", read: "ひみつの青の読み", late: false });
  await tell(orange, 1, "retreat", "ないしょの橙の読み");
  const last = host.last("council"); assert.equal(last.open, false);
  assert.deepEqual(last.reveal, { blue: { order: "flank", read: "ひみつの青の読み", late: false }, orange: { order: "retreat", read: "ないしょの橙の読み", late: false } });
  play(room, COUNCIL.every + 2); assert.equal(room.obj.council.no, 2);
  assert.doesNotMatch(JSON.stringify(orange.received), /ひみつ|flank|回り込む/); assert.doesNotMatch(JSON.stringify(blue.received), /ないしょ|retreat|引く/);
  // 止まっている間に開き直しても、見える物は同じ
  await tell(blue, 2, "attack", "ひみつの2回目"); const again = await room.join("orange");
  assert.equal(again.last("council").open, true); assert.doesNotMatch(JSON.stringify(again.received), /ひみつ/);
  assert.doesNotMatch(JSON.stringify(councils(again)), /attack|攻める/);
});

test("時間切れ: 片方だけでも両方でも30秒で動き出す。1回目は「守る」、次からは前の命令を続ける", async (t) => {
  clock(t);
  const { room, blue, host } = await opened(true), told = () => SIDES.map((s) => room.obj.commanders.find((c) => c.side === s).told);
  await tell(blue, 1, "attack"); play(room, COUNCIL.think - 5); assert.equal(room.obj.battle.time, 0);
  play(room, 6); assert.ok(room.obj.battle.time > 0); assert.deepEqual(told(), ["attack", FIRST]);
  assert.equal(host.last("council").reveal.orange.late, true); assert.equal(host.last("council").reveal.blue.late, false);
  play(room, COUNCIL.every); assert.equal(room.obj.council.no, 2);
  play(room, COUNCIL.think + 1); assert.equal(room.obj.council, null); assert.deepEqual(told(), ["attack", FIRST]);
});

test("だれも命令を出さなくても、最後まで進む", async (t) => {
  clock(t);
  const { room, host } = await opened(); play(room, LONGEST);
  assert.equal(room.obj.room.phase, "over"); assert.equal(room.obj.council, null);
  const { last } = host.last("state").view; assert.ok(last.time <= RULES.timeLimit + 0.2); assert.equal(last.sides.blue.orders, undefined, "人の側には、作戦のまとめを出さない");
  assert.ok(Math.max(...councils(host).map((m) => m.no)) <= TIMES);
});

test("AI に任せた側と練習プログラムは、自動で命令と読みを出す。作戦文は出さない", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: ai, orange: program, strategyTime: true }), host = await room.join("spectator");
  await room.post("spectator", "start"); play(room, RULES.timeLimit + TIMES * (COUNCIL.auto + 1) + 10);
  assert.equal(room.obj.room.phase, "over");
  const shown = councils(host).filter((m) => m.reveal); assert.ok(shown.length >= 1);
  for (const { reveal } of shown) for (const s of SIDES) { assert.ok(Object.hasOwn(ORDERS, reveal[s].order)); assert.ok(reveal[s].read.length > 0); assert.equal(reveal[s].late, false); }
  assert.doesNotMatch(JSON.stringify(host.received), /ひみつ/);
});

test("人 対 練習プログラム: 相手は先に出して待ち、人が出せば動き出す。画面を閉じたままでも止まらない", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: human, orange: program, strategyTime: true }), blue = await room.join("blue"); await room.join("spectator");
  await room.post("blue", "ready"); play(room, 4 + COUNCIL.auto + 1);
  assert.equal(blue.last("council").foe, true); assert.equal(blue.last("council").reveal, undefined); assert.equal(room.obj.battle.time, 0);
  await tell(blue, 1, "defend"); play(room, 1); assert.ok(room.obj.battle.time > 0);
  await blue.leave(); play(room, LONGEST); assert.equal(room.obj.room.phase, "over");
});

test("作戦タイムのある試合では、手での操作は受け付けない", async (t) => {
  clock(t);
  const { room, blue, orange } = await opened(true); await tell(blue, 1, "defend"); await tell(orange, 1, "defend"); play(room, 1);
  const before = blue.received.filter((m) => m.type === "reply").length, [id, , x, z] = blue.last("frame").units[2];
  await blue.say({ type: "move", id, x, z: z - 0.2 }); await blue.say({ type: "frag", x, z });
  assert.equal(blue.received.filter((m) => m.type === "reply").length, before);
});

test("命令の受付: 形の合わない物は捨て、読みは見えない文字を除いて60字までにする", () => {
  for (const bad of ["{", "null", "[]", '{"type":"move"}', '{"type":"council","no":1,"order":"constructor"}', '{"type":"council","no":"1","order":"attack"}', '{"type":"council","order":"attack"}']) assert.equal(readOrder(bad), null, bad);
  assert.deepEqual(readOrder('{"type":"council","no":2,"order":"attack","read":5,"x":1}'), { no: 2, order: "attack", read: "" });
  assert.equal(tidyRead(" 右\u202eから\n来る "), "右 から 来る"); assert.equal([...tidyRead("読".repeat(99))].length, COUNCIL.read);
});

/* ---------- 命令と兵士の動き ---------- */
// 青だけに命令を出し、だれも傷つかない試合を進める
function march(order, seconds, look = () => {}) {
  const b = new Battle({ seed: 4 }), c = new Commander(b, "blue", { ...COUNCIL_PLAN, rules: [] });
  b.random = () => 0.99; b.hurt = () => {}; c.obey(order);
  while (b.time < seconds) { c.step(); b.step(); look(b); }
  const men = b.alive("blue"); return { b, c, men, z: men.reduce((n, u) => n + u.z, 0) / men.length };
}

test("命令で兵士の動きが変わる: 攻めれば前へ出て、引けば自分の側に戻る", () => {
  const go = march("attack", 15), back = march("retreat", 15);
  assert.ok(go.z < back.z, `攻める ${go.z} 引く ${back.z}（小さいほど前）`);
  for (const u of back.men) assert.ok(u.z > LINE.blue - 0.1, `自分の側にいる ${u.z}`);
});

test("命令で兵士の動きが変わる: 回り込めば端を通り、守れば土のうを積む", () => {
  let edge = 0; march("flank", 20, (b) => { for (const u of b.alive("blue")) if (u.z < -0.95 && u.z > -1.4) edge = Math.max(edge, Math.abs(u.x)); });
  assert.ok(edge > 0.42, `端まで出た ${edge}`);
  const b = new Battle({ seed: 3 }), c = new Commander(b, "blue", COUNCIL_PLAN); c.obey("defend"); assert.equal(b.team.blue.used.wall, 1);
  const other = new Battle({ seed: 3 }), plain = new Commander(other, "blue", { ...DEFAULT_PLAN, rules: [] }); plain.obey("defend"); assert.equal(other.team.blue.used.wall, 0, "作戦文に無い道具は、命令でも使わない");
});

test("守る・引くと命令された間は、長引いても攻めを強めない。命令の無い試合では、従来どおり強める", () => {
  const b = new Battle(), c = new Commander(b, "blue", DEFAULT_PLAN); b.time = 60;
  assert.equal(c.push, 1); c.obey("defend"); assert.equal(c.push, 0); c.obey("retreat"); assert.equal(c.push, 0); c.obey("attack"); assert.equal(c.push, 1);
  b.time = 0; assert.equal(c.push, 0.5, "攻めると命令されたら、すぐに詰める");
});

test("自動の側: 作戦文に書かれた切り替えを先に使い、無ければ構えに合わせる", () => {
  const of = (text, time = 0, no = 1) => { const b = new Battle(); b.time = time; return autoOrder(new Commander(b, "blue", planFromWords(text)), no).order; };
  assert.equal(of("守りを固める。"), "defend"); assert.equal(of("攻める。"), "attack");
  const text = "守りを固める。残り30秒になったら攻める。"; assert.equal(of(text), "defend"); assert.equal(of(text, 100, 6), "attack");
});

test("自動の側: 時刻の決まりは、20秒ごとの区切りちょうどで動く。時計の誤差で1回遅れない", () => {
  const b = new Battle({ seed: 3 }); b.hurt = () => {};
  const at = (when, value, no) => autoOrder(new Commander(b, "blue", { ...DEFAULT_PLAN, stance: "defend", rules: [{ when, value, do: "attack", times: 1 }] }), no);
  for (const [i, time] of [20, 40, 60, 80, 100].entries()) {
    while (b.tick < Math.round(time / STEP)) b.step(); // 部屋と同じに、刻みを足して進める（b.time は、ちょうどの数にならない）
    for (const [when, value, early] of [["time_after", time, time + 1], ["time_left", RULES.timeLimit - time, RULES.timeLimit - time - 1]]) {
      const found = at(when, value, i + 2); assert.equal(found.rule, 0, `${when} ${value} が、${time}秒で動く（時計は ${b.time}）`); assert.equal(found.order, "attack");
      assert.equal(at(when, early, i + 2).rule, undefined, `${when} ${early} は、${time}秒ではまだ動かない`);
    }
  }
});

test("自動の側: 「40秒たったら攻める」は、部屋の中でも40秒の作戦タイムで出る", async (t) => {
  clock(t);
  const room = await makeRoom(makeServer(), { blue: { kind: "ai", strategy: "守りを固める。40秒たったら攻める。" }, orange: human, strategyTime: true }), orange = await room.join("orange"); await room.join("blue");
  await room.post("blue", "ready"); await room.post("blue", "ready"); await room.post("orange", "ready"); room.obj.battle.hurt = () => {};
  const orders = []; play(room, 4);
  for (const no of [1, 2, 3]) {
    assert.equal(room.obj.council.no, no); await tell(orange, no, "defend"); play(room, COUNCIL.auto + 1);
    assert.equal(room.obj.council, null); orders.push(room.obj.commanders.find((c) => c.side === "blue").told); if (no < 3) play(room, COUNCIL.every);
  }
  assert.deepEqual(orders, ["defend", "defend", "attack"]); assert.ok(room.obj.battle.time < 45);
});

// 作戦タイムのたびに、自動の側の命令 [命令, 新しく動いた決まり] を集める。before は、その時刻の盤面を作る
function decide(plan, times, before = () => {}) {
  const b = new Battle({ seed: 2 }), c = new Commander(b, "blue", plan);
  return times.map((time, i) => { b.time = time; before(b, time); const { order, rule } = autoOrder(c, i + 1); c.obey(order); return [order, rule]; });
}
const timed = (...rules) => ({ ...DEFAULT_PLAN, stance: "attack", rules: rules.map(([when, value, act]) => ({ when, value, do: act, times: 1 })) });

test("自動の側: 動いた時刻の決まりは、くり返し選ばない。時刻を書いた順番を入れ替えても、同じ命令になる", () => {
  const times = [0, 20, 40, 60, 80, 100], want = ["attack", "defend", "attack", "attack", "attack", "attack"];
  const late = decide(planFromWords("攻める。40秒たったら攻める。20秒たったら守る。"), times), early = decide(planFromWords("攻める。20秒たったら守る。40秒たったら攻める。"), times);
  assert.deepEqual(late.map(([x]) => x), want); assert.deepEqual(early.map(([x]) => x), want);
  assert.deepEqual(late.map(([, rule]) => rule), [undefined, 1, 0, undefined, undefined, undefined], "どの決まりも1回だけ動く"); assert.deepEqual(early.map(([, rule]) => rule), [undefined, 0, 1, undefined, undefined, undefined]);
});

test("自動の側: 区切りの間に2つの時刻を過ぎたら、遅い方だけを使う。早い方が、後から動くことはない", () => {
  for (const [a, b] of [[["time_after", 25, "defend"], ["time_after", 35, "retreat"]], [["time_after", 25, "defend"], ["time_left", 85, "retreat"]]]) { // 残り85秒は、35秒たった時
    for (const rules of [[a, b], [b, a]]) assert.deepEqual(decide(timed(...rules), [0, 20, 40, 60, 80]).map(([x]) => x), ["attack", "attack", "retreat", "retreat", "retreat"]);
  }
  assert.deepEqual(decide(timed(["start", 0, "defend"], ["time_after", 40, "attack"]), [0, 20, 40, 60]).map(([x]) => x), ["defend", "defend", "attack", "attack"], "次の決まりが動くまで続ける");
});

test("自動の側: 盤面の決まりは、書かれた回数だけ動く。条件が続いている間は、数え直さない", () => {
  const plan = (times) => ({ ...DEFAULT_PLAN, rules: [{ when: "losing", value: 0, do: "attack", times }, { when: "winning", value: 0, do: "defend", times: 1 }] });
  const hurt = { 20: "blue", 40: "blue", 60: "orange", 80: "blue" }, board = (b, time) => { for (const s of SIDES) b.alive(s)[0].hp = hurt[time] === s ? 1 : 3; }, run = (times) => decide(plan(times), [0, 20, 40, 60, 80], board).slice(1);
  assert.deepEqual(run(1), [["attack", 0], ["attack", undefined], ["defend", 1], ["defend", undefined]]);
  assert.deepEqual(run(2), [["attack", 0], ["attack", undefined], ["defend", 1], ["attack", 0]]);
});

test("自動の側: 時刻の決まりと盤面の決まりが重なったら、書いた順番によらず時刻の決まりを先に使い、盤面の決まりは次の回に残す", () => {
  const LATE = "40秒たったら攻める。", LOSING = "負けている時は守る。", EARLY = "20秒たったら守る。", losing = (b, time) => { b.alive("blue")[0].hp = time >= 40 ? 1 : 3; };
  for (const rules of [[LATE, LOSING, EARLY], [EARLY, LOSING, LATE], [LATE, EARLY, LOSING], [EARLY, LATE, LOSING], [LOSING, LATE, EARLY], [LOSING, EARLY, LATE]]) {
    const found = decide(planFromWords(`攻める。${rules.join("")}`), [0, 20, 40, 60, 80], losing);
    assert.deepEqual(found, [["attack", undefined], ["defend", rules.indexOf(EARLY)], ["attack", rules.indexOf(LATE)], ["defend", rules.indexOf(LOSING)], ["defend", undefined]], rules.join(""));
  }
});

test("自動の側: 部屋の中でも、40秒の決まりと「負けている時」が重なったら、書いた順番によらず40秒の決まりが動く", async (t) => {
  clock(t);
  for (const [strategy, early, late] of [["攻める。40秒たったら攻める。負けている時は守る。20秒たったら守る。", 2, 0], ["攻める。20秒たったら守る。負けている時は守る。40秒たったら攻める。", 0, 2]]) {
    const room = await makeRoom(makeServer(), { blue: { kind: "ai", strategy }, orange: human, strategyTime: true }), orange = await room.join("orange"); await room.join("blue");
    await room.post("blue", "ready"); await room.post("blue", "ready"); await room.post("orange", "ready"); const b = room.obj.battle, c = room.obj.commanders.find((v) => v.side === "blue"), orders = []; b.hurt = () => {}; play(room, 4);
    for (const no of [1, 2, 3]) {
      assert.equal(room.obj.council.no, no); if (no === 3) b.alive("blue")[0].hp = 1; // 40秒の時に、体力の合計で負けている
      await tell(orange, no, "defend"); play(room, COUNCIL.auto + 1); assert.equal(room.obj.council, null); orders.push(c.told); if (no < 3) play(room, COUNCIL.every);
    }
    assert.deepEqual(orders, ["attack", "defend", "attack"], strategy); assert.deepEqual(c.log, [{ rule: early, at: 20 }, { rule: late, at: 40 }], strategy);
  }
});

test("自動の側: 命令に従って戦っている間は、構えを変える決まりが勝手に動かない。道具の決まりは動く", () => {
  const b = new Battle({ seed: 3 }), c = new Commander(b, "blue", { ...DEFAULT_PLAN, rules: [{ when: "time_after", value: 20, do: "attack", times: 1 }, { when: "time_after", value: 20, do: "wall", times: 1 }] });
  c.obey("defend"); b.time = 30; c.step(); assert.equal(c.stance, "defend"); assert.deepEqual(c.log, [{ rule: 1, at: 30 }]);
  b.time = 40; assert.deepEqual([autoOrder(c, 3)].map((x) => [x.order, x.rule]), [["attack", 0]], "次の作戦タイムで使える");
});

test("自動の側: 部屋の中でも、時刻の決まりは書いた順番によらず1回ずつ動き、記録も1回ずつ残る", async (t) => {
  clock(t);
  for (const [strategy, log] of [["攻める。40秒たったら攻める。20秒たったら守る。", [1, 0]], ["攻める。20秒たったら守る。40秒たったら攻める。", [0, 1]]]) {
    const room = await makeRoom(makeServer(), { blue: { kind: "ai", strategy }, orange: human, strategyTime: true }), orange = await room.join("orange"); await room.join("blue");
    await room.post("blue", "ready"); await room.post("blue", "ready"); await room.post("orange", "ready"); room.obj.battle.hurt = () => {};
    const c = room.obj.commanders.find((v) => v.side === "blue"), orders = []; play(room, 4);
    for (const no of [1, 2, 3, 4]) {
      assert.equal(room.obj.council.no, no); await tell(orange, no, "defend"); play(room, COUNCIL.auto + 1);
      assert.equal(room.obj.council, null); orders.push(c.told); if (no < 4) play(room, COUNCIL.every);
    }
    assert.deepEqual(orders, ["attack", "defend", "attack", "attack"], strategy); assert.deepEqual(c.log, [{ rule: log[0], at: 20 }, { rule: log[1], at: 40 }], strategy);
  }
});

test("同じ席の2つの画面: 古い画面から遅れて届いた物では、後から選び直した命令を上書きしない", async (t) => {
  clock(t);
  const { room, blue: old, orange, host } = await opened(true), live = await room.join("blue");
  const draft = (seat, by, base, order, read) => seat.say({ type: "council", no: 1, order, read, draft: true, base, by }), kept = () => { const { order, read } = room.obj.council.drafts.blue; return [order, read]; };
  await draft(old, "old", 0, "attack", "古い読み"); for (const seat of [old, live]) { const m = seat.last("council"); assert.deepEqual([m.draft, m.rev, m.by], [{ order: "attack", read: "古い読み" }, 1, "old"], "同じ席の画面には、預かった物が分かる"); }
  await draft(live, "live", 1, "defend", "新しい読み"); assert.deepEqual(kept(), ["defend", "新しい読み"]);
  await draft(live, "live", 1, "defend", "新しい読み2"); assert.deepEqual(kept(), ["defend", "新しい読み2"], "同じ画面からは、返事を待たずに続けて送れる");
  const before = councils(live).length; await tell(orange, 1, "defend");
  await draft(old, "old", 1, "attack", "古い読み"); assert.deepEqual(kept(), ["defend", "新しい読み2"]);
  assert.equal(councils(live).length, before + 1, "断った物は、ほかの画面へ配らない（増えたのは、相手が出した知らせだけ）"); assert.equal(old.last("council").draft.order, "defend", "古い画面には、いまの命令を送り返す");
  for (const seat of [orange, host]) assert.doesNotMatch(JSON.stringify(seat.received), /古い読み|新しい読み|"(?:draft|by)":[{"]/, "相手と観戦の画面には送らない");
  play(room, COUNCIL.think + 1); assert.deepEqual(host.last("council").reveal.blue, { order: "defend", read: "新しい読み2", late: false });
});

test("同じ席の2つの画面: いまの命令を見た後なら、どちらの画面からでも選び直せる", async (t) => {
  clock(t);
  const { room, blue: one } = await opened(true), two = await room.join("blue"), draft = (seat, by, base, order) => seat.say({ type: "council", no: 1, order, read: "", draft: true, base, by });
  await draft(one, "one", 0, "attack"); await draft(two, "two", 1, "defend"); await draft(one, "one", 2, "flank");
  assert.equal(room.obj.council.drafts.blue.order, "flank"); assert.equal(two.last("council").rev, 3);
});

test("締め切りを過ぎて届いた命令は、次の刻みより前でも受け付けず、時間切れにする", async (t) => {
  clock(t);
  const { room, blue, orange, host } = await opened(true); await tell(blue, 1, "attack");
  mock.timers.setTime(room.obj.council.until + 1); await tell(orange, 1, "retreat", "おくれた読み"); // 時計だけを進める。tick はまだ動いていない
  assert.equal(orange.last("reply").ok, false); assert.match(orange.last("reply").reason, /時間切れ/); assert.equal(room.obj.council, null);
  assert.equal(room.obj.commanders.find((c) => c.side === "orange").told, FIRST);
  const { reveal } = host.last("council"); assert.deepEqual(reveal.orange, { order: FIRST, read: "", late: true }); assert.equal(reveal.blue.late, false);
});

test("選んだだけの命令は、だれにも知らせずに預かり、締め切りの時に、最後に選んだ物を出す", async (t) => {
  clock(t);
  const { room, blue, orange, host } = await opened(true), choose = (no, order, read) => blue.say({ type: "council", no, order, read, draft: true });
  await choose(1, "flank", "書きかけ"); assert.equal(blue.last("reply"), undefined); assert.equal(room.obj.council.orders.blue, null);
  play(room, COUNCIL.think - 5); assert.equal(room.obj.battle.time, 0, "締め切りまで待つ"); await choose(1, "retreat", "書き直した読み"); await choose(2, "attack", "違う回");
  const again = await room.join("blue"); assert.deepEqual(again.last("council").draft, { order: "retreat", read: "書き直した読み" }, "開き直しても、選んだ物が分かる");
  await room.join("orange"); for (const seat of [orange, host]) assert.doesNotMatch(JSON.stringify(seat.received), /書き|flank|retreat/); assert.equal(orange.last("council").foe, false);
  play(room, 6); assert.equal(room.obj.council, null);
  assert.deepEqual(host.last("council").reveal, { blue: { order: "retreat", read: "書き直した読み", late: false }, orange: { order: FIRST, read: "", late: true } });
  assert.doesNotMatch(JSON.stringify(orange.received), /書き|flank|retreat/, "終わった後も、相手には送らない");
});

test("作戦文で任された側は、命令があっても、道具を、決まりの時・回数だけ使う", () => {
  const b = new Battle({ seed: 3 }), c = new Commander(b, "blue", { ...DEFAULT_PLAN, rules: [{ when: "time_left", value: 30, do: "wall", times: 1 }] });
  c.obey("defend"); assert.equal(b.team.blue.used.wall, 0, "残り30秒までは使わない");
  b.time = 91; c.step(); assert.equal(b.team.blue.used.wall, 1); assert.deepEqual(c.log, [{ rule: 0, at: 91 }]);
  c.obey("defend"); assert.equal(b.team.blue.used.wall, 1, "回数を超えて使わない");
});

test("「引く」で煙幕を使ったら、撃たれた時の決まりで、すぐにもう1つ使わない", () => {
  const b = new Battle({ seed: 3 }), c = new Commander(b, "blue", COUNCIL_PLAN); b.alive("blue")[2].fear = 2;
  c.obey("retreat"); assert.equal(b.team.blue.used.smoke, 1); c.step(); assert.equal(b.team.blue.used.smoke, 1);
});

test("「引く」の時に投げていた兵士も、投げ終わったらすぐ、自分の側へ走る", () => {
  const b = new Battle({ seed: 2 }), c = new Commander(b, "blue", { ...COUNCIL_PLAN, rules: [] }), u = b.alive("blue")[2]; b.hurt = () => {};
  const far = (s) => Math.hypot(s.x, s.z - (LINE.blue + LINE.orange) / 2), spot = b.field.spots.reduce((p, q) => (far(q) < far(p) ? q : p)); // 机の真ん中に一番近い物陰まで、前へ出ている
  Object.assign(u, { x: spot.x, z: spot.z, home: { x: spot.x, z: spot.z } }); assert.ok(c.beyond(u) > 0.1);
  assert.equal(b.order("blue", { type: "smoke", x: u.x, z: u.z }).ok, true); assert.equal(u.state, "throw");
  c.obey("retreat"); while (u.state === "throw") { c.step(); b.step(); }
  for (const end = b.time + 0.3; b.time < end;) { c.step(); b.step(); }
  assert.equal(u.state, "move"); assert.equal(c.beyond(u.home), 0, `行き先は、自分の側 ${u.home.z}`);
});

test("戦況の文: にらみ合いの秒読みの間は、早い決着までの時間と、取り消しになる条件を言う", () => {
  const b = new Battle(), rest = () => report(b, "blue", { no: 3 })[0]; b.time = 39.999999999999865;
  assert.deepEqual(rest(), ["残り時間", "80秒。作戦タイムは、今回を入れてあと4回"]);
  b.closeAt = 49; const [name, text] = rest(); assert.equal(name, "残り時間"); assert.match(text, /^9秒で、にらみ合いの決着/); assert.match(text, /撃つか手榴弾を投げると取り消し/); assert.match(text, /残りは80秒/); assert.match(text, /今回が最後/); assert.doesNotMatch(text, /あと4回/);
});

test("戦況の文: 人数・体力・兵士の位置・道具を、その人の側から言う", () => {
  const b = new Battle(), [foe] = b.alive("orange"); b.hurt(foe, 3, b.alive("blue")[0], 0, 1, "shot");
  const text = (side) => report(b, side, { no: 2, order: "attack" }).map((x) => x.join(": ")).join("\n");
  assert.match(text("blue"), /自軍5人（体力の合計15） 対 敵軍4人（体力の合計12）/); assert.match(text("blue"), /敵軍の1番が倒れた（銃）/); assert.match(text("blue"), /前の命令: 攻める/); assert.match(text("blue"), /自軍は 手榴弾3・煙幕2・土のう3/);
  assert.match(text("orange"), /自軍の1番が倒れた/); assert.doesNotMatch(text("blue"), /undefined|NaN/);
});

test("戦況の文: 区切りちょうどに倒れた兵士は、その回にだけ伝え、次の回ではくり返さない", async (t) => {
  clock(t);
  const { room, blue, orange } = await opened(true), b = room.obj.battle, step = b.step, edge = Math.round(COUNCIL.every / STEP);
  b.step = () => { step.call(b); if (b.tick === edge) Battle.prototype.hurt.call(b, b.alive("blue")[0], RULES.hp, b.alive("orange")[0], 0, 1, "shot"); };
  const fell = () => blue.last("council").lines.find(([name]) => name === `この${COUNCIL.every}秒`)[1], next = async (no) => { await tell(blue, no, "defend"); await tell(orange, no, "defend"); play(room, COUNCIL.every + 1); assert.equal(room.obj.council.no, no + 1); };
  await next(1); assert.equal(fell(), "自軍の1番が倒れた（銃）");
  await next(2); assert.equal(fell(), "だれも倒れていない");
});

/* ---------- 画面 ---------- */
test("画面: 命令を選ぶまで出せず、選ぶと読みと一緒に送る。観戦の画面は、読みを文字として出す", async (t) => {
  const { window } = new JSDOM("<body></body>"), had = globalThis.document; globalThis.document = window.document; t.after(() => { globalThis.document = had; });
  const { council } = await import("../public/council.js"), sent = [], until = performance.now() + 30000;
  const base = { type: "council", open: true, no: 1, of: 6, auto: false, told: null, mine: null, foe: false, lines: [["人数", "自軍5人"]] };
  const mine = council({ me: "blue", send: (x) => sent.push(x) }), $ = (q) => mine.el.querySelector(q); t.after(() => mine.clear());
  assert.equal(mine.el.hidden, true); mine.open(base, until); assert.equal(mine.el.hidden, false); assert.match(mine.el.textContent, /自軍5人/);
  const go = $("button[type=submit]"), buttons = [...mine.el.querySelectorAll(".council-orders button")]; assert.equal(buttons.length, Object.keys(ORDERS).length); assert.equal(go.disabled, true);
  buttons[1].click(); $("input[name=read]").value = "攻めてくる"; mine.open({ ...base, foe: true }, until); assert.equal($("input[name=read]").value, "攻めてくる", "続報が届いても、書きかけは消えない");
  const submit = () => $("form").dispatchEvent(new window.Event("submit", { cancelable: true }));
  submit(); submit(); assert.deepEqual(sent.filter((x) => !x.draft), [{ type: "council", no: 1, order: "flank", read: "攻めてくる", base: 0, by: sent[0].by, seq: 1 }], "続けて押しても1回だけ"); assert.match(sent[0].by, /^\w+$/);
  mine.open({ ...base, no: 2 }, until); assert.equal($("input[name=read]").value, ""); assert.equal(go.disabled, true);

  const host = council({ me: null }); t.after(() => host.clear());
  const given = { blue: true, orange: false }; host.open({ open: true, no: 1, of: 6, given }, until); assert.match(host.el.textContent, /考えています/);
  host.reveal({ open: false, no: 1, reveal: { blue: { order: "attack", read: "<b id=x>読み</b>", late: false }, orange: { order: "defend", read: "", late: true } } });
  assert.match(host.el.textContent, /攻める/); assert.match(host.el.textContent, /<b id=x>読み<\/b>/); assert.equal(host.el.querySelector("#x"), null); assert.match(host.el.textContent, /時間切れ/);
});

test("画面: 残り1秒になっても勝手に出さない。選んだ命令と書きかけの読みは、出す前の物として預ける", async (t) => {
  const { window } = new JSDOM("<body></body>"), had = globalThis.document; globalThis.document = window.document; t.after(() => { globalThis.document = had; });
  const { council } = await import("../public/council.js"), sent = [], until = performance.now() + 900;
  const base = { type: "council", open: true, no: 1, of: 6, auto: false, told: null, mine: null, foe: false, draft: null, lines: [] };
  const mine = council({ me: "blue", send: (x) => sent.push(x) }), $ = (q) => mine.el.querySelector(q); t.after(() => mine.clear());
  mine.open(base, until); assert.deepEqual(sent, [], "選ぶ前は、何も送らない"); assert.match(mine.el.textContent, /書きかけでも観戦の画面に出る/);
  const buttons = [...mine.el.querySelectorAll(".council-orders button")], read = $("input[name=read]"); buttons[0].click(); read.value = "端から"; read.dispatchEvent(new window.Event("input"));
  await new Promise((ok) => setTimeout(ok, 500)); // 200ミリ秒ごとの時計と、書きかけを預けるまでの間を待つ
  const { by } = sent[0]; assert.match(by, /^\w+$/);
  assert.deepEqual(sent, [{ type: "council", no: 1, order: "attack", read: "", draft: true, base: 0, by, seq: 1 }, { type: "council", no: 1, order: "attack", read: "端から", draft: true, base: 0, by, seq: 2 }]);
  buttons[2].click(); assert.equal(sent.at(-1).order, "defend", "締め切りまで選び直せる"); assert.equal($("button[type=submit]").disabled, false);

  const again = council({ me: "blue", send: () => {} }); t.after(() => again.clear()); again.open({ ...base, draft: { order: "defend", read: "端から" } }, until);
  assert.equal(again.el.querySelector("[aria-pressed=true] b").textContent, ORDERS.defend.name); assert.equal(again.el.querySelector("input[name=read]").value, "端から");
});

const page = (t) => { const { window } = new JSDOM("<body></body>"), had = globalThis.document; globalThis.document = window.document; t.after(() => { globalThis.document = had; }); return window; };
// 青の画面を1つ作る。press は命令のボタン、type は読みの欄への入力、picked はいま選んである命令
async function screenOf(t, send, window = page(t)) {
  const { council } = await import("../public/council.js"), ui = council({ me: "blue", send }), $ = (q) => ui.el.querySelector(q), read = $("input[name=read]"); t.after(() => ui.clear());
  return {
    ui, read, press: (order) => ui.el.querySelectorAll(".council-orders button")[Object.keys(ORDERS).indexOf(order)].click(),
    type: (text) => { read.value = text; read.dispatchEvent(new window.Event("input")); }, picked: () => $("[aria-pressed=true] b")?.textContent,
  };
}
const OPEN = { type: "council", open: true, no: 1, of: 6, auto: false, told: null, mine: null, foe: false, draft: null, rev: 0, by: null, seq: 0, lines: [] };

test("画面: 同じ席を2つの画面で開いても、使っていない画面が、相手の知らせをきっかけに古い命令を送り直さない", async (t) => {
  clock(t);
  const { room, blue, orange, host } = await opened(true), seats = [blue, await room.join("blue")], sent = [[], []], read = [0, 0], screens = [], window = page(t);
  for (const i of [0, 1]) screens.push(await screenOf(t, (x) => { sent[i].push(x); seats[i].say(x); }, window));
  const deliver = () => { for (const i of [0, 1]) while (read[i] < seats[i].received.length) { const m = seats[i].received[read[i]++]; if (m.type === "council") { if (m.open) screens[i].ui.open(m, performance.now() + m.left); else screens[i].ui.close(m); } } };
  const [old, live] = screens; deliver();
  old.read.value = "古い読み"; old.press("attack"); deliver(); assert.equal(live.picked(), ORDERS.attack.name, "もう一つの画面の表示もそろう");
  live.read.value = "新しい読み"; live.press("defend"); deliver(); assert.equal(old.picked(), ORDERS.defend.name); assert.equal(old.read.value, "新しい読み");
  const count = sent.map((x) => x.length); await tell(orange, 1, "defend"); deliver(); await room.join("spectator"); deliver();
  assert.deepEqual(sent.map((x) => x.length), count, "続報を受け取っただけでは送らない");
  play(room, COUNCIL.think + 1); assert.deepEqual(host.last("council").reveal.blue, { order: "defend", read: "新しい読み", late: false });
});

test("画面: つなぎ直した時は、まだ預かってもらっていない変更だけを送り直す。ほかの画面で選び直してあれば、そちらに合わせる", async (t) => {
  const sent = [], { ui, press, picked } = await screenOf(t, (x) => sent.push(x)), until = performance.now() + 30000, open = (x = {}) => ui.open({ ...OPEN, ...x }, until), again = (x) => { ui.refuse(); open(x); };
  open(); press("attack"); assert.equal(sent.length, 1); const { by, seq } = sent[0], one = { draft: { order: "attack", read: "" }, rev: 1, by, seq };
  open(one); open({ ...one, foe: true }); again(one); assert.equal(sent.length, 1, "預かってもらった物は、つなぎ直しても送らない");
  press("defend"); assert.equal(sent.length, 2); again(one); assert.equal(sent.length, 3, "届かずに切れた変更は、送り直す"); assert.deepEqual([sent[2].order, sent[2].base, sent[2].by], ["defend", 1, by]);
  press("retreat"); assert.equal(sent.length, 4); again({ draft: { order: "flank", read: "別の画面" }, rev: 5, by: "other" }); assert.equal(sent.length, 4); assert.equal(picked(), ORDERS.flank.name);
  press("attack"); assert.equal(sent.at(-1).base, 5, "見た後なら、選び直せる");
});

test("画面: 「攻める → 守る → 攻める」の最後が届かずに切れたら、1つ目への遅れた返事が来ていても、つなぎ直した後に預け直す", async (t) => {
  clock(t);
  const { room, blue, orange, host } = await opened(true); let seat = blue, online = true, at = 0;
  const { ui, press, picked } = await screenOf(t, (x) => { if (online) seat.say(x); }), kept = () => room.obj.council.drafts.blue;
  const deliver = (count = Infinity) => { for (; count > 0 && at < seat.received.length; at++) { const m = seat.received[at]; if (m.type === "council" && m.open) { ui.open(m, performance.now() + m.left); count--; } } };
  deliver(); press("attack"); press("defend"); assert.equal(kept().order, "defend"); // 返事は2つとも、まだ画面に届いていない
  online = false; press("attack"); deliver(1); assert.equal(picked(), ORDERS.attack.name); // 3つ目は届かず、1つ目への返事だけが届いて切れる
  await blue.leave(); seat = await room.join("blue"); at = 0; online = true; ui.refuse(); assert.equal(kept().order, "defend");
  deliver(); assert.equal(picked(), ORDERS.attack.name); assert.equal(kept().order, "attack", "画面に出ている命令を、預け直す");
  const { rev } = kept(); ui.refuse(); ui.open(seat.last("council"), performance.now() + 9000); assert.equal(kept().rev, rev, "預かってもらった後は、つなぎ直しても送らない");
  await tell(orange, 1, "defend"); play(room, COUNCIL.think + 1); assert.deepEqual(host.last("council").reveal.blue, { order: "attack", read: "", late: false });
});

test("画面: つなぎ直した時、送り直す物が無ければ、サーバーが預かっている物を表示する", async (t) => {
  const sent = [], { ui, read, press, picked } = await screenOf(t, (x) => sent.push(x)), until = performance.now() + 30000;
  ui.open(OPEN, until); press("attack"); const { by, seq } = sent[0];
  ui.open({ ...OPEN, draft: { order: "attack", read: "" }, rev: 1, by, seq }, until); ui.refuse(); ui.open({ ...OPEN, draft: { order: "defend", read: "預けた読み" }, rev: 2, by, seq }, until);
  assert.equal(picked(), ORDERS.defend.name); assert.equal(read.value, "預けた読み"); assert.equal(sent.length, 1);
});

test("同じ画面から届いた物でも、切れた通信から遅れて届いた古い変更では、新しい命令を上書きしない", async (t) => {
  clock(t);
  const { room, blue: old } = await opened(true), live = await room.join("blue"), draft = (seat, seq, order) => seat.say({ type: "council", no: 1, order, read: "", draft: true, base: 0, by: "same", seq });
  await draft(old, 1, "attack"); await draft(live, 3, "attack"); await draft(old, 2, "defend");
  const { order, seq, rev } = room.obj.council.drafts.blue; assert.deepEqual([order, seq, rev], ["attack", 3, 2]); assert.equal(live.last("council").seq, 3, "どの変更まで預かったかを、本人に返す");
  await draft(live, 4, "retreat"); assert.equal(room.obj.council.drafts.blue.order, "retreat");
});

/* ---------- つなぎ直しと、遅れて届いた提出 ---------- */
// 画面の印（by）と番号（seq）の付いた命令を送る。draft: true を付けると、選んだだけの物
const put = (seat, x) => seat.say({ type: "council", no: 1, order: "defend", read: "", base: 0, by: "one", seq: 1, ...x });

test("命令の受付: 出した命令にも、新旧を見分ける印を残す。おかしな印は直す", () => {
  assert.deepEqual(readOrder('{"type":"council","match":3,"no":2,"order":"attack","read":"","base":4,"by":"one","seq":5}'), { match: 3, no: 2, order: "attack", read: "", base: 4, by: "one", seq: 5 });
  assert.deepEqual(readOrder('{"type":"council","match":"3","no":2,"order":"attack","base":"4","by":"one","seq":null}'), { no: 2, order: "attack", read: "", base: 0, by: "one", seq: 0 });
});

test("切れた通信から遅れて届いた古い提出は、新しい命令を預かった後なら断る。新しい提出は受け付ける", async (t) => {
  clock(t);
  const { room, blue: old, orange, host } = await opened(true), live = await room.join("blue");
  await put(old, { draft: true, read: "右から来る" }); await put(live, { draft: true, seq: 2, order: "attack" });
  await put(old, { read: "右から来る" }); assert.equal(old.last("reply").ok, false); assert.match(old.last("reply").reason, /選び直した/); assert.equal(room.obj.council.orders.blue, null);
  const [said, state] = old.received.slice(-2); assert.equal(said.type, "reply"); assert.deepEqual([state.type, state.draft, state.seq], ["council", { order: "attack", read: "" }, 2], "断った後に、いまの命令を知らせる");
  assert.equal(live.last("reply"), undefined, "新しい通信には、古い提出の返事をしない");
  await put(live, { seq: 2, order: "attack" }); assert.equal(live.last("reply").ok, true);
  await put(old, { read: "右から来る" }); assert.match(old.last("reply").reason, /もう出して/); assert.equal(room.obj.council.orders.blue.order, "attack");
  await tell(orange, 1, "defend"); assert.deepEqual(host.last("council").reveal.blue, { order: "attack", read: "", late: false }); assert.equal(room.obj.commanders.find((c) => c.side === "blue").told, "attack");
  for (const seat of [orange, host]) assert.doesNotMatch(JSON.stringify(seat.received), /右から来る/, "消した読みは、だれにも見せない");
});

test("古い提出を断った後に時間が切れたら、最後に預かった命令を出す", async (t) => {
  clock(t);
  const { room, blue: old, host } = await opened(true), live = await room.join("blue");
  await put(live, { draft: true, seq: 2, order: "attack" }); await put(old, { read: "消した読み" }); play(room, COUNCIL.think + 1);
  assert.deepEqual(host.last("council").reveal.blue, { order: "attack", read: "", late: false });
});

test("同じ席の2つの画面: いまの命令を見ていない画面からの提出は断る。見た後なら、どちらの画面からでも出せる", async (t) => {
  clock(t);
  const { room, blue: one } = await opened(true), two = await room.join("blue");
  await put(one, { draft: true, order: "attack" }); await put(two, { draft: true, by: "two", base: 1, order: "retreat" });
  await put(one, { base: 1, order: "attack" }); assert.equal(one.last("reply").ok, false); assert.equal(room.obj.council.orders.blue, null); assert.equal(one.last("council").rev, 2);
  await put(one, { base: 2, order: "retreat" }); assert.equal(one.last("reply").ok, true); assert.deepEqual(room.obj.council.orders.blue, { order: "retreat", read: "" });
});

test("前の試合への命令は、回の番号が同じでも、次の試合に入らない", async (t) => {
  clock(t);
  const { room, blue } = await opened(true), { match } = blue.last("council"); assert.equal(match, room.obj.room.matchNo);
  await put(blue, { match: match - 1, draft: true }); assert.equal(room.obj.council.drafts.blue, null);
  await put(blue, { match: match - 1 }); assert.match(blue.last("reply").reason, /もう終わりました/); assert.equal(room.obj.council.orders.blue, null);
  await put(blue, { match }); assert.equal(blue.last("reply").ok, true);
});

// 青の画面を、部屋につなぐ。送った物は out に溜まり、up() でサーバーに届く。down() は、いまの通信に届いた物を画面に渡す。relink() で、古い通信を残したまま、つなぎ直す
async function wired(t, room, blue, window) {
  const wire = (seat) => ({ seat, out: [], at: 0 }); let link = wire(blue);
  const s = await screenOf(t, (x) => link.out.push(x), window), $ = (q) => s.ui.el.querySelector(q);
  const down = () => {
    while (link.at < link.seat.received.length) {
      const m = link.seat.received[link.at++];
      if (m.type === "council") { if (m.open) s.ui.open(m, performance.now() + m.left); else s.ui.close(m); } else if (m.type === "reply" && !m.ok) s.ui.refuse();
    }
  };
  down();
  return {
    ...s, down, up: async (l = link) => { while (l.out.length) await l.seat.say(l.out.shift()); },
    submit: () => $("form").dispatchEvent(new window.Event("submit", { cancelable: true })), locked: () => [...s.ui.el.querySelectorAll(".council-orders button"), s.read].every((x) => x.disabled),
    relink: async () => { const old = link; link = wire(await room.join("blue")); s.ui.relink(); down(); return old; }, now: () => link,
  };
}

test("画面: 提出の返事が来ないままつなぎ直した時、古い提出がいつ届いても、画面に出ている命令と、決まる命令が食い違わない", async (t) => {
  clock(t);
  const window = page(t), OLD = { order: "defend", read: "右から来る" }, NEW = { order: "attack", read: "" };
  for (const when of ["預け直しより前", "選び直しより前", "新しい提出より前", "新しい提出より後"]) {
    const { room, blue, orange, host } = await opened(true), s = await wired(t, room, blue, window), fixed = () => room.obj.council.orders.blue;
    s.type(OLD.read); s.press("defend"); await s.up(); s.down(); s.submit(); assert.equal(s.locked(), true, "返事を待つ間は変えられない");
    const old = await s.relink(); assert.equal(old.out.length, 1, "古い提出は、まだ届いていない"); assert.equal(s.now().out.length, 1, "つなぎ直したら、すぐに預け直す"); assert.equal(s.locked(), true, "預け直したと分かるまでは変えられない");
    if (when === "預け直しより前") {
      await s.up(old); await s.up(); s.down();
      assert.deepEqual(fixed(), OLD, when); assert.match(s.ui.el.textContent, /「守る」を出しました/); assert.equal(s.locked(), true); continue;
    }
    await s.up(); s.down(); assert.equal(s.locked(), false, "預け直したら、選び直せる"); assert.equal(s.picked(), ORDERS.defend.name); assert.equal(s.read.value, OLD.read);
    s.type(""); s.press("attack");
    if (when === "選び直しより前") { await s.up(old); assert.equal(old.seat.last("reply").ok, false, when); assert.equal(fixed(), null, when); }
    await s.up(); s.down(); s.submit();
    if (when === "新しい提出より前") { await s.up(old); assert.equal(old.seat.last("reply").ok, false, when); assert.equal(fixed(), null, when); }
    await s.up(); assert.equal(s.now().seat.last("reply").ok, true, when); s.down(); assert.match(s.ui.el.textContent, /「攻める」を出しました/);
    await s.up(old); assert.equal(old.seat.last("reply").ok, false, when); assert.deepEqual(fixed(), NEW, when);
    await tell(orange, 1, "defend"); assert.deepEqual(host.last("council").reveal.blue, { ...NEW, late: false }, when); assert.equal(room.obj.commanders.find((c) => c.side === "blue").told, "attack");
    for (const seat of [orange, host]) assert.doesNotMatch(JSON.stringify(seat.received), /右から来る/, when);
  }
});

test("画面: ほかの画面で選び直されていて提出を断られたら、いまの命令に合わせ、そこから出し直せる", async (t) => {
  clock(t);
  const { room, blue } = await opened(true), s = await wired(t, room, blue, page(t)), other = await room.join("blue");
  s.press("attack"); await s.up(); s.down(); await put(other, { draft: true, by: "two", base: 1, order: "retreat", read: "別の画面" });
  s.submit(); await s.up(); assert.equal(blue.last("reply").ok, false); s.down();
  assert.equal(s.picked(), ORDERS.retreat.name); assert.equal(s.read.value, "別の画面"); assert.equal(s.locked(), false);
  s.submit(); await s.up(); assert.equal(blue.last("reply").ok, true); assert.deepEqual(room.obj.council.orders.blue, { order: "retreat", read: "別の画面" });
});

test("画面: 預け直しが届かずに、もう一度切れても、預け直しをくり返す。ほかの画面で選び直してあれば、送らずに合わせる", async (t) => {
  const window = page(t), until = performance.now() + 30000;
  for (const taken of [false, true]) {
    const sent = [], { ui, press, picked } = await screenOf(t, (x) => sent.push(x), window), open = (x = {}) => ui.open({ ...OPEN, ...x }, until), shut = () => ui.el.querySelector(".council-orders button").disabled;
    open(); press("attack"); ui.el.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true })); assert.equal(sent.length, 2); const { by, seq } = sent[1];
    ui.relink(); open(); assert.equal(sent.length, 3); assert.equal(sent[2].draft, true); assert.ok(sent[2].seq > seq, "提出より新しい番号で預け直す"); assert.equal(shut(), true);
    ui.relink(); assert.equal(shut(), true);
    if (taken) { open({ draft: { order: "flank", read: "" }, rev: 5, by: "other", seq: 9 }); assert.equal(sent.length, 3); assert.equal(picked(), ORDERS.flank.name); } else {
      open(); assert.equal(sent.length, 4); assert.deepEqual(sent[3], sent[2]); assert.equal(shut(), true);
      open({ draft: { order: "attack", read: "" }, rev: 1, by, seq: sent[3].seq }); assert.equal(picked(), ORDERS.attack.name);
    }
    assert.equal(shut(), false);
  }
});

test("通信が滞り、約5秒分の入力がまとめて届いても、最後に選んだ命令・読みの削除・提出を捨てない", async (t) => {
  mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"], now: Date.UTC(2027, 0, 9) }); t.after(() => mock.timers.reset());
  const { room, blue, orange, host } = await opened(true), window = page(t), queue = [], words = "相手は右から回り込んでくると";
  const { ui, press, type } = await screenOf(t, (x) => queue.push(x), window), first = blue.last("council"); ui.open(first, performance.now() + first.left);
  press("defend"); for (let i = 1; i <= words.length; i++) { type(words.slice(0, i)); mock.timers.tick(350); } // 350ミリ秒ごとに1文字。書きかけは、300ミリ秒後に送られる
  type(""); press("attack"); ui.el.querySelector("form").dispatchEvent(new window.Event("submit", { cancelable: true }));
  assert.equal(queue.length, 18, "1秒に15個の上限を超えている"); assert.equal(queue[14].read, words); assert.equal(room.obj.council.drafts.blue, null, "まだ1つも届いていない");
  for (const x of queue) { await blue.say(x); mock.timers.tick(20); }
  assert.equal(blue.last("reply")?.ok, true, "出した命令に返事がある"); assert.deepEqual(blue.last("council").mine, { order: "attack", read: "", late: false });
  ui.open(blue.last("council"), performance.now() + 9000); assert.match(ui.el.textContent, /「攻める」を出しました/); assert.doesNotMatch(ui.el.textContent, /送っています/);
  await tell(orange, 1, "defend"); assert.deepEqual(host.last("council").reveal.blue, { order: "attack", read: "", late: false });
  assert.equal(room.obj.commanders.find((c) => c.side === "blue").told, "attack");
  for (const seat of [orange, host]) assert.doesNotMatch(JSON.stringify(seat.received), /相手は右/, "消した読みは、だれにも見せない");
});

// 同じ瞬間に count 個の書きかけを届ける。最後の1つだけが、命令も読みも違う
const flood = async (seat, count) => { for (let seq = 1; seq <= count; seq++) await seat.say({ type: "council", no: 1, order: seq < count ? "defend" : "attack", read: seq < count ? `書きかけ${seq}` : "", draft: true, base: 0, by: "one", seq }); };

test("書きかけが一度に40個届いても、最後の物を預かり、時間切れの時に出す。多すぎる分の返事は、1回にまとめる", async (t) => {
  clock(t);
  const { room, blue, orange, host } = await opened(true), count = () => councils(blue).length, before = count(), others = () => [orange, host].map((s) => councils(s).length), quiet = others();
  await flood(blue, 40); const { order, read, seq } = room.obj.council.drafts.blue; assert.deepEqual([order, read, seq], ["attack", "", 40]);
  assert.equal(count() - before, 15, "すぐに返すのは、1秒に15個まで");
  play(room, 0.1); assert.equal(count() - before, 16); const last = blue.last("council"); assert.deepEqual([last.draft, last.seq], [{ order: "attack", read: "" }, 40], "最後の変更まで預かったことが、本人に分かる");
  play(room, 1); assert.equal(count() - before, 16, "まとめた返事は1回だけ"); assert.deepEqual(others(), quiet, "相手と観戦の画面には送らない");
  play(room, COUNCIL.think); assert.equal(room.obj.council, null); assert.deepEqual(host.last("council").reveal.blue, { order: "attack", read: "", late: false });
});

test("書きかけが集中した直後でも、出した命令には必ず返事をする。受け付けない時は、理由を返し、出し直せる", async (t) => {
  clock(t);
  const { room, blue } = await opened(true); await flood(blue, 40);
  await tell(blue, 2, "flank"); assert.equal(blue.last("reply").ok, false); assert.match(blue.last("reply").reason, /もう終わりました/); assert.equal(room.obj.council.orders.blue, null);
  await tell(blue, 1, "flank", "出した読み"); assert.equal(blue.last("reply").ok, true); assert.deepEqual(room.obj.council.orders.blue, { order: "flank", read: "出した読み" });
  await tell(blue, 1, "retreat"); assert.equal(blue.last("reply").ok, false); assert.equal(room.obj.council.orders.blue.order, "flank");
});

test("書きかけが集中しても、古い画面から届いた物では上書きせず、次の刻みに、いまの命令を知らせる", async (t) => {
  clock(t);
  const { room, blue: old } = await opened(true), live = await room.join("blue");
  await live.say({ type: "council", no: 1, order: "retreat", read: "新しい読み", draft: true, base: 0, by: "live", seq: 1 }); await flood(old, 40);
  const { order, read, rev } = room.obj.council.drafts.blue; assert.deepEqual([order, read, rev], ["retreat", "新しい読み", 1]);
  const before = councils(old).length; play(room, 0.1); assert.equal(councils(old).length, before + 1); assert.deepEqual(old.last("council").draft, { order: "retreat", read: "新しい読み" });
});

test("画面: 読みを全部消したら、すぐに預け直す。打ち続けている間も、途中の文を預ける", async (t) => {
  const sent = [], { ui, press, type } = await screenOf(t, (x) => sent.push(x)); ui.open(OPEN, performance.now() + 30000);
  press("attack"); type("消したい読み"); type(""); assert.equal(sent.at(-1).read, ""); assert.equal(sent.length, 2, "消した時は、待たずに送る");
  for (let i = 1; i <= 12; i++) { type("あ".repeat(i)); await new Promise((ok) => setTimeout(ok, 50)); } // 手を止めずに、0.6秒打つ
  assert.ok(sent.length > 2, "打ち終わるのを待たない"); assert.match(sent.at(-1).read, /^あ+$/);
});
