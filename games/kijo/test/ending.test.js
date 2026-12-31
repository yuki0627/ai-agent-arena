// 決着の後の見せ方。勝ち方ごとに、カメラ・立ち方・しぐさ・一言が変わるか。
import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../public/vendor/three.module.min.js";
import { LOOKS, endingOf, trace } from "../public/ending.js";
import { Battlefield, cellIndex } from "../public/shared/battlefield.js";
import { DESKS } from "../public/shared/desks.js";

const calm = { matches: false }; globalThis.matchMedia = () => calm;
const { Director } = await import("../public/director.js"), { place } = await import("../public/finale.js");
const down = (side, number, more = {}) => ({ side, number, t: 10, cause: "shot", by: { side: side === "blue" ? "orange" : "blue", number: 3 }, ...more });
const won = (falls, more = {}) => ({ winner: "blue", reason: "wipeout", falls, left: { blue: 5 - falls.filter((f) => f.side === "blue").length, orange: 0 }, hp: { blue: 9, orange: 0 }, ...more });
const all = (last) => [1, 2, 3, 4].map((n) => down("orange", n)).concat(down("orange", 5, last));

test("決着の後: 勝ち方を、最後の1人・逆転・大差・手榴弾・狙い撃ち・時間切れに分け、記録にある事実だけを一言で言う", () => {
  const of = (...a) => { const { look, line, star } = endingOf(won(...a), 1); return [look, line, star]; }, lost = (...n) => n.map((k) => down("blue", k));
  // 負けた人の画面にも同じ一言が出るので、どちらの軍のことかを必ず言う
  assert.deepEqual(of([...lost(1, 2, 4, 5), ...all()]), ["alone", "最後まで残ったのは、青軍3番だけ", 3]);
  assert.deepEqual(of([...lost(1, 2), ...all()]), ["comeback", "青軍が、2人差を逆転した", 3]);
  assert.deepEqual(of(all()), ["rout", "青軍は5人とも、倒れずに勝った", 3]);
  assert.deepEqual(of([...all({ cause: "frag", t: 40 }), down("blue", 1, { t: 41 })]), ["frag", "決めたのは、青軍3番の手榴弾", 3]);
  assert.deepEqual(of([down("orange", 1), ...lost(1), ...all({ cause: "snipe" }).slice(1)]), ["snipe", "決めたのは、青軍3番の狙い撃ち", 3]);
  assert.deepEqual(of([down("orange", 1), ...lost(1), ...all().slice(1)]), ["rout", "青軍は、5人のうち4人が残った", 3]);
  assert.deepEqual(of([down("orange", 1), down("orange", 2), ...lost(1, 2), ...all().slice(2)]), ["plain", "決めたのは、青軍3番の一発", 3]);
  assert.deepEqual(of([down("orange", 1)], { reason: "soldiers", left: { blue: 5, orange: 4 } }), ["time", "時間切れ。残った人数は、青軍5・橙軍4", undefined]);
  assert.equal(of([], { reason: "hp", early: true, left: { blue: 5, orange: 5 }, hp: { blue: 14, orange: 12 } })[1], "にらみ合いの判定。体力の合計は、青軍14・橙軍12");
});

test("決着の後: 助けられて戻った兵士を数えに入れる。最後の1発が味方の手榴弾なら、だれが決めたとは言わない", () => {
  const back = endingOf(won([down("blue", 2, { t: 5 }), ...all()], { left: { blue: 5, orange: 0 }, rescue: { side: "blue", number: 2, t: 8 } }), 1);
  assert.equal(back.line, "青軍は5人とも、最後に立っていた", "一度倒れているので「倒れずに」とは言わない");
  const own = endingOf(won([down("orange", 1), down("orange", 2), down("blue", 1), down("blue", 2), ...all({ own: true, cause: "frag", by: { side: "orange", number: 4 } }).slice(2)]), 1);
  assert.equal(own.look, "plain"); assert.equal(own.line, "青軍が、3人を残して勝った"); assert.equal(own.star, undefined);
  assert.equal(endingOf({ winner: null, reason: "draw", falls: [] }, 1), null);
});

test("決着の後: 最後まで残った両軍の兵士を、記録だけから数える（開き直した画面でも、残った推しを「倒れた」と言わない）", () => {
  const { up } = trace(won([down("blue", 2, { t: 5 }), down("blue", 4), down("orange", 1)], { reason: "soldiers", rescue: { side: "blue", number: 2, t: 8 } }));
  assert.deepEqual([...up].sort(), ["blue-1", "blue-2", "blue-3", "blue-5", "orange-2", "orange-3", "orange-4", "orange-5"]);
});

test("決着の後: 1つの手榴弾で両軍が倒れた時は、まとめてから人数の差を数える。記録の順だけで「差を逆転した」と言わない", () => {
  const boom = (side, number, blast) => down(side, number, { t: 20, cause: "frag", ...(blast && { blast }), by: { side: "orange", number: 2 }, own: side === "orange" });
  for (const blast of [undefined, 7]) {
    const { look, line } = endingOf(won([boom("blue", 1, blast), boom("blue", 2, blast), boom("orange", 1, blast), boom("orange", 2, blast), ...[3, 4, 5].map((n) => down("orange", n, { t: 30 + n }))]), 1);
    assert.notEqual(look, "comeback", line); assert.doesNotMatch(line, /逆転/);
  }
  const two = endingOf(won([boom("blue", 1, 7), boom("blue", 2, 7), ...[1, 2, 3, 4, 5].map((n) => down("orange", n, { t: 30 + n }))]), 1);
  assert.equal(two.line, "青軍が、2人差を逆転した", "本当に差が付いた時は、今までどおり言う");
  const back = endingOf(won([boom("blue", 1, 7), boom("blue", 2, 7), ...[1, 2, 3, 4, 5].map((n) => down("orange", n, { t: 30 + n }))], { left: { blue: 4, orange: 0 }, rescue: { side: "blue", number: 1, t: 24 } }), 1);
  assert.equal(back.line, "青軍が、2人差を逆転した", "倒れた後に1人戻っても、付いた差は変わらない");
});

test("決着の後: 結果の画面で開き直しても、勝って残った兵士の番号が、記録だけから分かる", () => {
  const some = (more) => endingOf(won([down("blue", 2), down("blue", 5), ...all()], more), 1).up;
  assert.deepEqual(some({ left: { blue: 3, orange: 0 } }), [1, 3, 4]); assert.deepEqual(some({ left: { blue: 3, orange: 2 }, reason: "time" }), [1, 3, 4]);
});

test("決着の後: 同じ勝ち方が続いても、偶数と奇数の試合で、カメラの回る側が替わる", () => {
  const [a, b] = [1, 2].map((n) => endingOf(won(all()), n)); assert.equal(a.look, b.look); assert.equal(a.flip, -b.flip);
});

// 旗と、集まった兵士の全員が、物に隠れず、上の題字の下に入るか
test("決着の後: どの勝ち方・机・画面の形でも、旗と兵士が全員写る。結果の紙が出た後も、紙に隠れない。向きと近さは、勝ち方で違う", () => {
  for (const desk of Object.keys(DESKS)) for (const aspect of [16 / 9, 4 / 3, 390 / 844]) {
    const F = new Battlefield(desk), at = DESKS[desk].flag, height = (x, z) => { const i = cellIndex(x, z), far = DESKS[desk].big.find((b) => Math.hypot(b[0] - x, b[1] - z) < b[2]); return Math.max(i < 0 ? 0 : F.H[i], far?.[3] ?? 0); }, eyes = [];
    for (const [look, L] of Object.entries(LOOKS)) for (const flip of [1, -1]) {
      const d = new Director(true, height), cam = new T.PerspectiveCamera(), men = L.places.map((p) => ({ ...place(at, L, flip, p), y: at.top })), name = `${desk} ${aspect.toFixed(2)} ${look} ${flip}`;
      d.set("cheer", { point: at, look: L, flip });
      const see = (time) => {
        const box = d.aside ? (aspect > 1 ? [-1, 0.1, -1, 1] : [-1, 1, 0.37, 1]) : [-0.97, 0.97, -0.97, 0.97];
        for (const p of men) for (const y of [0.005, 0.14]) { const v = new T.Vector3(p.x, p.y + y, p.z).project(cam); assert.ok(v.x > box[0] && v.x < box[1] && v.y > box[2] && v.y < box[3], `${name} ${time}秒: 兵士が枠の外 ${v.x.toFixed(2)},${v.y.toFixed(2)}`); assert.ok(d.sees([d.eye.x, d.eye.y, d.eye.z], p, Math.max(0.03, y)), `${name} ${time}秒: 兵士が物に隠れる`); }
        const v = new T.Vector3(at.x, at.top + 0.35, at.z).project(cam); assert.ok(v.y < (aspect > 1 || d.aside ? 1 : 0.6) && Math.abs(v.x) < 1, `${name} ${time}秒: 旗が枠の外 ${v.y.toFixed(2)}`);
      };
      for (let t = 0; t < 3.8; t += 1 / 30) { d.update(cam, 1 / 30, [], aspect, 0); if (t < 0.02 || t > 3.7 || Math.abs(t - 1.9) < 0.02) see(t.toFixed(1)); }
      eyes.push([look, flip, Math.atan2(d.eye.z - at.z, d.eye.x - at.x), Math.hypot(d.eye.x - at.x, d.eye.z - at.z), d.eye.y]);
      d.aside = true; for (let t = 0; t < 4; t += 1 / 30) d.update(cam, 1 / 30, [], aspect, 0); see("紙の後");
    }
    for (const a of eyes) for (const b of eyes) if (a[0] < b[0] && a[1] === b[1]) assert.ok(Math.abs(a[2] - b[2]) > 0.12 || Math.abs(a[3] - b[3]) > 0.1 || Math.abs(a[4] - b[4]) > 0.08, `${desk}: ${a[0]} と ${b[0]} が、ほとんど同じ絵`);
  }
});
