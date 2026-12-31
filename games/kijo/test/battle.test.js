// 戦場の地形と戦闘の計算。
import test from "node:test";
import assert from "node:assert/strict";
import { BODY, Battle } from "../public/shared/battle.js";
import { Battlefield, dist } from "../public/shared/battlefield.js";
import { Commander, SKILL } from "../public/shared/commander.js";
import { DEFAULT_PLAN, PROGRAM_PLAN, SAMPLES, planFromWords } from "../public/shared/plan.js";
import { CALM, RULES, SIDES, SNIPE, STEP, WALL } from "../public/shared/rules.js";
import { onScreen } from "../public/shared/view.js";

const run = (b, seconds) => { for (let i = 0; i < seconds / STEP && !b.result; i++) b.step(); };
const fight = (seed, a, b, sa = SKILL.ai, sb = SKILL.ai) => {
  const battle = new Battle({ seed }), sides = [new Commander(battle, "blue", a, sa), new Commander(battle, "orange", b, sb)], events = [];
  while (!battle.result) { for (const c of sides) c.step(); battle.step(); events.push(...battle.takeEvents()); }
  return { battle, events };
};

test("戦場: 両軍とも、画面の中の歩ける場所から始まり、敵の所まで道がある", () => {
  const b = new Battle();
  assert.equal(b.units.length, RULES.soldiers * 2);
  for (const u of b.units) { const p = onScreen(u.x, 0, u.z); assert.ok(p.u > 0 && p.u < 1 && p.v > 0 && p.v < 1); assert.ok(b.field.ok(u.x, u.z)); }
  const [mine] = b.alive("blue"), [foe] = b.alive("orange");
  assert.ok(b.field.path(mine, foe)?.length > 0);
  assert.ok(b.field.spots.length > 20, "物陰がある");
});

test("土のう: 送られてきた両端から、端末でもサーバーと同じ升目になる", () => {
  let n = 0;
  for (const desk of ["night", "breakfast", "workshop"]) for (let i = 0; i < 40; i++) {
    const b = new Battle({ seed: i + 1, desk }), u = b.alive("blue")[i % 5], x = u.x + Math.sin(i) * 0.1, z = u.z - 0.12 - (i % 7) * 0.031, dx = Math.cos(i * 0.3) * 0.0913, dz = Math.sin(i * 0.3) * 0.0913; if (!b.order("blue", { type: "wall", ax: x - dx, az: z - dz, bx: x + dx, bz: z + dz }).ok) continue;
    const [[, , ax, az, bx, bz]] = b.snapshot().walls; n++; assert.deepEqual(new Battlefield(desk).wallCells({ x: ax, z: az }, { x: bx, z: bz }), b.field.walls[0].cells, `${desk} ${i}`);
  }
  assert.ok(n > 40, `${n}`);
});

test("土のう: 積み終わると通れない升が増え、取り除くと元に戻る。物の上には置けない", () => {
  const f = new Battlefield(), p = new Battle().alive("blue")[2], spot = f.near(p.x, p.z - 0.15, 0.2), a = { x: spot.x - 0.08, z: spot.z }, b = { x: spot.x + 0.08, z: spot.z };
  const free = () => f.walk.reduce((n, v) => n + (v ? 1 : 0), 0), before = free(), wall = f.addWall(a, b, "blue");
  assert.ok(wall);
  wall.hp = 100; f.remap(); assert.ok(free() < before, "積み終わると通れない");
  f.removeWall(wall); assert.equal(free(), before);
  assert.equal(f.wallCells({ x: 50, z: 50 }, { x: 50.1, z: 50 }), null);
});

test("同じ種なら、同じ試合になる", () => {
  const end = () => { const { battle } = fight(42, DEFAULT_PLAN, DEFAULT_PLAN); return { ...battle.result, last: battle.snapshot() }; };
  assert.deepEqual(end(), end());
});

test("移動: 行き先まで走って止まる。敵の兵士や、机の外は動かせない", () => {
  const b = new Battle(), u = b.alive("blue")[2], to = b.field.near(u.x, u.z - 0.2, 0.2);
  assert.equal(b.order("orange", { type: "move", id: u.id, ...to }).ok, false);
  assert.equal(b.order("blue", { type: "move", id: u.id, x: 9, z: 9 }).ok, false);
  assert.equal(b.order("blue", { type: "move", id: u.id, x: to.x, z: to.z }).ok, true);
  assert.equal(u.state, "move");
  run(b, 3);
  assert.ok(u.dead || dist(u, to) < 0.12);
});

test("道具: 使うと減り、なくなると断る。遠すぎる所には投げられず、減りもしない", () => {
  const b = new Battle(), u = b.alive("blue")[2], foe = b.alive("orange")[2], near = b.field.near(u.x, u.z - 0.4, 0.3);
  assert.match(b.order("blue", { type: "frag", x: foe.x, z: foe.z }).reason, /届きません/);
  assert.equal(b.team.blue.items.frag, RULES.items.frag);
  for (let i = 0; i < RULES.items.smoke; i++) assert.equal(b.order("blue", { type: "smoke", ...near }).ok, true);
  assert.match(b.order("blue", { type: "smoke", ...near }).reason, /もうありません/);
  assert.equal(b.team.blue.items.smoke, 0); assert.equal(b.team.orange.items.smoke, RULES.items.smoke);
  run(b, 2.5);
  assert.ok(b.takeEvents().some(([name]) => name === "smoke"));
});

test("手榴弾: 近くにいた兵士を、敵味方の区別なく傷つける", () => {
  const b = new Battle(), [thrower, , target] = b.alive("blue");
  assert.equal(b.order("blue", { type: "frag", x: target.x, z: target.z }).ok, true);
  run(b, 3);
  assert.ok(b.takeEvents().some(([name]) => name === "boom"));
  assert.ok(target.hp < RULES.hp || target.dead); assert.ok(thrower);
});

test("土のう: 兵士が積み上げる。長すぎる物は断る", () => {
  const b = new Battle(), u = b.alive("blue")[2], c = b.field.near(u.x, u.z - 0.12, 0.2);
  assert.match(b.order("blue", { type: "wall", ax: c.x - WALL.max, az: c.z, bx: c.x + WALL.max, bz: c.z }).reason, /長さ/);
  const out = b.order("blue", { type: "wall", ax: c.x - 0.08, az: c.z, bx: c.x + 0.08, bz: c.z });
  assert.equal(out.ok, true, out.reason);
  const [w] = b.field.walls, before = w.hp;
  run(b, 6);
  assert.ok(w.hp > before);
});

test("狙い撃ち: 輪が閉じた時は大ダメージ、早すぎれば外れ、撃った後は待つ", () => {
  const at = (held) => {
    const b = new Battle({ seed: 5 });
    b.random = () => 0.99; // ふだんの撃ち合いは全部外れる
    const foe = b.alive("orange").find((f) => b.order("blue", { type: "aim", id: f.id }).ok);
    assert.ok(foe, "始まった位置から狙える敵がいる");
    run(b, held);
    return { b, foe, out: b.order("blue", { type: "fire" }) };
  };
  const good = at(SNIPE.close + 0.1), early = at(0.15);
  assert.equal(good.out.perfect, true); assert.equal(good.foe.hp, RULES.hp - SNIPE.perfectDamage);
  assert.equal(early.out.perfect, false);
  assert.deepEqual([good.out.when, early.out.when, at(SNIPE.close + SNIPE.perfect + 0.2).out.when], [null, "early", "late"]);
  assert.match(good.b.order("blue", { type: "aim", id: good.b.alive("orange")[1].id }).reason, /あと\d+秒/);
  assert.equal(good.b.order("blue", { type: "fire" }).ok, false);
});

test("勝敗: 全滅、時間切れの人数差、体力差、引き分け", () => {
  const done = (hurt, time = RULES.timeLimit) => { const b = new Battle(); hurt(b); b.random = () => 0.99; b.time = time; b.step(); return b.result; };
  const kill = (u) => Object.assign(u, { hp: 0, dead: true });
  assert.deepEqual([done((b) => b.alive("orange").forEach(kill), 10)].map((r) => [r.winner, r.reason])[0], ["blue", "wipeout"]);
  let r = done((b) => kill(b.alive("blue")[0])); assert.deepEqual([r.winner, r.reason], ["orange", "soldiers"]);
  r = done((b) => { b.alive("blue")[0].hp = 1; }); assert.deepEqual([r.winner, r.reason], ["orange", "hp"]);
  r = done(() => {}); assert.deepEqual([r.winner, r.reason], [null, "draw"]);
  const b = new Battle(); b.time = RULES.timeLimit; b.random = () => 0.99; b.step();
  assert.equal(b.order("blue", { type: "cancel" }).ok, false, "終わった後の操作は受け付けない");
});

test("にらみ合い: 残りが少なく、だれも撃たない時だけ秒読みをして、その時の人数で決める。撃てば止まる。差が無ければ始めない", () => {
  const still = (gone, seconds, shotAt = null, event = ["shot"]) => {
    const b = new Battle(); b.stepUnit = () => {};
    for (const s of SIDES) for (const u of b.alive(s).slice(0, gone[s])) Object.assign(u, { hp: 0, dead: true });
    for (let t = 0; t < seconds && !b.result; t += STEP) { if (shotAt !== null && Math.abs(t - shotAt) < STEP / 2) b.emit(...event); b.step(); }
    return b;
  };
  let b = still({ blue: 3, orange: 4 }, 10); assert.ok(b.closeAt > 0 && !b.result); assert.equal(b.snapshot().closeAt, Math.round(b.closeAt * 1000) / 1000);
  b = still({ blue: 3, orange: 4 }, 25); assert.deepEqual([b.result.winner, b.result.reason, b.result.early], ["blue", "soldiers", true]); assert.ok(b.result.time < CALM.wait + CALM.count + 1);
  b = still({ blue: 3, orange: 4 }, 18.5, 12); assert.equal(b.result, null, "撃てば、秒読みはやり直し"); assert.equal(b.closeAt, 0);
  assert.equal(still({ blue: 3, orange: 4 }, 18.5, 12, ["throw", 1, 1, "frag"]).closeAt, 0, "手榴弾は、爆発する前の、投げた時に止める"); assert.ok(still({ blue: 3, orange: 4 }, 18.5, 12, ["throw", 1, 1, "smoke"]).closeAt > 0, "煙幕では止めない");
  assert.equal(still({ blue: 4, orange: 4 }, 30).result, null, "人数も体力も同じ間は、始めない");
  assert.equal(still({ blue: 2, orange: 3 }, 30).result, null, "まだ5人いる間は、始めない");
});

test("狙い撃ち: 押した時に相手が物の陰なら、撃たずに、1秒で狙い直せる。言葉も、その待ち時間に合わせる", () => {
  const b = new Battle(), [u] = b.alive("blue"), [foe] = b.alive("orange"), { visible } = b.field;
  b.field.visible = () => 0; b.team.blue.aim = { shooter: u, foe, from: 0, place: null }; b.time = SNIPE.close; b.takeEvents();
  const r = b.order("blue", { type: "fire" });
  assert.equal(r.ok, false); assert.match(r.reason, /物の陰/); assert.ok(r.reason.includes(`${SNIPE.again}秒`)); assert.doesNotMatch(r.reason, /すぐ/); assert.equal(b.takeEvents().length, 0, "弾は出ない");
  assert.ok(Math.abs(b.team.blue.aimReadyAt - b.time - SNIPE.again) < 1e-9); assert.equal(b.team.blue.stats.snipes, 0);
  b.field.visible = visible;
});

test("始まりの並び: 3通りあり、どの戦場でも、両軍の全員が離れて歩ける所に立つ", () => {
  for (const desk of ["night", "breakfast", "workshop"]) {
    const seen = new Set();
    for (const seed of [0, 8, 16]) {
      const b = new Battle({ seed, desk }); seen.add(JSON.stringify(b.units.map((u) => [u.x, u.z])));
      for (const u of b.units) { assert.ok(b.field.ok(u.x, u.z)); assert.ok(b.units.every((o) => o === u || dist(o, u) > BODY), `${desk} ${seed}`); }
    }
    assert.equal(seen.size, 3);
    const deep = (s) => { const z = new Battle({ seed: 8, desk }).alive(s).map((u) => u.z); return Math.abs(z[2] - (z[0] + z[4]) / 2); }; // 「真ん中が前」で、真ん中が出ている長さ
    for (const s of SIDES) assert.ok(deep(s) > 0.09, `${desk} ${s} ${deep(s)}`);
  }
});

test("AI どうし・練習プログラムどうしが、どの作戦でも時間内に終わり、作戦の道具を使う", () => {
  const [rush, hold, flank] = SAMPLES.map((s) => planFromWords(s.text));
  for (const [i, [a, b]] of [[rush, hold], [hold, flank], [flank, rush], [DEFAULT_PLAN, DEFAULT_PLAN]].entries()) {
    const { battle, events } = fight(i + 1, a, b);
    assert.ok(battle.result.time <= RULES.timeLimit + STEP * 2);
    assert.ok(events.some(([name]) => name === "throw" || name === "wall"));
    for (const s of SIDES) for (const n of Object.values(battle.team[s].items)) assert.ok(n >= 0);
  }
  assert.ok(fight(9, PROGRAM_PLAN, PROGRAM_PLAN, SKILL.program, SKILL.program).battle.result);
});

test("練習プログラムは、最初の15秒は手榴弾を投げない。AI の側は投げられる", () => {
  const plan = { ...DEFAULT_PLAN, rules: [{ when: "start", value: 0, do: "frag", times: 3 }] };
  const first = (skill) => {
    const battle = new Battle({ seed: 3 }), c = new Commander(battle, "blue", plan, skill), foe = battle.alive("orange")[0];
    Object.assign(foe, battle.field.near(battle.alive("blue")[0].x, battle.alive("blue")[0].z - 0.4, 0.3)); foe.home = { x: foe.x, z: foe.z }; battle.random = () => 0.99;
    while (!battle.result && !battle.team.blue.used.frag) { c.runRules(); battle.step(); }
    return battle.time;
  };
  assert.ok(first(SKILL.program) >= 15); assert.ok(first(SKILL.ai) < 5);
});

test("倒れた記録: 倒れた人数だけ残り、倒した数・一番の働きと合う。味方の手榴弾は、倒した数に入れない", () => {
  for (const seed of [1, 2, 3]) {
    const { battle } = fight(seed, DEFAULT_PLAN, DEFAULT_PLAN), { falls, result } = battle, best = battle.best();
    for (const s of SIDES) {
      assert.equal(falls.filter((f) => f.side === s).length, RULES.soldiers - result.left[s]);
      assert.equal(falls.filter((f) => !f.own && f.by.side === s).length, battle.team[s].stats.kills);
      assert.equal(battle.units.filter((u) => u.side === s).reduce((n, u) => n + u.kills, 0), battle.team[s].stats.kills);
    }
    for (const f of falls) { assert.ok(["frag", "snipe", "shot"].includes(f.cause)); assert.ok(f.number >= 1 && f.number <= RULES.soldiers); assert.ok(f.t > 0 && f.t <= result.time + 0.1); }
    assert.equal(best.kills, Math.max(...battle.units.map((u) => u.kills)));
  }
  const b = new Battle(), [thrower, , target] = b.alive("blue");
  b.hurt(target, 3, thrower, 0, 1, "frag");
  assert.deepEqual([b.falls[0].own, b.falls[0].number, b.falls[0].by, b.best()], [true, 3, { side: "blue", number: 1 }, null]);
});

test("生きている兵士どうしは、試合を通して体が重ならない", () => {
  const [rush, , flank] = SAMPLES.map((s) => planFromWords(s.text));
  for (const [seed, a, b] of [[1, DEFAULT_PLAN, DEFAULT_PLAN], [2, rush, flank], [3, rush, rush]]) {
    const battle = new Battle({ seed }), sides = [new Commander(battle, "blue", a, SKILL.ai), new Commander(battle, "orange", b, SKILL.ai)];
    let low = 9;
    while (!battle.result) {
      for (const c of sides) c.step(); battle.step();
      const live = battle.units.filter((u) => !u.dead);
      for (const [i, u] of live.entries()) for (const v of live.slice(i + 1)) low = Math.min(low, dist(u, v));
    }
    assert.ok(low >= BODY - 1e-6, `一番近い時 ${low.toFixed(4)}`);
  }
});

test("すれ違い: 向かい合って走る2人は、よけて、それぞれの行き先に着く", () => {
  const b = new Battle(), [u, v] = b.alive("blue"), left = b.field.near(-0.3, -0.45, 0.2), right = b.field.near(0.3, -0.45, 0.2);
  for (const w of b.units) if (w !== u && w !== v) Object.assign(w, { dead: w.side === "blue" }); // ほかの味方は退場
  b.random = () => 0.99;
  Object.assign(u, left, { home: { ...left } }); Object.assign(v, right, { home: { ...right } });
  b.order("blue", { type: "move", id: u.id, ...right }); b.order("blue", { type: "move", id: v.id, ...left });
  run(b, 5);
  assert.ok(dist(u, right) < 0.15 && dist(v, left) < 0.15, `${dist(u, right)} ${dist(v, left)}`);
});

test("AI: 敵と出くわしたら、走り抜けずに止まって撃ち合う。敵どうしは、銃が重ならない間をあける", () => {
  let near = 0, run = 0, closest = 9;
  for (let seed = 1; seed <= 6; seed++) {
    const b = new Battle({ seed }), minds = SIDES.map((s, i) => new Commander(b, s, planFromWords(SAMPLES[(seed + i) % SAMPLES.length].text), SKILL.ai));
    while (!b.result) {
      minds.forEach((m) => m.step()); b.step();
      const pairs = b.alive("blue").flatMap((u) => b.alive("orange").map((f) => [u, f])), met = pairs.filter(([u, f]) => dist(u, f) < 0.25 && b.field.visible(u.x, u.z, "kneel", f) > 0.3);
      closest = Math.min(closest, ...pairs.map(([u, f]) => dist(u, f)));
      if (met.length) { near++; if (met.some((p) => p.some((u) => u.state === "move"))) run++; }
    }
  }
  assert.ok(near > 200, `近くで向き合った回数 ${near}`); assert.ok(run / near < 0.35, `走っていた割合 ${run / near}`); assert.ok(closest > 0.1, `一番近い距離 ${closest}`);
});

test("移動: 敵の体に近すぎる所は、少し離れた所に直して着く。走ったまま止まらなくならない", () => {
  const b = new Battle(), [me] = b.alive("blue"), [foe] = b.alive("orange"), near = { x: foe.x + 0.08, z: foe.z };
  Object.assign(me, { x: foe.x + 0.4, z: foe.z }); me.home = { x: me.x, z: me.z };
  b.stepFight = () => {}; // 撃ち合いで倒れないよう、動きだけを見る
  assert.ok(b.order("blue", { type: "move", id: me.id, ...near }).ok); assert.ok(dist(me.home, foe) >= 0.13);
  for (let i = 0; i < 60; i++) b.step();
  assert.equal(me.state, "hold"); assert.ok(dist(me, me.home) < 0.02, `行き先からのずれ ${dist(me, me.home)}`);
});

test("狙い撃ち: 狙えない訳を、動いている時・煙幕の時・物陰の時で言い分ける", () => {
  const b = new Battle(), foe = b.alive("orange")[2], mine = b.alive("blue"), why = () => b.order("blue", { type: "aim", id: foe.id }).reason;
  for (const u of mine) u.state = "move"; assert.match(why(), /動いています/);
  for (const u of mine) u.state = "hold"; assert.ok(b.order("blue", { type: "aim", id: foe.id }).ok); b.endAim("blue");
  b.smoked = () => true; assert.match(why(), /煙幕/);
  b.peekAt = () => null; assert.match(why(), /物の陰/);
});

test("作戦: 右から・左からは、その側の端を通って回り込む。動かずに守る側は、自分の側に残る", () => {
  for (const [route, sign] of [["right", 1], ["left", -1]]) for (const side of SIDES) {
    const b = new Battle({ seed: 4 }), plan = { ...DEFAULT_PLAN, stance: "attack", formation: "flank", route, rules: [] }, c = new Commander(b, side, plan); let edge = 0;
    b.random = () => 0.99; b.hurt = () => {};
    while (b.time < 20) { c.step(); b.step(); for (const u of b.alive(side)) if (u.z < -0.95 && u.z > -1.4) edge = Math.max(edge, u.x * sign); }
    assert.ok(edge > 0.42, `${side} ${route} ${edge}`);
  }
  const b = new Battle({ seed: 4 }), c = new Commander(b, "blue", { ...DEFAULT_PLAN, stance: "camp", rules: [] });
  b.random = () => 0.99; b.hurt = () => {};
  while (b.time < 5) { c.step(); b.step(); for (const u of b.alive("blue")) assert.ok(u.z > -1.05, `前へ出ない ${u.z}`); }
});

test("一番の働き: 倒した数が同じなら、勝った側、生き残った方、先に倒した方の順", () => {
  const b = new Battle(), [b1, b2, b3] = b.alive("blue"), [o1, o2, o3, o4] = b.alive("orange"), best = (winner) => { b.result = { winner }; return b.best(); };
  b.hurt(b3, 3, o1, 0, 1, "shot"); b.time = 5; b.hurt(o2, 3, b1, 0, 1, "shot"); b.time = 9; b.hurt(o3, 3, b2, 0, 1, "shot");
  assert.deepEqual(best("blue"), { side: "blue", number: 1, kills: 1 }); assert.equal(best("orange").side, "orange");
  b.hurt(b1, 3, o4, 0, 1, "shot"); assert.deepEqual(best("blue"), { side: "blue", number: 2, kills: 1 }, "生き残った方");
});

test("AI: だれも倒れない時間が続くと攻めを強め、だれかが倒れると元に戻る。守りの作戦には弱く効く", () => {
  const b = new Battle(), of = (stance, skill) => new Commander(b, "blue", { ...DEFAULT_PLAN, stance }, skill), attack = of("attack"), defend = of("defend"), [from, full] = SKILL.ai.push;
  b.time = from; assert.equal(attack.push, 0);
  b.time = (from + full) / 2; assert.ok(attack.push > 0 && attack.push < 1);
  b.time = full + 1; assert.equal(attack.push, 1); assert.ok(defend.push > 0 && defend.push < 1);
  b.hurt(b.alive("orange")[0], 3, b.alive("blue")[0], 0, 1, "shot"); assert.equal(attack.push, 0);
});

test("AI: 「1つ残す」と書かれた道具は、ほかの決まりで使った分も数えて残す", () => {
  const plan = planFromWords("撃たれたら手榴弾を1つ投げる。敵が近づいたら手榴弾を1つ残して投げる。");
  let used = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const b = new Battle({ seed }), sides = [new Commander(b, "blue", plan), new Commander(b, "orange", DEFAULT_PLAN)], rule = plan.rules.findIndex((r) => r.keep);
    while (!b.result) { const had = b.team.blue.items.frag, from = sides[0].log.length; for (const c of sides) c.step(); if (sides[0].log.slice(from).some((l) => l.rule === rule)) { used++; assert.ok(had > 1, "残り1つの時は、残すと書いた決まりでは投げない"); } b.step(); }
  }
  assert.ok(used > 0);
});

test("AI: 作戦に無い道具は使わず、動いた条件と時刻を残す", () => {
  const plan = { ...DEFAULT_PLAN, rules: [{ when: "start", value: 0, do: "wall", times: 1 }] }, battle = new Battle({ seed: 3 }), c = new Commander(battle, "blue", plan, SKILL.ai);
  while (!battle.result) { c.step(); battle.step(); }
  assert.deepEqual(battle.team.blue.used, { frag: 0, smoke: 0, wall: 1 });
  assert.equal(c.log[0].rule, 0); assert.ok(c.log[0].at < 10);
});
