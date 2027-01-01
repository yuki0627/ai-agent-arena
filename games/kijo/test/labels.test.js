// 観戦の画面の、名札と声援の吹き出しの置き場所（public/labels.js）。四角は [左, 上, 幅, 高さ]
import assert from "node:assert/strict";
import { test } from "node:test";
import { MOST, apart, below, chooseCalls, hits, placeTag } from "../public/labels.js";

const TOP = [0, 0, 1280, 120], KILLS = [1100, 130, 170, 90];

const mark = (x, y, r = 14) => ({ x, y, r, top: y - r - 12 });
test("名札は、番号の上に置く。ほかの名札と重なる時は、上へずらす。画面の表示に掛かる所と、空かない時は出さない", () => {
  const place = (m, more, w = 100) => placeTag(m, w, 20, { blocks: [TOP, KILLS], W: 1280, ...more }), { at, spot } = place(mark(450, 340)); assert.equal(spot, 0); assert.deepEqual(at, [400, 289, 100, 20]);
  const other = [450, 294, 100, 20], up = place(mark(450, 340), { taken: [other] }); assert.ok(up.at[1] < 289 && up.at[0] === 400 && !hits(up.at, other));
  assert.equal(place(mark(450, 340), { taken: [[200, 100, 500, 400]] }), null, "どこも空かない"); assert.equal(place(mark(-20, 340)), null, "番号が画面の外");
});

test("寄った絵で、番号が上の点数の帯のすぐ下に来ても、推した人の名前を、横か下に出す。長い名前も、画面からはみ出さない", () => {
  const near = mark(640, 150), place = (m, w, more) => placeTag(m, w, 20, { blocks: [TOP], W: 1280, ...more });
  for (const w of [40, 180, 340]) for (const x of [30, 640, 1250]) { const { at, spot } = place(mark(x, 150), w); assert.ok(spot > 2 && !hits(at, TOP) && at[0] >= 0 && at[0] + w <= 1280, `幅${w} 横${x}`); }
  const foe = [670, 124, 28, 40], left = place(near, 100, { marks: [foe] }); assert.equal(left.spot, 4, "隣の兵士の番号をよける"); assert.ok(!hits(left.at, foe));
  assert.equal(place(near, 100, { marks: [foe, [580, 124, 28, 40]] }).spot, 5);
  // 行ったり来たりしない。横に置いた後は、上が十分に空くまで動かさない
  assert.equal(place(mark(640, 176), 100).spot, 0); assert.equal(place(mark(640, 176), 100, { last: 4 }).spot, 4); assert.equal(place(mark(640, 200), 100, { last: 4 }).spot, 0);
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
