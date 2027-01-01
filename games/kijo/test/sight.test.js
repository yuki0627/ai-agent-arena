// 撃てる敵の印。いま押せば狙える敵（サーバーが数える）と、引っぱった先から撃てる敵（画面が、サーバーと同じ計算で見込む）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { markOf } from "../public/labels.js";
import { Battle } from "../public/shared/battle.js";
import { dist } from "../public/shared/battlefield.js";
import { Commander } from "../public/shared/commander.js";
import { DEFAULT_PLAN } from "../public/shared/plan.js";
import { SIDES, SMOKE, SNIPE, other } from "../public/shared/rules.js";
import { targets } from "../public/shared/sight.js";

test("いま押せば狙える敵の知らせは、サーバーが受け付ける敵と、1人も食い違わない", () => {
  let yes = 0, no = 0;
  for (const seed of [1, 2, 3]) {
    const b = new Battle({ seed }), sides = SIDES.map((s) => new Commander(b, s, DEFAULT_PLAN));
    while (!b.result) {
      for (const c of sides) c.step(); b.step();
      if (b.result || b.tick % 10) continue;
      for (const side of SIDES) {
        const { can } = b.aimOf(side), ready = b.time >= b.team[side].aimReadyAt;
        for (const foe of b.alive(other(side))) { const ok = ready && !!b.pickShooter(side, foe); assert.equal(can.includes(foe.id), ok); if (ok) yes++; else no++; }
      }
    }
    for (const side of SIDES) assert.deepEqual(b.aimOf(side).can, [], "決着の後は、知らせない");
  }
  assert.ok(yes > 100 && no > 100, `狙える ${yes} 狙えない ${no}`);
});

test("狙い撃ちの待ち時間の間は、狙える敵を知らせない", () => {
  const b = new Battle({ seed: 1 }); b.peekAt = () => ({ x: 0, z: 0, post: "kneel", seen: 1 });
  assert.equal(b.aimOf("blue").can.length, 5); b.team.blue.aimReadyAt = SNIPE.cooldown; assert.deepEqual(b.aimOf("blue").can, []);
});

test("引っぱった先から撃てる敵の見込みは、そこに着いた兵士が撃ち合いで使う計算と同じ", () => {
  const b = new Battle({ seed: 5 }), [me] = b.alive("blue"), foes = b.alive("orange"); let yes = 0, no = 0;
  for (const f of foes) f.post = "kneel";
  for (const spot of b.field.spots) {
    const hits = targets(b.field, b.smokes, spot, foes); me.home = { x: spot.x, z: spot.z };
    for (const f of foes) { const ok = !!b.peekAt(me, f) && !b.smoked(me.home, f); assert.equal(hits.has(f.id), ok); if (ok) yes++; else no++; }
  }
  assert.ok(yes > 20 && no > 20, `撃てる ${yes} 撃てない ${no}`);
});

test("引っぱった先の見込みは、隠れている敵が顔を出した時の姿で見る。煙の向こうの敵には付けない", () => {
  const b = new Battle({ seed: 5 }), foes = b.alive("orange"), count = () => b.field.spots.map((s) => [...targets(b.field, b.smokes, s, foes)].join());
  for (const f of foes) f.post = "kneel"; const up = count(); for (const f of foes) f.post = "duck"; assert.deepEqual(count(), up);
  const spot = b.field.spots.find((s) => foes.some((f) => targets(b.field, [], s, foes).has(f.id) && dist(s, f) > 0.4)), foe = foes.find((f) => targets(b.field, [], spot, foes).has(f.id) && dist(spot, f) > 0.4);
  assert.ok(!targets(b.field, [{ x: (spot.x + foe.x) / 2, z: (spot.z + foe.z) / 2, t: 1 }], spot, foes).has(foe.id));
});

test("引っぱった先の見込みは、サーバーから届いた煙で数える。煙が晴れたら、画面の煙の粒が残っていても、その場で印が付く", async () => {
  const { Control } = await import("../public/control.js"), b = new Battle({ seed: 5 }), [me] = b.alive("blue"), foes = b.alive("orange"); for (const f of foes) f.post = "kneel";
  const spot = b.field.spots.find((s) => foes.some((f) => dist(s, f) > 0.4 && targets(b.field, [], s, foes).has(f.id))), foe = foes.find((f) => dist(spot, f) > 0.4 && targets(b.field, [], spot, foes).has(f.id));
  const cloud = { x: (spot.x + foe.x) / 2, z: (spot.z + foe.z) / 2, t: 0 }; b.smokes = [cloud];
  const stage = { me: "blue", field: b.field, goals: new Map(), ground: () => spot, list: (s) => (s === "blue" ? [me] : foes), fx: { em: [{ ...cloud }] } };
  const drag = Object.assign(Object.create(Control.prototype), { stage, drag: { unit: me } }), marked = () => { stage.last = b.snapshot(); return drag.preview(0, 0).hits.has(foe.id); };
  assert.equal(marked(), false, "煙の間は、付かない");
  cloud.t = SMOKE.seconds - 0.2; assert.equal(marked(), false, "消える直前も、付かない");
  cloud.t = SMOKE.seconds + 0.01; b.smokes = b.smokes.filter((s) => s.t < SMOKE.seconds); stage.fx.em[0].t = cloud.t; assert.equal(marked(), true, "サーバーでは晴れたのに、付かない");
});

test("敵の印は、狙える時・引っぱっている時・どちらでもない時で変わる。引っぱっている間は、行き先から撃てるかだけを見せる", () => {
  const aim = { foe: 0, can: [6, 7] }, guide = { kind: "move", to: { x: 0, z: 0 }, hits: new Set([7]) };
  assert.equal(markOf(6, { aim }), "aim"); assert.equal(markOf(8, { aim }), null); assert.equal(markOf(6, {}), null, "観戦の画面には、狙い撃ちの知らせが届かない");
  assert.equal(markOf(7, { aim, guide }), "hit"); assert.equal(markOf(6, { aim, guide }), "out"); assert.equal(markOf(6, { aim, guide: { kind: "move", to: null } }), "aim", "行き先が無い所を指している間");
  assert.equal(markOf(6, { aim: { foe: 8, can: [6, 8] } }), null, "狙っている間は、輪だけを見せる"); assert.equal(markOf(6, { aim: { foe: 8, can: [6] }, lost: true }), "aim", "隠れられたら、狙い直せる敵を見せる");
});
