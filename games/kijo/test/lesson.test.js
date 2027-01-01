// 最初の手本の行き先（public/lesson.js）
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { DESKS } from "../public/shared/desks.js";

registerHooks({ resolve: (s, c, next) => (s.endsWith("/toy.js") ? { url: "data:text/javascript,export const PAINT={}; export const paint=()=>{}; export const sandbag=()=>({});", format: "module", shortCircuit: true } : next(s, c)) });
globalThis.matchMedia ??= () => ({ matches: false });
const { Director } = await import("../public/director.js"), { Battle } = await import("../public/shared/battle.js"), { clear, lessonOf } = await import("../public/lesson.js");

test("手本の行き先は、どの机・軍・画面の向きでも、物に隠れずに見えて、敵の多くから守られる所。味方の上には出さない", () => {
  for (const desk of Object.keys(DESKS)) for (const aspect of [1.78, 2.16, 0.46]) for (const side of ["blue", "orange"]) for (const seed of [1, 9, 17]) { // 並び方の3通り
    const b = new Battle({ desk, seed }), mine = b.alive(side), foes = b.alive(side === "blue" ? "orange" : "blue"), [x, y, z] = new Director(false, () => 0).home(aspect).eye, eye = { x, y, z };
    const { unit, to } = lessonOf(b.field, mine, foes, eye), where = `${desk} ${aspect} ${side} ${seed}`;
    assert.ok(clear(b.field, to, eye), where); assert.ok(foes.filter((f) => b.field.covered(to.x, to.z, f)).length >= 4, `${where} 守られない`);
    assert.ok(mine.every((m) => m === unit || Math.hypot(m.x - to.x, m.z - to.z) > 0.09), `${where} 味方と重なる`);
  }
  assert.equal(lessonOf(new Battle().field, [], [], { x: 0, y: 1, z: 0 }), null);
});
