// 観戦のカメラ。倒れる人が、本当に画面の枠に入るか。
import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../public/vendor/three.module.min.js";
import { Battle } from "../public/shared/battle.js";
import { cellIndex } from "../public/shared/battlefield.js";

const calm = { matches: false };
globalThis.matchMedia = () => calm;
const { Director } = await import("../public/director.js");

const setup = (desk = "night", seed = 8) => {
  const b = new Battle({ seed, desk }), d = new Director(true, (x, z) => { const i = cellIndex(x, z); return i < 0 ? 0 : b.field.H[i]; });
  return { b, d, cam: new T.PerspectiveCamera(), men: b.units.map((u) => ({ x: u.x, z: u.z, y: u.y })) };
};
const run = ({ d, cam, men }, from, to, aspect) => { for (let t = from; t < to; t += 1 / 60) { d.clock = t; d.update(cam, 1 / 60, men, aspect, 0); } };
const inside = (cam, p) => { const v = new T.Vector3(p.x, p.y + 0.07, p.z).project(cam); return Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1; };

test("カメラ: 離れた3人が同時に倒れても、続けて倒れても、全員がその瞬間に枠の中にいる", () => {
  for (const desk of ["night", "breakfast", "workshop"]) for (const aspect of [16 / 9, 0.6]) for (const gaps of [[0, 0], [0.2, 0.2], [0.6, 0.6]]) {
    const s = setup(desk), picked = [s.men[0], s.men[4], s.men[7]], at = [5, 5 + gaps[0], 5 + gaps[0] + gaps[1]];
    picked.forEach((p, i) => s.d.reel.book({ ...p, t: at[i], by: null }));
    let clock = 3;
    for (const [i, p] of picked.entries()) { if (at[i] > clock) run(s, clock, at[i], aspect); clock = at[i]; assert.ok(inside(s.cam, p), `${desk} 縦横比${aspect.toFixed(1)} 間${gaps} の ${i + 1}人目が画面の外`); }
  }
});

test("カメラ: 決着では、映していた兵士が最後の1人の時だけ、同じ向きを引き継ぐ", () => {
  const s = setup(), [a, z] = [s.men[0], s.men[7]];
  s.d.reel.book({ ...a, t: 5, by: null }); run(s, 4, 5.5, 16 / 9);
  s.d.set("last", { point: () => z, by: null }); run(s, 5.5, 6, 16 / 9); assert.ok(inside(s.cam, z), "別の兵士を映し続けている");
  const k = setup(); k.d.reel.book({ ...z, t: 5, by: null }); run(k, 4, 5, 16 / 9); const { view } = k.d.film;
  k.d.set("last", { point: () => z, by: null }); run(k, 5, 5.1, 16 / 9); assert.equal(k.d.info.view, view);
});

test("カメラ: 動きを減らす設定でも、縦長と横長の画面に、どの並びの全員も入る", () => {
  calm.matches = true;
  try {
    for (const desk of ["night", "breakfast", "workshop"]) for (const seed of [0, 8, 16]) for (const aspect of [0.46, 0.6, 1.1, 4 / 3, 16 / 9, 2.16]) {
      const s = setup(desk, seed); run(s, 0, 0.1, aspect);
      for (const [i, p] of s.men.entries()) assert.ok(inside(s.cam, p), `${desk} 並び${seed / 8} 縦横比${aspect.toFixed(2)} の ${i + 1}人目が画面の外`);
    }
  } finally { calm.matches = false; }
});
