// 結果の画面の「勝負を分けたこと」。記録の数だけから選ぶ。
import test from "node:test";
import assert from "node:assert/strict";
import { Battle } from "../public/shared/battle.js";
import { Commander, SKILL } from "../public/shared/commander.js";
import { DEFAULT_PLAN, PROGRAM_PLAN, SAMPLES, planFromWords } from "../public/shared/plan.js";
import { review } from "../public/shared/review.js";
import { SIDES } from "../public/shared/rules.js";

const NONE = { frag: 0, smoke: 0, wall: 0 }, FULL = { frag: 3, smoke: 2, wall: 3 };
const fall = (more = {}) => ({ t: 10, side: "blue", number: 1, by: { side: "orange", number: 2 }, cause: "shot", covered: false, moving: false, own: false, flanked: false, ...more });
// 青が負けた試合。falls は [倒れ方, 人数] の並び
const lost = (falls, { used = FULL, ...more } = {}) => ({
  winner: "orange", reason: "wipeout", time: 60, left: { blue: 0, orange: 2 }, hp: { blue: 0, orange: 5 }, sides: { blue: { used }, orange: { used } },
  falls: falls.flatMap(([f, n]) => Array.from({ length: n }, (_, i) => fall({ t: 10 + i, ...f }))), ...more,
});

test("負けた側: 一番多かった倒れ方を言い、次に試すことを1つ勧める", () => {
  const told = (falls, more) => review(lost(falls, more), "blue", "human");
  assert.deepEqual(told([[{}, 3], [{ cause: "snipe" }, 2]]), { text: "5人のうち3人が、物の陰に入らずに撃たれた", tip: "物のすぐ後ろまで動かしてから、撃ち合う" });
  assert.deepEqual(told([[{ cause: "frag" }, 3], [{}, 2]]), { text: "5人のうち3人が、手榴弾で倒れた", tip: "赤い輪が出たら、その兵士をすぐ外へ動かす" });
  assert.match(told([[{ cause: "frag", t: 9 }, 2], [{}, 2], [{ moving: true }, 1]]).text, /手榴弾1つで、2人がまとめて/);
  assert.match(told([[{ moving: true }, 5]]).text, /^5人とも、走っている途中で/);
  assert.match(told([[{ flanked: true }, 3], [{}, 2]]).text, /横から撃たれた/);
  assert.match(told([[{ cause: "snipe" }, 3], [{}, 2]]).text, /狙い撃ち/);
  assert.match(told([[{ cause: "frag", own: true, by: { side: "blue", number: 3 } }, 3], [{}, 2]]).text, /味方の手榴弾/);
  assert.match(told([[{ covered: true }, 1]], { reason: "soldiers", left: { blue: 4, orange: 5 } }).text, /人数が敵より1人少なかった/);
  assert.match(told([[{ covered: true }, 1], [{}, 1], [{ moving: true }, 1], [{ flanked: true }, 1], [{ cause: "snipe" }, 1]], { used: { ...NONE, wall: 1 } }).text, /道具8個のうち7個を、使わずに/);
  assert.match(told([], { winner: null, reason: "draw", used: FULL }).text, /同じまま/);
});

test("道具を勧めるのは、使える時だけ。練習プログラムには勧めない", () => {
  const last = (used) => lost([[{ cause: "snipe" }, 3]], { used });
  assert.match(review(last(NONE), "blue", "human").tip, /煙幕/); assert.doesNotMatch(review(last(FULL), "blue", "human").tip, /煙幕/);
  assert.match(review(last(NONE), "blue", "ai").tip, /^作戦に「.*煙幕.*」と書いてみる$/); assert.doesNotMatch(review(last(FULL), "blue", "ai").tip, /煙幕/);
  assert.equal(review(last(NONE), "blue", "program").tip, null);
});

test("勝った側: 効いたことだけを言う", () => {
  assert.deepEqual(review(lost([[{ cause: "frag" }, 3], [{}, 2]]), "orange", "human"), { text: "手榴弾で3人倒した", tip: null });
  assert.match(review(lost([], { reason: "hp", hp: { blue: 12, orange: 14 } }), "orange", "ai").text, /体力の合計が敵より2多かった/);
});

test("前の形の記録には、何も言わない", () => {
  assert.equal(review({ ...lost([]), falls: undefined }, "blue", "human"), null); assert.equal(review(null, "blue", "human"), null);
});

test("本物の試合の記録でも、どの文も40字まで。AI に勧める作戦文は、書けばそのまま伝わる", () => {
  const plans = [DEFAULT_PLAN, PROGRAM_PLAN, ...SAMPLES.map((s) => planFromWords(s.text))], tips = new Set();
  const check = (last, side) => {
    for (const kind of ["human", "ai", "program"]) {
      const { text, tip } = review(last, side, kind);
      assert.ok(text && [...text].length <= 40, text); assert.ok(tip === null || [...tip].length <= 40, tip); assert.doesNotMatch(text + tip, /undefined|NaN/);
      if (last.winner === side) assert.equal(tip, null);
      if (kind === "ai" && tip) tips.add(tip.match(/「(.+)」/)[1]);
    }
  };
  for (let i = 0; i < 25; i++) {
    const battle = new Battle({ seed: i + 1 }), sides = SIDES.map((s, n) => new Commander(battle, s, plans[(i + n * (i % 3)) % plans.length], SKILL.ai));
    while (!battle.result) { for (const c of sides) c.step(); battle.step(); }
    for (const s of SIDES) check({ ...battle.result, falls: battle.falls, sides: Object.fromEntries(SIDES.map((v) => [v, { used: battle.team[v].used }])) }, s);
  }
  const ways = [{}, { covered: true }, { moving: true }, { flanked: true }, { cause: "snipe" }, { cause: "frag" }, { cause: "frag", t: 9 }, { cause: "frag", own: true }];
  for (const used of [NONE, FULL]) {
    for (const way of ways) check(lost([[way, 4]], { used }), "blue");
    for (const reason of ["soldiers", "hp"]) check(lost([], { used, reason }), "blue");
    check(lost([[{}, 1]], { used }), "blue");
  }
  assert.ok(tips.size >= 8);
  for (const words of tips) assert.deepEqual(planFromWords(words).unread, [], words);
});
