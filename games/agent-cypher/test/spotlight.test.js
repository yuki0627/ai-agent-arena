import assert from "node:assert/strict";
import { test } from "node:test";
import { simulate } from "../public/engine.js";
import { practiceBot } from "../public/presets.js";
import { aim, graves, spotlights, staging, starring } from "../public/spotlight.js";
import core17 from "./fixtures/spotlight-core-17.json" with { type: "json" };

const STAGES = ["cross", "duel", "core"];
const fight = (seed) => simulate([0, 1, 3, 5].map((i) => practiceBot(i + seed)), seed, null, STAGES[seed % 3]);
// 戦闘の記録から、その時刻の位置を読む
const reader = (rec, firstTick = 0) => (i, t) => {
  let k = Math.max(0, Math.min(rec.frames.length - 1, (t - firstTick) >> 1)); while (k > 0 && !rec.frames[k][i]) k--;
  const f = rec.frames[k][i], out = rec.bots[i].outAt;
  return { x: f[0] / 50, y: f[1] / 50, dead: out !== null && t >= out };
};
const fights = Array.from({ length: 30 }, (_, n) => { const rec = fight(n + 1), at = reader(rec); return { rec, at, list: spotlights(rec, at) }; });

test("主役の場面は、時刻の順に並び、ほぼ重ならず、違う2機を選ぶ", () => {
  assert.ok(fights.some((f) => f.list.length > 1));
  for (const { list, rec } of fights) list.forEach((s, n) => {
    assert.notEqual(s.who[0], s.who[1]);
    assert.ok(s.who.every((i) => i >= 0 && i < rec.bots.length));
    assert.ok(s.to > s.from);
    // 短い場面のすぐ後に次が来た時だけ、移り変わりの長さ（5刻み）まで重なる。その間は2つを混ぜて描く
    if (n) assert.ok(s.from > list[n - 1].from && list[n - 1].to - s.from <= 5, `${n}番目の場面が前の場面と重なりすぎている`);
  });
});

test("弾き飛ばしの一撃の多くは、主役の1組として見せる", () => {
  let all = 0, seen = 0;
  for (const { rec, list } of fights) for (const e of rec.events) if (e.type === "hit" && e.kind === "melee" && e.blow) { all++; if (list.some((s) => e.t >= s.from - 5 && e.t <= s.to + 5 && s.who.includes(e.by) && s.who.includes(e.to))) seen++; }
  assert.ok(all > 20); assert.ok(seen / all > 0.8, `${seen}/${all}`);
});

test("主役は左右に離して置き、場面の外では何も動かさない", () => {
  let checked = 0;
  for (const { rec, at, list } of fights) {
    for (const s of list) { const t = Math.floor((s.from + Math.min(s.to, rec.ticks)) / 2), out = staging([s], at, t, rec.bots.length); if (!out || out[s.who[0]].w < 1) continue; checked++; assert.ok(out[s.who[1]].x - out[s.who[0]].x > 5); assert.ok(out.every((o) => Number.isFinite(o.x) && Number.isFinite(o.y) && o.w <= 1.0001)); }
    if (list[0]?.from > 40) { assert.equal(staging(list, at, 0, rec.bots.length), null); assert.equal(aim(list, at, 0), null); }
  }
  assert.ok(checked > 20);
});

test("混戦の間は、主役が受けた一撃と、弾き飛ばした一撃だけを大きく見せる", () => {
  const list = [{ from: 100, to: 140, who: [0, 2] }];
  assert.equal(starring(list, { t: 120, by: 2, to: 0 }), true);
  assert.equal(starring(list, { t: 120, by: 1, to: 0 }), true, "後ろの機体が主役に当てた一撃も隠さない");
  assert.equal(starring(list, { t: 120, by: 1, to: 3 }), false);
  assert.equal(starring(list, { t: 300, by: 1, to: 3 }), true);
  assert.equal(starring(list, { t: 120, by: 1, to: 3, blow: true }), true);
});

// レビューで見つかった、決まった試合での食い違い
const pick = (seed, arena) => { const rec = simulate([0, 1, 3, 5].map((i) => practiceBot(i + seed)), seed, null, arena), at = reader(rec); return { rec, at, list: spotlights(rec, at), outs: rec.events.filter((e) => e.type === "out") }; };

test("倒れた機体は、倒れる直前に見えていた所に残る", () => {
  let checked = 0;
  for (const { rec, at, list } of [...fights, pick(82, "duel")]) {
    const outs = rec.events.filter((e) => e.type === "out"), rests = graves(list, at, outs, rec.bots.length);
    for (const e of outs) {
      const c = staging(list, at, e.t - 1, rec.bots.length)?.[e.who], b = at(e.who, e.t - 1), rest = rests[e.who] ?? at(e.who, e.t);
      const shown = c?.w ? { x: b.x + (c.x - b.x) * c.w, y: b.y + (c.y - b.y) * c.w } : b;
      checked++; assert.ok(Math.hypot(shown.x - rest.x, shown.y - rest.y) < 3.5, `${e.t}刻みで、倒れる場所が ${Math.hypot(shown.x - rest.x, shown.y - rest.y).toFixed(1)} 飛んだ`);
    }
  }
  assert.ok(checked > 60);
});

test("残り2機になった後は、主役の場面を新しく始めない", () => {
  for (const { list, outs } of [pick(5, "core"), pick(9, "cross"), pick(12, "cross")]) assert.ok(list.every((s) => s.from <= outs[1].t + 1));
});

test("同じ刻みに2機が殴って倒した時は、倒した方を主役にする", () => {
  const { list, outs } = pick(497, "core"), out = outs.find((e) => e.t === 585), scene = list.find((s) => s.from <= 585 && s.to >= 585);
  assert.ok(out && scene); assert.ok(scene.who.includes(out.by) && scene.who.includes(out.who));
});

test("脇役の左右は、もう1機の脇役が倒れても、離れても変わらない", () => {
  // 主役は0と1。脇役の2と3は、どちらも左にいる
  const scene = { from: 20, to: 80, who: [0, 1] }, spots = [{ x: -2, y: 0 }, { x: 2, y: 0 }, { x: -5, y: -2 }, { x: -6, y: 2 }];
  const show = (gone, since, how) => { const at = (i, t) => ({ ...spots[i], dead: false, ...(i === gone && t >= since ? how : {}) }); return (t) => staging([scene], at, t, 4); };
  for (const gone of [2, 3]) for (const how of [{ dead: true }, { x: -40 }]) {
    const at = show(gone, 50, how), stay = 5 - gone, before = at(49), after = at(50);
    assert.ok(before[2].x * before[3].x < 0, "2機の脇役は、左右に分ける");
    assert.equal(after[gone].w, 0); assert.equal(after[stay].w, 1);
    assert.equal(after[stay].x, before[stay].x, `機体${gone}がいなくなった時に、機体${stay}が動いた`);
  }
  // 場面の前に倒れていた機体は、場所を取らない
  for (const gone of [2, 3]) assert.ok(show(gone, 0, { dead: true })(50)[5 - gone].x < 0);
});

// 631344e の core・seed 17 から、496〜564刻みの座標と、場面に関わる攻撃・脱落を抜粋。
// 経路探索が変わっても、脇役が倒れた場面を spotlights から再現する。
const at17 = reader(core17, core17.firstTick);
const replay = { rec: core17, at: at17, list: spotlights(core17, at17) };

function checkSides(matches) {
  let checked = 0, falls = 0;
  for (const { rec, at, list } of matches) for (const s of list) {
    const was = []; let fell = false;
    for (let t = Math.ceil(s.from); t <= Math.min(s.to, rec.ticks); t++) {
      const out = staging([s], at, t, rec.bots.length), mid = (out[s.who[0]].x + out[s.who[1]].x) / 2;
      out.forEach((o, i) => {
        if (s.who.includes(i)) return;
        if (!o.w) {
          if (was[i] !== undefined && at(i, t).dead) fell = true;
          return;
        }
        const side = Math.sign(o.x - mid);
        if (was[i] !== undefined) {
          checked++;
          assert.equal(side, was[i], `${t}刻みで、機体${i}が反対側へ飛んだ`);
        }
        was[i] = side;
      });
    }
    if (fell) falls++;
  }
  assert.ok(checked > 0, "脇役の左右を、1度も比較していない");
  return falls;
}

test("実際の試合でも、脇役は1つの場面の間、同じ側に居続ける", () => {
  assert.ok(checkSides([replay]) > 0, "脇役が倒れる場面を、1つも確かめていない");
  checkSides(fights);
});

test("core・seed 17 の517刻みで、残った脇役が反対側へ飛ばない", () => {
  const { rec, at, list } = replay;
  const scene = list.find((s) => s.from <= 516 && s.to >= 517);
  assert.ok(scene, "機体1の脱落をまたぐ場面がない");
  assert.deepEqual(scene.who, [3, 0]);
  const show = (t) => staging([scene], at, t, rec.bots.length);
  assert.equal(at(1, 516).dead, false);
  assert.equal(at(1, 517).dead, true);
  let checkedFall = false;
  for (let t = Math.ceil(scene.from); t < scene.to; t++) {
    const a = show(t), b = show(t + 1);
    if (t === 516) {
      assert.equal(a[1].w, 1);
      assert.equal(b[1].w, 0);
    }
    for (const i of [1, 2]) {
      if (!a[i].w || !b[i].w) continue;
      assert.ok(Math.abs(b[i].x - a[i].x) < 3, `${t}→${t + 1}刻みで、機体${i}が ${a[i].x.toFixed(2)} から ${b[i].x.toFixed(2)} へ飛んだ`);
      if (t === 516 && i === 2) checkedFall = true;
    }
  }
  assert.ok(checkedFall, "機体1が倒れる前後で、機体2の位置を比較していない");
});

test("脇役が主役から離れる時も、近づく時も、見える位置は飛ばない", () => {
  // 主役は0と1。脇役の2と3はどちらも左にいて、遠い方の2は右へ下げられる。2だけが、左の方で範囲の境目を横切る（秒速7）
  const scene = { from: 20, to: 80, who: [0, 1] }, still = [{ x: -2, y: 0 }, { x: 2, y: 0 }, null, { x: -5, y: -2 }];
  for (const [name, start, step] of [["離れる", -10, -0.35], ["近づく", -24, 0.35]]) {
    const at = (i, t) => ({ ...(still[i] ?? { x: start + step * Math.max(0, t - 30), y: 0 }), dead: false });
    const show = (t) => { const o = staging([scene], at, t, 4)[2], b = at(2, t); if (o.w) assert.ok(o.x > 0, "下げる側は、途中で変えない"); return { w: o.w, dim: o.dim, x: b.x + (o.x - b.x) * o.w, y: b.y + (o.y - b.y) * o.w }; };
    const ends = [show(30).w, show(76).w]; assert.deepEqual(ends, step < 0 ? [1, 0] : [0, 1], `${name}時に、境目を横切っていない`);
    // 0.25刻みは12.5ミリ秒。会場の画面では、1が約25px
    for (let t = 30; t < 76; t += 0.25) {
      const a = show(t), b = show(t + 0.25), jump = Math.hypot(b.x - a.x, b.y - a.y);
      assert.ok(jump < 1, `${name}時、${t}刻みで ${jump.toFixed(1)} 飛んだ`); assert.ok(Math.abs(b.dim - a.dim) < 0.05, `${name}時、${t}刻みで明るさが急に変わった`);
    }
  }
});

test("実際の試合でも、脇役を下げる割合は急に変わらない", () => {
  let checked = 0;
  for (const { rec, at, list } of fights) {
    // 画面と同じように、記録と記録の間の位置をつなぐ
    const flow = (i, t) => { const k = Math.floor(t / 2) * 2, a = at(i, k), b = at(i, k + 2), f = (t - k) / 2; return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, dead: at(i, t).dead }; };
    for (const s of list) for (let t = s.from, end = Math.min(s.to, rec.ticks) - 0.25; t <= end; t += 0.25) {
      const a = staging([s], flow, t, rec.bots.length), b = staging([s], flow, t + 0.25, rec.bots.length);
      a.forEach((o, i) => { if (s.who.includes(i) || flow(i, t + 0.25).dead) return; if (o.w > 0 && o.w < 1) checked++; assert.ok(Math.abs(b[i].w - o.w) < 0.25, `${t}刻みで、機体${i}の割合が ${o.w.toFixed(2)} から ${b[i].w.toFixed(2)} へ変わった`); });
    }
  }
  assert.ok(checked > 0, "境目にいる脇役を、1つも確かめていない");
});

test("主役を決めても、戦闘の記録は変わらない", () => {
  const rec = fight(7), before = JSON.stringify(rec); spotlights(rec, reader(rec));
  assert.equal(JSON.stringify(rec), before);
});
