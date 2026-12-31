import assert from "node:assert/strict";
import { test } from "node:test";
import { simulate } from "../public/engine.js";
import { practiceBot } from "../public/presets.js";
import { aim, graves, spotlights, staging, starring } from "../public/spotlight.js";

const STAGES = ["cross", "duel", "core"];
const fight = (seed) => simulate([0, 1, 3, 5].map((i) => practiceBot(i + seed)), seed, null, STAGES[seed % 3]);
// 戦闘の記録から、その時刻の位置を読む
const reader = (rec) => (i, t) => {
  let k = Math.max(0, Math.min(rec.frames.length - 1, t >> 1)); while (k > 0 && !rec.frames[k][i]) k--;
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

test("主役を決めても、戦闘の記録は変わらない", () => {
  const rec = fight(7), before = JSON.stringify(rec); spotlights(rec, reader(rec));
  assert.equal(JSON.stringify(rec), before);
});
