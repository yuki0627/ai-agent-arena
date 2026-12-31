import t from "node:test";
import a from "node:assert/strict";
import { random } from "../public/engine.js";
import { spreadBodies, stackLabels } from "../public/labels.js";

t("機体の描く位置: 近い2機は左右へ同じだけ離れ、遠い機体は動かない", () => {
  assertNear(spreadBodies([{ i: 0, x: 0, y: 0 }, { i: 2, x: 1, y: 0 }, { i: 3, x: 20, y: 0 }], 4, 4), [-1.5, 0, 1.5, 0]);
  assertNear(spreadBodies([{ i: 0, x: 0, y: 0 }, { i: 1, x: 0, y: 9 }], 4, 2), [0, 0]); // 前後に離れていれば重ならない
});
function assertNear(got, want) { got.forEach((v, i) => a.ok(Math.abs(v - want[i]) < 1e-6, `${got}`)); }

t("名札: どんな並びでも重ならない。離れていれば動かさず、一番手前の名札は必ず元の場所", () => {
  a.deepEqual(stackLabels([{ i: 0, x: 0, y: 0 }, { i: 1, x: 500, y: 0 }], [80, 80], 30), [0, 0]);
  a.deepEqual(stackLabels([{ i: 0, x: 0, y: 0 }, { i: 1, x: 10, y: 5 }], [80, 80], 30), [25, 0]); // 奥の機体の方が上がる
  const rnd = random(1), wide = [60, 90, 150, 70];
  for (let n = 0; n < 2000; n++) {
    const list = wide.map((_, i) => ({ i, x: rnd() * 200, y: rnd() * 120 })), up = stackLabels(list, wide, 30); a.ok(up.every((v) => v >= 0)); a.equal(up[list.reduce((p, q) => (q.y > p.y ? q : p)).i], 0);
    for (const p of list) for (const q of list) if (p.i < q.i && Math.abs(p.x - q.x) < (wide[p.i] + wide[q.i]) / 2) a.ok(Math.abs(p.y - up[p.i] - (q.y - up[q.i])) >= 30 - 1e-6);
  }
});
