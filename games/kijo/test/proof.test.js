// 自分の指示が効いた印（public/proof.js）。いつ出すかと、出しすぎないこと
import assert from "node:assert/strict";
import { test } from "node:test";
import { Proof, angleOf, guarded } from "../public/proof.js";

const field = { covered: (x, z, f) => f.x > 0 }; // 右にいる敵からは、物が守ってくれる
const man = (id, x, z, st = "hold") => ({ id, x, z, st, to: { x, z }, dead: 0 }), right = [man(11, 1, -2), man(12, 1, -2), man(13, 1, -2)], left = [man(14, -1, -2), man(15, -1, -2)];
// 兵士 id を (0,-1) へ動かし、着くまでの場面を流す
function go(p, u, t, foes = right, order = true) {
  if (order) p.order(u.id, t);
  const units = new Map([[u.id, u]]), goals = new Map([[u.id, { x: 0, z: -1 }]]);
  u.st = "move"; const a = p.frame(t + 0.2, units, foes, goals, field);
  Object.assign(u, { st: "hold", x: 0, z: -1, to: { x: 0, z: -1 } }); return [...a, ...p.frame(t + 0.6, units, foes, new Map(), field)];
}

test("「隠れた」は、自分が動かした兵士が、敵の多くから守られる所に着いた時だけ", () => {
  assert.equal(go(new Proof(), man(1, 0, -0.5), 1).length, 1);
  assert.equal(go(new Proof(), man(1, 0, -0.5), 1, right, false).length, 0, "自分の指示ではない動き");
  assert.equal(go(new Proof(), man(1, 0, -0.5), 1, [...right, ...left]).length, 0, "5人のうち3人からしか守られない");
  const p = new Proof(), u = man(1, 0, -0.5); go(p, u, 1); assert.equal(go(p, u, 9, right, false).length, 0, "着いた後に、指示なしで動いた");
});

test("「防いだ」は、動かした兵士のすぐ前の物に、敵の弾が当たった時だけ", () => {
  const p = new Proof(), u = man(1, 0, -0.5), foe = { x: 0, z: -2 }; go(p, u, 1);
  assert.equal(p.block(5, foe, { x: 0, z: -1.05 }, [u]), u); assert.equal(p.block(7, foe, { x: 0, z: -1.05 }, [u]), null, "同じ兵士には、続けて出さない");
  assert.equal(guarded(foe, { x: 0, z: -1.6 }, [u]), null, "兵士から遠い物"); assert.equal(guarded(foe, { x: 0, z: -0.95 }, [u]), null, "兵士を通り過ぎた弾"); assert.equal(guarded(foe, { x: 0.12, z: -1.05 }, [u]), null, "横へそれた弾");
  assert.equal(new Proof().block(5, foe, { x: 0, z: -1.05 }, [u]), null, "動かしていない兵士");
});

test("敵の向きから、横と後ろを見分ける。動かした兵士の一発だけ、一言を付ける", () => {
  const by = { id: 1, x: 0, z: -1 }, foe = (yaw) => ({ x: 0, z: -2, yaw }); // yaw 0 は手前（+z）向き
  assert.equal(angleOf(by, foe(0)), null); assert.equal(angleOf(by, foe(Math.PI / 2)), "横"); assert.equal(angleOf(by, foe(-Math.PI)), "後ろ");
  const p = new Proof(); assert.equal(p.kill(5, by, foe(Math.PI)), null); go(p, man(1, 0, -0.5), 1);
  assert.equal(p.kill(5, by, foe(Math.PI)), "後ろから撃った！"); assert.equal(p.kill(5, by, foe(0)), "動かした先から！"); assert.equal(p.kill(60, by, foe(0)), null, "動かしてから、ずっと後"); assert.equal(p.kill(5, undefined, foe(0)), null, "自爆");
});

test("何人動かしても、10秒に3回まで", () => {
  const p = new Proof(), at = []; for (let i = 0; i < 40; i++) if (go(p, man(i + 1, 0, -0.5), i * 0.5).length) at.push(i * 0.5 + 0.6);
  assert.ok(at.length >= 4); for (const t of at) assert.ok(at.filter((q) => q >= t && q < t + 10).length <= 3, String(at));
});
