// 観戦の画面で、届いた物を遅らせて出す決まり（public/late.js）
import assert from "node:assert/strict";
import { test } from "node:test";
import * as late from "../public/late.js";
const { waits } = late;

test("決着を見せている間につなぎ直して、同じ試合の「試合中」が届いても、戻らない。次の試合と、準備に戻った時は、進む", () => {
  const over = { phase: "over", matchNo: 3 }, back = (phase, matchNo, before = over) => late.goesBack(before, { phase, matchNo });
  assert.equal(back("playing", 3), true); assert.equal(back("playing", 4), false); assert.equal(back("over", 3), false); assert.equal(back("lobby", 3), false); assert.equal(back("playing", 3, null), false); assert.equal(back("playing", 3, { phase: "playing", matchNo: 3 }), false);
});

const watching = { me: null, playing: true, queued: false, last: null }, frame = (t) => ({ type: "frame", t });

test("途中から開いた観戦の画面では、最初の場面も遅らせる。先に見えると、推しと予想を後から変えられる", () => {
  assert.equal(waits(frame(12.4), watching), true); assert.equal(waits(frame(0.05), watching), true);
  assert.equal(waits(frame(12.5), { ...watching, queued: true, last: frame(12.4) }), true); assert.equal(waits({ type: "say" }, watching), true);
});

test("始まる前の場面と、試合の外で届いた物は、すぐ出す。対戦する人の画面は、いつも遅らせない", () => {
  assert.equal(waits(frame(0), watching), false); assert.equal(waits({ type: "state" }, { ...watching, playing: false }), false);
  assert.equal(waits({ type: "state" }, { ...watching, playing: false, queued: true }), true, "先に届いた物を追い越さない");
  for (const m of [frame(12.4), frame(0), { type: "state" }, { type: "say" }]) assert.equal(waits(m, { ...watching, me: "blue", queued: true }), false);
});
