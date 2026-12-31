// 観戦の画面の、名札と声援の吹き出しの置き場所（public/labels.js）。四角は [左, 上, 幅, 高さ]
import assert from "node:assert/strict";
import { test } from "node:test";
import { MOST, apart, below, chooseCalls, hits, liftTag } from "../public/labels.js";

const TOP = [0, 0, 1280, 120], KILLS = [1100, 130, 170, 90];

test("名札は、重なる時だけ上へずらす。上の表示や倒した表に掛かる時と、ずらしても空かない時は出さない", () => {
  const tag = [400, 300, 100, 20], other = [450, 305, 100, 20];
  assert.deepEqual(liftTag(tag, [TOP], []), tag); const up = liftTag(tag, [TOP], [other]); assert.ok(up[1] < 300 && up[0] === 400 && !hits(up, other));
  assert.equal(liftTag([600, 60, 100, 20], [TOP, KILLS], []), null, "残り時間の上"); assert.equal(liftTag([1120, 150, 100, 20], [TOP, KILLS], []), null, "倒した表の上");
  assert.equal(liftTag(tag, [], [[380, 100, 200, 260]]), null);
});

test("兵士の番号と体力は、上の点数の帯の下まで下げる。兵士が丸ごと帯の裏にいる時は出さない", () => {
  assert.equal(below(300, 380, 120), 0); assert.equal(below(100, 190, 120), 24); assert.equal(below(124, 190, 120), 0); assert.equal(below(20, 110, 120), null);
});

test("固まった兵士の番号札は、横へずらして重ねない。離れている札は動かさない", () => {
  const far = [{ x: 100, y: 100, r: 10 }, { x: 140, y: 100, r: 10 }, { x: 100, y: 140, r: 10 }]; assert.deepEqual(apart(far), [0, 0, 0]);
  const near = [{ x: 300, y: 120, r: 9.5 }, { x: 306, y: 124, r: 9.5 }, { x: 303, y: 118, r: 9.5 }], x = apart(near).map((d, i) => near[i].x + d);
  for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) assert.ok(Math.abs(x[i] - x[j]) >= 19, `${x}`);
  assert.ok(x[0] < x[2] && x[2] < x[1], "左右の並びは変えない"); assert.ok(apart(near).every((d) => Math.abs(d) <= 19), "兵士から離れすぎない");
  const same = apart([{ x: 50, y: 50, r: 9 }, { x: 50, y: 50, r: 9 }]); assert.ok(same[1] - same[0] >= 18);
});

test("吹き出しは、同時に3つまで。ほかの吹き出し・名札・上の表示に重なる物は出さない。出した物は、読み終わるまで替えない", () => {
  const call = (x, y) => ({ rect: [x, y, 120, 50], u: { call: {} } }), row = [0, 1, 2, 3, 4].map((i) => call(100 + i * 150, 300));
  assert.equal(MOST, 3); assert.deepEqual(chooseCalls(row, [TOP], []), row.slice(0, 3)); assert.deepEqual(row.map((c) => c.u.call.on), [true, true, true, false, false]);
  assert.deepEqual(chooseCalls([...row].reverse(), [TOP], []).map((c) => c.rect[0]).sort((a, b) => a - b), [100, 250, 400], "並びが変わっても、同じ物を出し続ける"); assert.deepEqual(chooseCalls([row[4]], [TOP], []), [], "見送った物は、空いても途中から出さない");
  const [a, near, tagged, high, side] = [call(100, 300), call(180, 310), call(500, 300), call(600, 90), call(1100, 160)]; assert.deepEqual(chooseCalls([a, near, tagged, high, side], [TOP, KILLS], [[520, 320, 90, 20]]), [a]);
  const slid = call(100, 300); chooseCalls([slid], [TOP], []); slid.rect = [100, 90, 120, 50]; assert.deepEqual(chooseCalls([slid], [TOP], []), [], "動いて上の表示に掛かった間は、引っこめる");
});
