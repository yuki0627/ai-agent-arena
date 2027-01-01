// 仕掛け「ピンセットの救助」: 使わない時は何も変わらないこと、戻す時と場所、1人が2回倒れた時の集計と実況。
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { makeRoom, makeServer } from "./helpers.js";
import { countAfter } from "../public/shared/answer.js";
import { BODY, Battle } from "../public/shared/battle.js";
import { dist } from "../public/shared/battlefield.js";
import { Commander, SKILL } from "../public/shared/commander.js";
import { DESKS } from "../public/shared/desks.js";
import { DEFAULT_PLAN, SAMPLES, planFromWords } from "../public/shared/plan.js";
import { detailsOf, review } from "../public/shared/review.js";
import { LINE, RESCUE, RULES, SIDES, STEP, other } from "../public/shared/rules.js";
import { TRICKS } from "../public/tricks.js";
import { Commentator } from "../src/commentary.js";

const PLANS = [DEFAULT_PLAN, ...SAMPLES.map((s) => planFromWords(s.text))];
// 1試合を最後まで進める。each は、1刻みごとに { battle, events } を受け取る
const fight = (seed, options, each = () => {}) => {
  const battle = new Battle({ seed, ...options }), sides = [new Commander(battle, "blue", PLANS[seed % 4], SKILL.ai), new Commander(battle, "orange", PLANS[(seed >> 2) % 4], SKILL.ai)];
  while (!battle.result) { for (const c of sides) c.step(); battle.step(); each({ battle, events: battle.takeEvents() }); }
  return battle;
};
// 撃ち合わない試合。倒す相手と時刻を、自分で決める
const still = (options) => { const b = new Battle({ rescue: true, ...options }); b.stepUnit = () => {}; return b; };
const kill = (b, side, n = 1) => { const by = b.alive(other(side))[0]; for (const u of b.alive(side).slice(0, n)) b.hurt(u, 9, by, 0, 1, "shot"); };
const run = (b, seconds) => { const all = []; for (let i = 0; i < Math.round(seconds / STEP) && !b.result; i++) { b.step(); all.push(...b.takeEvents()); } return all; };

test("オフの時は、乱数の順番も、出来事も、届く場面も、仕掛けが無い時と同じ。オンでも、始まるまでは同じ", () => {
  for (let seed = 1; seed <= 8; seed++) {
    const tape = (options) => { const rows = []; const b = fight(seed, options, ({ battle, events }) => rows.push(JSON.stringify([events, battle.snapshot()]))); return { rows, end: b.random(), b }; };
    const none = tape({}), off = tape({ rescue: false }), on = tape({ rescue: true });
    assert.deepEqual(off.rows, none.rows); assert.equal(off.end, none.end);
    assert.doesNotMatch(off.rows.join(), /rescue|"back"/); assert.equal(off.b.rescued, null);
    const from = on.rows.findIndex((r) => r.includes('"rescue"'));
    assert.deepEqual(on.rows.slice(0, from < 0 ? undefined : from), none.rows.slice(0, from < 0 ? undefined : from));
  }
  const [trick] = TRICKS.filter((t) => t.id === "rescue"); assert.equal(trick.rule, true); assert.equal(trick.on, true, "本採用なので、最初からオン");
});

test("部屋: 仕掛けを何も選ばなければ、救助は最初からオン。オフにした部屋と、勝ち抜きの部屋では入らない", async (t) => {
  mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.UTC(2027, 0, 9) }); t.after(() => mock.timers.reset());
  const program = { kind: "program" };
  for (const [name, more, on] of [["何も選ばない", {}, true], ["オフ", { tricks: { rescue: false } }, false], ["勝ち抜き", { orange: { kind: "program", rival: 0 } }, false]]) {
    const room = await makeRoom(makeServer(), { blue: program, orange: program, ...more }); await room.join("spectator"); await room.post("spectator", "start"); assert.equal(!!room.obj.battle.canRescue, on, name);
  }
});

test("2人の差がつくと始まり、4秒後に体力2で1人戻る。両軍合わせて1回だけ", () => {
  const b = still(); run(b, 1); kill(b, "blue"); assert.deepEqual(run(b, 5).filter(([n]) => n === "rescue"), [], "1人の差では始まらない");
  kill(b, "blue"); const first = b.falls[0].number, begun = run(b, RESCUE.delay - STEP);
  assert.deepEqual(begun.filter(([n]) => n === "rescue" || n === "back"), [["rescue", b.rescue.unit.id]]); assert.equal(b.rescue.unit.number, first, "一番長く倒れている兵士"); assert.equal(b.alive("blue").length, 3);
  const [id, from, x, z] = b.snapshot().rescue; assert.equal(id, b.rescue.unit.id); assert.ok(Math.abs(b.time - from - RESCUE.delay) < 0.2);
  assert.ok(run(b, 0.15).some(([n, who]) => n === "back" && who === id));
  const u = b.units.find((v) => v.id === id); assert.equal(u.dead, false); assert.equal(u.hp, RESCUE.hp); assert.ok(dist(u, { x, z }) < 0.02); assert.equal(b.alive("blue").length, 4);
  assert.deepEqual(b.rescued, { t: Math.round(b.rescued.t * 10) / 10, side: "blue", number: first });
  run(b, RESCUE.leave + 0.2); assert.equal(b.snapshot().rescue, undefined, "去った後は、場面に付けない");
  kill(b, "blue", 2); kill(b, "orange", 4); assert.deepEqual(run(b, 8).filter(([n]) => n === "rescue" || n === "back"), []);
});

test("途中で差が縮んでも助ける。全滅と時間切れは待たない。間に合わない時は始めない", () => {
  const near = still(); run(near, 1); kill(near, "orange", 2); run(near, 2); kill(near, "blue", 1); assert.ok(run(near, 3).some(([n]) => n === "back"));
  const out = still(); run(out, 1); kill(out, "blue", 2); run(out, 2); kill(out, "blue", 3); run(out, 1);
  assert.equal(out.result.reason, "wipeout"); assert.equal(out.result.winner, "orange"); assert.equal(out.rescued, null); assert.equal(out.snapshot().rescue, undefined, "決着の場面には付けない");
  const all = still(); run(all, 1); kill(all, "blue", 5); assert.ok(!run(all, 1).some(([n]) => n === "rescue")); assert.equal(all.result.reason, "wipeout");
  const late = still(); late.time = RULES.timeLimit - RESCUE.delay + 0.5; late.quietFrom = late.time; kill(late, "blue", 2); assert.ok(!run(late, 9).some(([n]) => n === "rescue")); assert.equal(late.result.reason, "soldiers");
});

test("本物の試合: 自軍側の空いた所に戻り、2回倒れても、倒した数・残った人数・答え合わせの数が合う", () => {
  let backs = 0, twice = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const b = fight(seed, { rescue: true, desk: Object.keys(DESKS)[seed % 3] }, ({ battle, events }) => {
      for (const [name, id] of events) if (name === "back") {
        backs++; const u = battle.units.find((v) => v.id === id), { to } = battle.rescue;
        assert.ok(battle.field.ok(to.x, to.z), "物や土のうの上ではない"); assert.ok(u.side === "blue" ? to.z > LINE.blue - 0.25 : to.z < LINE.orange + 0.25, "自軍側");
        for (const o of battle.units) if (o !== u && !o.dead) assert.ok(dist(o, to) >= BODY - 0.012, "ほかの兵士に重ならない");
      }
    });
    const left = Object.fromEntries(SIDES.map((s) => [s, b.alive(s).length]));
    for (const s of SIDES) {
      const falls = b.falls.filter((f) => f.side === s), extra = b.rescued?.side === s ? 1 : 0, own = falls.filter((f) => f.own).length;
      assert.equal(falls.length, RULES.soldiers - left[s] + extra); assert.equal(b.result.left[s], left[s]); assert.equal(b.team[other(s)].stats.kills, falls.length - own);
      assert.equal(countAfter([{ do: "frag", at: 0 }, { do: "push", at: 0 }], falls.map((f) => ({ ...f, t: 1 })), other(s)).reduce((x, y) => x + y, 0), falls.length - own);
      const seen = falls.map((f) => f.number); if (new Set(seen).size < seen.length) { twice++; assert.equal(seen.filter((n) => n === b.rescued.number).length, 2); }
    }
    const last = { ...b.result, falls: b.falls, best: b.best(), ...(b.rescued && { rescue: b.rescued }), sides: Object.fromEntries(SIDES.map((s) => [s, { used: b.team[s].used }])) };
    if (last.best) assert.equal(last.best.kills, b.falls.filter((f) => !f.own && f.by?.side === last.best.side && f.by.number === last.best.number).length);
    for (const s of SIDES) { const { text } = review(last, s, "human"); assert.ok([...text].length <= 40, text); assert.doesNotMatch(text, /undefined|NaN|-\d|5人のうち[6-9]/); }
  }
  assert.ok(backs > 30, `${backs}回`); assert.ok(twice > 5, `${twice}回`);
});

test("勝敗を分けたこと: 戻った1人を足して、人数を数える", () => {
  const down = (side, t, number, by = 2) => ({ t, side, number, by: { side: other(side), number: by }, cause: "shot", covered: false, moving: false, own: false, flanked: false });
  const used = { frag: 3, smoke: 2, wall: 3 }, of = (falls, more) => review({ winner: "orange", reason: "wipeout", left: {}, hp: {}, sides: { blue: { used }, orange: { used } }, falls, ...more }, "blue", "human").text;
  const falls = [down("blue", 5, 1), down("blue", 9, 2), down("orange", 16, 1), down("orange", 20, 3), down("blue", 26, 1), down("blue", 31, 3)], rescue = { t: 13, side: "blue", number: 1 };
  assert.equal(of(falls, { rescue }), "31秒、橙2番の銃撃で3対2に逆転", "青が5人から2人減り、1人戻って4対3とした後");
  assert.doesNotMatch(of(falls), /逆転/, "救助が無ければ、並んだだけ");
  const six = [1, 2, 3, 4, 5, 1].map((n, i) => down("blue", 5 + i * 5, n, 1 + (i % 5)));
  assert.equal(of(six, { rescue: { t: 14, side: "blue", number: 1 } }), "倒れた6回とも、物の陰に入らずに撃たれた");
  // 5人の軍が「6人」と読めないように、2回倒れた兵士がいる時は、人数でなく回数で言う。同じ事実を2回言わない
  const last = { winner: "orange", reason: "wipeout", left: {}, hp: {}, sides: { blue: { used }, orange: { used } }, falls: six.map((f, i) => ({ ...f, ...(i < 3 && { cause: "frag", t: f.t + i }) })), rescue: { t: 14, side: "blue", number: 1 } };
  for (const falls of [six, last.falls]) { const main = review({ ...last, falls }, "blue", "human").text, more = detailsOf({ ...last, falls }, "blue"); assert.match(main, /^倒れた6回/); assert.ok(!more.some((x) => /^倒れた/.test(x)), [main, ...more].join(" ／ ")); }
  assert.equal(review(last, "orange", "human").text, "手榴弾で3回倒した");
  const early = { ...last, falls: [down("orange", 1, 1), down("orange", 2, 2), ...falls.filter((f) => f.side === "blue").slice(0, 2), ...[1, 3, 4, 5].map((n, i) => ({ ...down("blue", 40 + i, n, 1 + i), cause: "snipe" }))] };
  const told = [review(early, "blue", "human").text, ...detailsOf(early, "blue")]; assert.match(told.join(" ／ "), /倒れた6回のうち4回は、狙い撃ちで倒れた/); assert.doesNotMatch(told.join(" ／ "), /6人/);
});

test("実況: 救助と復帰を読む。1人戻った後は、また残りひとりになった時にも読む", () => {
  const units = SIDES.flatMap((side, k) => Array.from({ length: 5 }, (_, i) => ({ id: k * 10 + i + 1, side, number: i + 1, dead: false })));
  const b = { time: 0, result: null, units, alive: (s) => units.filter((u) => !u.dead && u.side === s) }, c = new Commentator(1), see = (t, ...events) => { b.time = t; return c.watch(b, events)?.lines[0].id.split("-").slice(1, 3).join(" ") ?? null; };
  const fall = (id) => { units.find((u) => u.id === id).dead = true; return ["die", id, 0, 0]; };
  see(0); see(10, fall(1), fall(2), fall(3)); assert.equal(see(20, ["rescue", 1]), "rescue blue");
  assert.equal(see(30, fall(4)), "last blue"); units[0].dead = false; assert.equal(see(40, ["back", 1]), "back blue"); assert.equal(see(50, fall(1)), "last blue");
  assert.equal(new Commentator(1).last.blue, undefined);
});

test("部屋: 設定がオンの時だけ試合に渡り、記録に残る", async (t) => {
  mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.UTC(2027, 0, 9) }); t.after(() => mock.timers.reset());
  const program = { kind: "program" }, end = async (tricks) => {
    const room = await makeRoom(makeServer(), { blue: program, orange: program, tricks }), host = await room.join("spectator");
    let rescues = 0;
    for (let no = 0; no < 4 && !rescues; no++) {
      await room.post("spectator", no ? "rematch" : "start"); assert.equal(!!room.obj.battle.canRescue, !!tricks.rescue);
      for (let i = 0; i < 2000 && room.obj.battle; i++) mock.timers.tick(100);
      const { last } = host.last("state").view; if (last.rescue) { rescues++; assert.ok(SIDES.includes(last.rescue.side) && last.rescue.number >= 1); }
    }
    return { rescues, rows: host.received.filter((m) => m.type === "frame" && m.rescue).length };
  };
  const on = await end({ rescue: true }), off = await end({ rescue: false });
  assert.ok(on.rescues && on.rows > 20); assert.deepEqual(off, { rescues: 0, rows: 0 });
});
