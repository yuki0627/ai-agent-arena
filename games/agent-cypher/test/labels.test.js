import t from "node:test";
import a from "node:assert/strict";
import { spreadBodies } from "../public/labels.js";

t("機体の描く位置: 近い2機は左右へ同じだけ離れ、遠い機体は動かない", () => {
  assertNear(spreadBodies([{ i: 0, x: 0, y: 0 }, { i: 2, x: 1, y: 0 }, { i: 3, x: 20, y: 0 }], 4, 4), [-1.5, 0, 1.5, 0]);
  assertNear(spreadBodies([{ i: 0, x: 0, y: 0 }, { i: 1, x: 0, y: 9 }], 4, 2), [0, 0]); // 前後に離れていれば重ならない
});
function assertNear(got, want) { got.forEach((v, i) => a.ok(Math.abs(v - want[i]) < 1e-6, `${got}`)); }
