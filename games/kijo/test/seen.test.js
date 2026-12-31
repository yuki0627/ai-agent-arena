// 会場の画面は、狙い撃ちが当たるたびに、ゆっくり見せたり止めたりするので、試合から遅れる。スマホが先に知らせないよう、待つ長さ（SEEN）が足りているか
import assert from "node:assert/strict";
import { test } from "node:test";
import "../../../test/site-modules.js";
import { SEEN } from "../src/fans.js";
import { Battle } from "../public/shared/battle.js";
import { Commander, SKILL } from "../public/shared/commander.js";
import { DEFAULT_PLAN, SAMPLES, planFromWords } from "../public/shared/plan.js";

globalThis.matchMedia = () => ({ matches: false }); globalThis.document = { hidden: false };
const { Stage } = await import("../public/stage.js"), AHEAD = 2, FPS = 60, PLANS = [DEFAULT_PLAN, ...SAMPLES.map((s) => planFromWords(s.text))]; // AHEAD は room.js と同じ

test("スマホは、会場の画面で兵士が倒れるより先に知らせない。狙い撃ちの後のゆっくりと、決着の場面の遅れを入れても足りる", (t) => {
  let now = 0, worst = 0, falls = 0; t.mock.method(performance, "now", () => now * 1000);
  for (let i = 0; i < 60; i++) {
    const b = new Battle({ seed: i * 7919 + 3, desk: ["night", "breakfast", "workshop"][i % 3], rescue: i % 2 === 1 }), c = [new Commander(b, "blue", PLANS[i % PLANS.length], SKILL.ai), new Commander(b, "orange", PLANS[(i * 5 + 1) % PLANS.length], SKILL.ai)], sent = [];
    while (!b.result) { for (const x of b.tick % 2 ? c : [c[1], c[0]]) x.step(); b.step(); if (b.tick % 2 === 0 || b.result) sent.push({ t: b.time, units: [], events: b.takeEvents() }); }
    const end = b.time, s = Object.assign(Object.create(Stage.prototype), { units: new Map(), nades: new Map(), frames: [], history: [], tape: [], now: null, last: null, rate: 1, slowly: 0, freeze: 0, at: -1, director: { reel: { forget() {} } }, onskip() {} });
    s.apply = (f) => { s.at = f.t; for (const [name, , , , , what, sniped] of f.events) { if (name === "shot" && sniped && what === "body") { if (!s.finale) s.slowly = 0.55; s.freeze = 0.11; } if (name === "die") { falls++; worst = Math.max(worst, now - f.t); } } };
    let k = 0, over = 0; // over: 結果が届いてからの秒数。決着の場面では、時間が 0.32 倍で進む（finale.js）
    for (now = 0; over < 2.4; now += 1 / FPS) {
      while (k < sent.length && sent[k].t + AHEAD <= now) s.push(sent[k++]);
      if (now >= end + AHEAD) { s.finale ??= {}; over += 1 / FPS; s.rate = over < 1 ? 0.32 : 0.9; }
      s.advance(s.stretch(1 / FPS));
    }
    worst = Math.max(worst, ...s.frames.filter((f) => f.events.some(([n]) => n === "die")).map((f) => now - f.t));
  }
  assert.ok(falls > 300); assert.ok(worst > 2.5, "遅れを測れていない"); assert.ok(worst < SEEN / 1000, `会場の画面は、いちばん遅い時に ${worst.toFixed(2)}秒 遅れる。スマホは ${SEEN / 1000}秒 で知らせる`);
});
