// 観戦のカメラ。倒れる人が、本当に画面の枠に入るか。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "../public/vendor/three.module.min.js";
import { Battle } from "../public/shared/battle.js";
import { cellIndex } from "../public/shared/battlefield.js";

const calm = { matches: false };
globalThis.matchMedia = () => calm; globalThis.requestAnimationFrame = () => 0;
const { Director } = await import("../public/director.js"), { Stage } = await import("../public/stage.js"), { Reel } = await import("../public/reel.js");

const setup = (desk = "night", seed = 8) => {
  const b = new Battle({ seed, desk }), d = new Director(true, (x, z) => { const i = cellIndex(x, z); return i < 0 ? 0 : b.field.H[i]; });
  return { b, d, cam: new T.PerspectiveCamera(), men: b.units.map((u) => ({ side: u.side, x: u.x, z: u.z, y: u.y })) };
};
const run = ({ d, cam, men }, from, to, aspect) => { for (let t = from; t < to; t += 1 / 60) { d.clock = t; d.update(cam, 1 / 60, men, aspect, 0); } };
const inside = (cam, p) => { const v = new T.Vector3(p.x, p.y + 0.07, p.z).project(cam); return Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1; };

// 画面の中ほどのうち、p の人の奥行きまでに物がある割合。描く時と同じカメラから、線を伸ばして数える
const shut = ({ b, cam }, p) => {
  const v = new T.Vector3(), front = cam.getWorldDirection(new T.Vector3()), eye = cam.position, far = 1.1 * new T.Vector3(p.x, p.y + 0.05, p.z).sub(eye).dot(front); let n = 0;
  for (let i = 0; i < 20; i++) for (let j = 0; j < 12; j++) {
    v.set((i + 0.5) / 10 - 1, 0.58 - (1.24 * (j + 0.5)) / 12, 0.5).unproject(cam).sub(eye).normalize(); const deep = v.dot(front);
    for (let r = 0.03; r * deep < far; r += 0.008) { const y = eye.y + v.y * r, k = cellIndex(eye.x + v.x * r, eye.z + v.z * r), h = k < 0 ? 0 : b.field.H[k]; if (y < h) { if (h > p.y + 0.045) n++; break; } }
  }
  return n / 240;
};

test("カメラ: 手榴弾の場面は、落ちる所と、まわりの兵士を映す。カップなどの物が、画面の25%を超えてふさがない", () => {
  for (const [desk, x, z] of [["night", 0.22, -0.72], ["night", 0.2, -0.86], ["night", 0.4, -0.7], ["breakfast", 0.28, -1.2], ["breakfast", -0.15, -1],["workshop", 0.33, -0.85]]) for (const aspect of [16 / 9, 390 / 844]) {
    const s = setup(desk), spot = { x, z, y: 0 }, name = `${desk} ${x},${z} 縦横比${aspect.toFixed(1)}`, near = s.b.field.spots.filter((p) => Math.hypot(p.x - x, p.z - z) < 0.2 && Math.hypot(p.x - x, p.z - z) > 0.07)[0];
    s.men = [{ side: "blue", x: near.x, z: near.z, y: 0 }, ...s.men.slice(5)]; run(s, 0, 0.1, aspect);
    s.d.burst({ x, z }, 2.2); run(s, 0.1, 1.6, aspect);
    assert.ok(s.d.shot?.view, `${name}: 寄っていない`); assert.ok(inside(s.cam, spot), `${name}: 落ちる所が画面の外`); assert.ok(inside(s.cam, s.men[0]), `${name}: まわりの兵士が画面の外`);
    assert.ok(shut(s, spot) <= 0.25, `${name}: 物が画面の${(shut(s, spot) * 100).toFixed(0)}%をふさぐ`);
  }
});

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

// 倒れる瞬間に、その兵士の背の高さが、画面の高さのどれだけになるか
const tall = (cam, p) => { const deep = -new T.Vector3(p.x, p.y + 0.07, p.z).applyMatrix4(cam.matrixWorldInverse).z; return 0.07 / (deep * Math.tan((cam.fov * Math.PI) / 360)); };

test("カメラ: 決着の一発は、遠くから撃たれても、続けて何人倒れても、倒れる兵士が大きく写る。近い撃ち合いは、2人とも入れる", () => {
  for (const desk of ["night", "breakfast", "workshop"]) for (const [aspect, least] of [[16 / 9, 0.25], [4 / 3, 0.25], [0.6, 0.2]]) for (const [v, b] of [[0, 7], [4, 9], [8, 2], [6, 3]]) {
    const s = setup(desk), end = s.men[v], by = s.men[b], mate = s.men[v < 5 ? 5 : 1], name = `${desk} 縦横比${aspect.toFixed(1)} ${v + 1}番`;
    s.d.reel.book({ ...mate, t: 4.8, by }); s.d.reel.book({ ...end, t: 5, by, last: true });
    run(s, 3, 5, aspect); assert.ok(inside(s.cam, end) && tall(s.cam, end) > least, `${name}: 倒れる瞬間に、画面の${(tall(s.cam, end) * 100).toFixed(0)}%`);
    s.d.set("last", { point: () => end, by }); run(s, 5, 5.5, aspect); assert.ok(inside(s.cam, end) && tall(s.cam, end) > least, `${name}: 決着の場面`);
    s.d.set("replay", { point: () => end, by }); run(s, 5, 5.5, aspect); assert.ok(inside(s.cam, end) && tall(s.cam, end) > least, `${name}: もう一度`);
  }
  const s = setup(), [end, by] = [{ x: 0, z: -1.2, y: 0 }, { x: 0.05, z: -1, y: 0 }];
  s.d.reel.book({ ...end, t: 5, by, last: true }); run(s, 3, 5, 16 / 9); assert.ok(inside(s.cam, end) && inside(s.cam, by), "近い撃ち合いで、撃った兵士が入っていない");
});

test("カメラ: 決着の一発を遠くから撃った時は、撃った兵士を先に0.5秒より長く見せ、弾の向きのまま、倒れる側へ切り替える。倒れる瞬間は、必ず倒れる兵士を映す", () => {
  let far = 0, near = 0;
  for (const desk of ["night", "breakfast", "workshop"]) for (const aspect of [16 / 9, 390 / 844]) for (const [v, b] of [[0, 7], [4, 9], [8, 2], [2, 5]]) for (const before of [null, 3.7]) { // before: 1つ前に、ほかの兵士が倒れた時刻
    const s = setup(desk), name = `${desk} 縦横比${aspect.toFixed(1)} ${b + 1}番→${v + 1}番 前${before}`; s.men.forEach((p, i) => { p.id = i; }); const end = s.men[v], by = s.men[b], seen = []; let cuts = 0, eye = null;
    if (before) s.d.reel.book({ ...s.men[(v + 1) % 5], id: 99, t: before, by: null });
    s.d.reel.book({ ...end, t: 5, by: { ...by }, last: true }); run(s, 2.6, 3, aspect);
    for (let t = 3; t < 5; t += 1 / 60) { run(s, t, t + 1e-6, aspect); const on = inside(s.cam, by) && tall(s.cam, by) > 0.13 * Math.min(1, aspect * 1.6); if (on) seen.push(t); if (t > 3.4 && eye?.distanceTo(s.d.eye) > 0.12) cuts++; eye = s.d.eye.clone(); if (before && t < before + 0.35) assert.ok(!s.d.led, `${name}: 前に倒れた兵士を、見せ終わっていない`); }
    assert.ok(inside(s.cam, end) && tall(s.cam, end) > (aspect < 1 ? 0.19 : 0.25), `${name}: 倒れる瞬間に、倒れる兵士が大きく写っていない`); assert.ok(seen.length / 60 >= 0.5, `${name}: 撃った兵士が ${(seen.length / 60).toFixed(2)}秒しか写らない`); assert.ok(cuts <= 2, `${name}: ${cuts}回も切り替えた`);
    if (!s.d.film.hero) { near++; continue; } far++;
    const line = Math.atan2(end.z - by.z, end.x - by.x), side = (a) => Math.sign(Math.sin(a - line)); if (Math.abs(Math.sin(s.d.film.view.side - line)) > 0.3 && Math.abs(Math.sin(s.d.film.hero.side - line)) > 0.3) assert.equal(side(s.d.film.hero.side), side(s.d.film.view.side), `${name}: 弾の向きが、左右逆に見える`);
  }
  assert.ok(far > 20, `遠い一発が少ない（${far}・${near}）`);
  // 撃った兵士がもう倒れている・自分の手榴弾で倒れた・だれが撃ったか分からない時は、ふつうに寄る
  for (const [name, by, gone] of [["倒れている", 7, true], ["自爆", 0], ["不明", null]]) { const s = setup(); s.men.forEach((p, i) => { p.id = i; }); const end = s.men[0]; s.d.reel.book({ ...end, t: 5, by: by === null ? null : { ...s.men[by] }, last: true }); if (gone) s.men.splice(by, 1); run(s, 2.6, 5, 16 / 9); assert.ok(s.d.film && !s.d.film.hero && inside(s.cam, end), name); }
});

test("カメラ: 物が落ちる0.3秒前から0.5秒後までは、ほかの兵士が倒れても切り替えない。決着の一発だけは、そちらを映す", () => {
  const land = 8; let fell = 0;
  for (const desk of ["night", "breakfast"]) for (let at = land - 1.6; at < land + 1.8; at += 0.1) for (const soft of [true, false]) for (const last of [false, true]) {
    if (last && (soft || Math.abs(at - land) > 0.4)) continue;
    const s = setup(desk), [thing] = s.b.field.spots.filter((p) => Math.abs(p.z + 1.1) < 0.3), man = s.men[0], name = `${desk} ${(at - land).toFixed(1)}秒 ${soft ? "命中" : last ? "決着" : "倒れる"}`;
    s.d.follow({ point: () => ({ ...thing, y: 0 }), to: thing, peak: land, until: land + 1.2, back: () => 1.25, sharp: true }); run(s, 4.5, 5, 16 / 9); s.d.reel.book({ ...man, t: at, by: null, last }, soft);
    let seen = false; for (let t = 5; t < 10; t += 1 / 60) { run(s, t, t + 1e-6, 16 / 9); if (last) seen ||= !!s.d.film; else if (t > land - 0.29 && t < land + 0.49) assert.ok(s.d.shot?.sharp && inside(s.cam, { ...thing, y: 0 }), `${name}: ${(t - land).toFixed(2)}秒に、落ちる物を映していない`); if (Math.abs(t - at) < 1 / 120 && s.d.film) fell++; }
    if (last) assert.ok(seen, `${name}: 決着を映していない`);
  }
  assert.ok(fell > 20, `着地と離れて倒れた兵士は、これまでどおり映す（${fell}）`);
});

test("カメラ: 物が落ちる直前に倒れる兵士を映す間、切り替えは最初の1回だけ。毎コマ切り替わったことにしない", () => {
  for (const times of [[7.5], [7.1, 7.3, 7.5]]) { // 着地は8秒。7.7秒からは必ず落ちる物を映すので、その前に見せ終えられる時刻にする。最後の1人を見せ終えるのは7.65秒
    const s = setup(), [thing] = s.b.field.spots.filter((p) => Math.abs(p.z + 1.1) < 0.3), films = new Set(), { goal } = s.d; let n = 0, cuts = 0;
    s.d.goal = function (...a) { const g = goal.apply(this, a); if (this.film) { n++; films.add(this.film); if (g.cut) cuts++; } return g; };
    s.d.follow({ point: () => ({ ...thing, y: 0 }), to: thing, peak: 8, until: 9.2, back: () => 1.25, sharp: true }); run(s, 4.5, 5, 16 / 9);
    for (const t of times) s.d.reel.book({ ...s.men[0], t, by: null }); run(s, 5, 7.9, 16 / 9);
    assert.ok(n > 30, `${times}: 倒れる兵士を、${n}コマしか映していない`); assert.equal(films.size, 1, `${times}: 予定を作り直している`); assert.equal(cuts, 1, `${times}: ${cuts}回も切り替えた`);
  }
});

test("決着の一発へ寄り始めたら、1回だけ知らせる（前の字幕を消す）。途中で倒れた兵士の時は知らせない", () => {
  let n = 0; const stage = { closing: false, onlast: () => n++, director: { film: null } }, look = (film) => { stage.director.film = film; Stage.prototype.approach.call(stage); return n; };
  assert.deepEqual([look(null), look({ men: [{}] }), look({ men: [{}, { last: true }] }), look({ men: [{ last: true }] })], [0, 0, 1, 1]);
});

test("カメラ: 寄る時は、画面の下の端を、手前の箱やふたがふさぐ向きも、なるべく避ける", () => {
  const mean = (off) => { // 下の端がふさがれる割合の平均。off は、下の端を気にしない時
    let sum = 0, all = 0;
    for (const desk of ["night", "breakfast", "workshop"]) {
      const { b, d } = setup(desk), { spots } = b.field, real = d.cover, feet = [-0.74, -0.92]; d.men = [];
      for (let i = 0; i < 60; i++) { const p = spots[(i * 37) % spots.length]; if (off) d.cover = function (...a) { return a[4] ? 0 : real.apply(this, a); }; const v = d.compose([p], [], 16 / 9); d.cover = real; if (v) { all++; sum += d.cover(d.stand(p, p, v, 16 / 9), [p], 16 / 9, undefined, feet); } }
    }
    assert.ok(all > 100); return sum / all;
  };
  const [now, was] = [mean(false), mean(true)]; assert.ok(now < was * 0.8, `下の端のふさがり ${was.toFixed(2)} → ${now.toFixed(2)}`);
});

test("カメラ: 寄る時は、青が左、橙が右に見える向きを優先する。1人だけを映す時も、もう一方の軍がいる向きで決める", () => {
  const rate = (alone, off) => { // 青が右に写る割合。off は、左右を気にしない時
    let swapped = 0, all = 0;
    for (const desk of ["night", "breakfast", "workshop"]) {
      const { b, d } = setup(desk), { spots } = b.field, real = d.swapped; if (off) d.swapped = () => false;
      for (let i = 0; i < 100; i++) { const a = { ...spots[(i * 37) % spots.length], side: "blue" }, o = { ...spots[(i * 53 + 11) % spots.length], side: "orange" }, gap = Math.hypot(a.x - o.x, a.z - o.z); if (gap < 0.2 || gap > 0.6) continue; d.men = [a, o]; const v = d.compose(alone ? [a] : [a, o], [], 16 / 9); if (v && ++all && real.call(d, d.stand(v.a, v.b, v, 16 / 9), [a, o])) swapped++; }
    }
    assert.ok(all > 60); return swapped / all;
  };
  for (const [alone, less] of [[false, 0.9], [true, 0.7]]) assert.ok(rate(alone, false) < rate(alone, true) * less, `${alone ? 1 : 2}人: 青が右に写る絵が減っていない`);
});

test("カメラ: 手榴弾で宙を舞って離れていく最後の1人を、カメラの場所を変えずに、目で追う", () => {
  const s = setup(), end = { ...s.men[2], blown: true }, body = { ...end };
  s.d.set("last", { point: () => end, by: null, body: () => body }); run(s, 0, 0.5, 16 / 9); const eye = s.d.eye.clone();
  for (let i = 0; i < 90; i++) { body.x += 0.002; body.z -= 0.002; body.y = Math.sin((i / 90) * Math.PI) * 0.18; run(s, 1 + i / 60, 1 + i / 60 + 1 / 120, 16 / 9); assert.ok(inside(s.cam, body), `${i}コマ目で、画面の外`); }
  assert.ok(s.d.eye.distanceTo(eye) < 0.01);
});

test("カメラ: 5対2の大差がついたら、追いつめられた兵士を、待たせずに大きく映す。互角の間は、全体を長めに見せる", () => {
  const seen = (men) => { const s = setup(); s.men = men(s.men); let big = 0, first = 9, whip = 0; const dir = new T.Vector3(), old = new T.Vector3(); run(s, 0, 0.1, 16 / 9);
    for (let i = 0; i < 600; i++) { const eye = s.d.eye.clone(); old.copy(s.d.at).sub(s.d.eye).normalize(); s.d.clock = 0.2 + i / 60; s.d.update(s.cam, 1 / 60, s.men, 16 / 9, 0); dir.copy(s.d.at).sub(s.d.eye).normalize();
      if (eye.distanceTo(s.d.eye) < 0.12) whip = Math.max(whip, dir.angleTo(old) * 60); // 切り替えではない、動きの速さ
      if (s.men.some((u) => u.side === "blue" && inside(s.cam, u) && tall(s.cam, u) > 0.2)) { big++; first = Math.min(first, i / 60); } }
    return { big: big / 600, first, whip }; };
  const lost = seen((m) => [m[0], m[3], ...m.slice(5)]), even = seen((m) => m);
  assert.ok(lost.first < 2 && lost.big > 0.6, `大差: ${JSON.stringify(lost)}`); assert.ok(lost.whip < 2.6, `振り回しが速い: ${lost.whip}`);
  assert.ok(even.first > 3.5, `互角: ${JSON.stringify(even)}`);
});

test("カメラ: 追いつめられた兵士に寄ったら、物に隠れても、ほかの見どころが来ても、1秒は離れない", () => {
  const s = setup(); s.men = [s.men[0], s.men[3], ...s.men.slice(5)]; let clock = 0;
  while (!s.d.shot?.view && clock < 3) { run(s, clock, clock + 1 / 120, 16 / 9); clock += 1 / 60; }
  const { shot } = s.d; assert.ok(shot?.prey); s.d.sees = () => false; run(s, clock, clock + 1, 16 / 9); s.d.cue({ x: 0, z: -1 }, 3); assert.equal(s.d.shot, shot, "寄ってすぐに離れた");
  run(s, clock + 1, clock + 2, 16 / 9); assert.notEqual(s.d.shot, shot, "隠れたまま、映し続けている");
});

test("カメラ: 動きを減らす設定の決着は、倒れる前に1回だけ、寄った絵へ切り替える。その後は、場所も向きも寄り具合も変えない", () => {
  calm.matches = true;
  try {
    for (const desk of ["night", "breakfast", "workshop"]) for (const live of [true, false]) for (const [aspect, least] of [[16 / 9, 0.25], [0.6, 0.2]]) for (const [v, b] of [[0, 7], [4, 9], [8, 2]]) {
      const s = setup(desk), end = s.men[v], by = s.men[b], body = { ...end }, name = `${desk} ${live ? "観戦" : "対戦"} 縦横比${aspect.toFixed(1)} ${v + 1}番`, looks = [];
      s.d.live = live; s.d.set(live ? "wide" : "home");
      const watch = (from, to) => { for (let t = from; t < to; t += 1 / 60) { run(s, t, t + 1 / 120, aspect); const now = [...s.cam.position, ...s.cam.quaternion, s.cam.fov].map((x) => x.toFixed(6)).join(); if (looks.at(-1) !== now) looks.push(now); } };
      watch(2, 4); assert.equal(looks.length, 1, `${name}: 試合の間に動いた`);
      if (live) { s.d.reel.book({ ...end, t: 5, by, last: true }); watch(4, 5); } // 観戦では、先に知って切り替える
      else { s.d.set("last", { point: () => end, by, body: () => body }); watch(4.9, 5); }
      assert.ok(inside(s.cam, end) && tall(s.cam, end) > least, `${name}: 倒れる瞬間に、画面の${(tall(s.cam, end) * 100).toFixed(0)}%`);
      if (live) { watch(5, 6.5); s.d.set("last", { point: () => end, by, body: () => body }); } // 結果が遅れて届いても、全体へ戻らない
      for (let t = 6.5; t < 8; t += 0.1) { body.x += 0.03; watch(t, t + 0.05); }
      assert.equal(looks.length, 2, `${name}: 絵が変わった回数`);
    }
  } finally { calm.matches = false; }
});

test("カメラ: 動きを減らす設定では、試合を決めた一発だけを予約する。途中で倒れた兵士・狙い撃ち・答え合わせの映像では、寄らない", () => {
  const unit = (id, side, st) => [id, side, id * 0.1, -1, 0, 0, st, "stand", st === "dead" ? 0 : 3], shot = ["shot", 1, 0.2, 0.05, -1, "body", true], die = ["die", 2, "dieA", 1], both = [unit(1, 0, "hold"), unit(3, 1, "hold")];
  const booked = (still, events, units, replaying = 0) => { const reel = new Reel(); Stage.prototype.foresee.call({ near: true, replaying, field: { floor: () => 0 }, director: { reel, calm: still } }, { t: 5, events, units }); return reel.films.flatMap((f) => f.men.map((m) => m.last)); };
  const middle = [...both, unit(2, 1, "dead")], end = [unit(1, 0, "hold"), unit(2, 1, "dead")];
  assert.deepEqual([booked(false, [die], middle), booked(false, [shot], both), booked(false, [die], end, 1)], [[false], [undefined], [true]]);
  assert.deepEqual([booked(true, [die], middle), booked(true, [shot], both), booked(true, [die], end, 1)], [[], [], []]);
  assert.deepEqual(booked(true, [die], end), [true]);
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

test("カメラ: 追いつめられた兵士が、どの向きからも見えない時は、寄らずに全体を映す。止まらない", () => {
  const s = setup(); s.men = [s.men[0], ...s.men.slice(5)]; s.d.compose = () => null; assert.doesNotThrow(() => run(s, 0, 8, 16 / 9)); assert.ok(!s.d.shot?.view);
});

test("カメラ: 落ちてくる物とピンセットの救助が、どの間隔で重なっても、着地の瞬間と、戻された兵士を、順に大きく見せる。題字は、映してから出す", () => {
  for (const desk of ["night", "breakfast", "workshop"]) for (const gap of [-2.5, -1.5, -0.8, 0, 0.8, 1.5, 2.5]) { // gap: 兵士が置かれてから、物が落ちるまでの秒数
    const s = setup(desk), { spots } = s.b.field, [thing] = spots.filter((p) => Math.abs(p.z + 1.1) < 0.3), far = spots.at(-1), man = [...spots].sort((a, b) => b.z - a.z)[0], said = [], seen = [], put = 8, land = put + gap, name = `${desk} 差${gap}`;
    const drop = { point: () => ({ ...thing, y: 0 }), to: thing, peak: land, until: land + 1.2, back: () => 1.25, sharp: true }, lift = { point: () => ({ ...man, y: 0 }), to: man, from: far, peak: put, until: put + 1.4, back: () => 1.35 };
    run(s, 3, Math.min(land - 3, put - 3), 16 / 9);
    for (let t = Math.min(land - 3, put - 3); t < Math.max(land, put) + 1.6; t += 1 / 60) {
      if (t >= land - 3 && !drop.at) { drop.at = t; s.d.follow(drop); s.d.tell(drop, () => said.push(["落下", s.d.shot === drop])); }
      if (t >= put - 3 && !lift.at) { lift.at = t; s.d.follow(lift); s.d.tell(lift, () => said.push(["救助", s.d.shot === lift])); }
      run(s, t, t + 1e-6, 16 / 9); const on = s.d.shot === drop ? "物" : s.d.shot === lift ? "兵士" : ""; if (on !== seen.at(-1)?.on) seen.push({ on, t });
      if (t >= land && t < land + 1 / 60) assert.ok(on === "物" && inside(s.cam, { ...thing, y: 0 }) && tall(s.cam, { ...thing, y: 0 }) > 0.25, `${name}: 着地を映していない`);
      if (on === "兵士" && t >= put && t < put + 1.2) lift.shown = Math.max(lift.shown ?? 0, tall(s.cam, { ...man, y: 0 }));
    }
    assert.ok(lift.shown > 0.25, `${name}: 戻された兵士の背の高さが、画面の${((lift.shown ?? 0) * 100).toFixed(0)}%`); assert.deepEqual(said.map((x) => x[1]), [true, true], `${name}: 映す前に題字を出した`);
    for (const [i, c] of seen.entries()) if (i && i < seen.length - 1) assert.ok(seen[i + 1].t - c.t > 0.45, `${name}: ${c.on || "全体"}が${(seen[i + 1].t - c.t).toFixed(2)}秒で切り替わった`);
  }
});

test("カメラ: 操作する画面・寄らない設定・動きを減らす設定では、題字を待たせない。倒れる瞬間が続いて映せない時も、題字は落ちる前に出す", () => {
  const plan = () => ({ point: () => ({ x: 0, z: -1, y: 0 }), to: { x: 0, z: -1 }, peak: 8, until: 9.2, back: () => 1.25, sharp: true });
  for (const set of [(d) => { d.live = false; d.mode = "home"; }, (d) => { d.near = false; }, (d) => { d.calm = true; }]) { const s = setup(); set(s.d); let n = 0; const p = plan(); s.d.follow(p); s.d.tell(p, () => n++); assert.equal(n, 1); let moved = 0; for (let t = 5; t < 9; t += 1 / 60) { run(s, t, t + 1e-6, 16 / 9); if (s.d.shot === p) moved++; } assert.equal(moved, 0, "寄らない設定なのに、寄った"); }
  const e = setup(), q = plan(); e.d.set("last", { point: () => e.men[7], by: null }); e.d.follow(q); run(e, 5, 9, 16 / 9); assert.notEqual(e.d.shot, q, "決着の間は、寄らない");
  const s = setup(); let at = 0; const p = plan(); for (let t = 5; t < 10; t += 0.8) s.d.reel.book({ ...s.men[Math.round(t) % 10], t, by: null });
  run(s, 4, 5, 16 / 9); s.d.follow(p); s.d.tell(p, () => { at = s.d.clock; }); run(s, 5, 9.5, 16 / 9); assert.ok(at > 5 && at < 8, `題字 ${at}`);
});

test("カメラ: 寄っている間、物がふさいでいないかを見直すのは、1秒に5〜10回。大きな配列は使い回す", () => {
  const s = setup(); let n = 0; const o = s.d.cover, tops = new Set(); s.d.cover = function (...a) { n++; return o.apply(this, a); };
  const blank = s.d.blank; s.d.blank = function () { const a = blank.call(this); tops.add(a); return a; };
  run(s, 0, 0.2, 16 / 9); const p = s.men[2]; s.d.duel(() => p, null, 4, 9); run(s, 0.2, 0.3, 16 / 9); assert.ok(s.d.shot?.view, "寄っている"); n = 0; run(s, 0.3, 2.3, 16 / 9);
  assert.ok(s.d.shot && n >= 10 && n <= 20, `2秒に${n}回`); assert.equal(tops.size, 1);
});

test("戦場の絵とカメラ: 関数と同じ名前の値を置かない。置くと、関数が消えて、1コマも描けなくなる", () => {
  for (const [file, { prototype }] of [["stage", Stage], ["director", Director]]) {
    const code = readFileSync(new URL(`../public/${file}.js`, import.meta.url), "utf8"), made = Object.getOwnPropertyNames(prototype).filter((k) => typeof Object.getOwnPropertyDescriptor(prototype, k).value === "function");
    assert.deepEqual(made.filter((k) => new RegExp(`this\\.${k}\\s*(\\?\\?|\\|\\|)?=(?![=>])`).test(code)), [], `${file}.js`);
  }
});

test("戦場の絵: 1コマの描画で問題が起きても、次のコマを予約し、記録に出す。同じ問題は1回だけ書く。閉じたら、予約しない", (t) => {
  const booked = [], wrote = t.mock.method(console, "error", () => {}); t.mock.method(globalThis, "requestAnimationFrame", (f) => booked.push(f));
  let bad = true, drawn = 0; const s = Object.assign(Object.create(Stage.prototype), { before: 0, pace() {}, draw() { if (bad) throw new TypeError("だめ"); drawn++; } });
  s.paintOne(16); booked.at(-1)(32); assert.equal(booked.length, 2); assert.equal(wrote.mock.callCount(), 1); assert.match(String(wrote.mock.calls[0].arguments), /kijo_draw_error.*だめ/);
  bad = false; booked.at(-1)(48); assert.equal(drawn, 1); s.closed = true; booked.at(-1)(64); assert.equal(booked.length, 3);
});
