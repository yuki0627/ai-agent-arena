// 結果の画面の「勝負を分けたこと」。記録の数だけから選ぶ。
import test from "node:test";
import assert from "node:assert/strict";
import { Battle } from "../public/shared/battle.js";
import { Commander, SKILL } from "../public/shared/commander.js";
import { DEFAULT_PLAN, PROGRAM_PLAN, SAMPLES, planFromWords } from "../public/shared/plan.js";
import { detailsOf, review } from "../public/shared/review.js";
import { SIDES } from "../public/shared/rules.js";

const NONE = { frag: 0, smoke: 0, wall: 0 }, FULL = { frag: 3, smoke: 2, wall: 3 };
const fall = (more = {}) => ({ t: 10, side: "blue", number: 1, by: { side: "orange", number: 2 }, cause: "shot", covered: false, moving: false, own: false, flanked: false, ...more });
// 青が負けた試合。falls は [倒れ方, 人数] の並び
const lost = (falls, { used = FULL, ...more } = {}) => ({
  winner: "orange", reason: "wipeout", time: 60, left: { blue: 0, orange: 2 }, hp: { blue: 0, orange: 5 }, sides: { blue: { used }, orange: { used } },
  falls: falls.flatMap(([f, n]) => Array.from({ length: n }, (_, i) => fall({ t: 10 + i, by: { side: "orange", number: 1 + ((i + (f.cause ? 2 : 0)) % 5) }, ...f }))), ...more,
});

test("負けた側: 一番多かった倒れ方を言い、次に試すことを1つ勧める", () => {
  const told = (falls, more) => review(lost(falls, more), "blue", "human");
  assert.deepEqual(told([[{}, 3], [{ cause: "snipe" }, 2]]), { text: "5人のうち3人が、物の陰に入らずに撃たれた", tip: "物のすぐ後ろまで動かしてから、撃ち合う" });
  assert.deepEqual(told([[{ cause: "frag" }, 3], [{}, 2]]), { text: "5人のうち3人が、手榴弾で倒れた", tip: "赤い輪が出たら、その兵士をすぐ外へ動かす" });
  assert.match(told([[{ cause: "frag", t: 9, by: { side: "orange", number: 3 } }, 2], [{}, 2], [{ moving: true }, 1]]).text, /手榴弾1つで、2人が倒れた/);
  assert.match(told([[{ moving: true }, 5]]).text, /^5人とも、走っている途中で/);
  assert.match(told([[{ flanked: true }, 3], [{}, 2]]).text, /横から撃たれた/);
  assert.match(told([[{ cause: "snipe" }, 3], [{}, 2]]).text, /狙い撃ち/);
  assert.match(told([[{ cause: "frag", own: true, by: { side: "blue", number: 3 } }, 3], [{}, 2]]).text, /味方の手榴弾/);
  assert.match(told([[{ covered: true }, 1]], { reason: "soldiers", left: { blue: 4, orange: 5 } }).text, /人数が敵より1人少なかった/);
  const by = (number) => ({ by: { side: "orange", number } });
  assert.match(told([[{ covered: true, ...by(1) }, 1], [by(2), 1], [{ moving: true, ...by(3) }, 1], [{ flanked: true, ...by(4) }, 1], [{ cause: "snipe", ...by(5) }, 1]],{ used: { ...NONE, wall: 1 } }).text, /番の銃撃で先に1人倒し、一度も並ばれなかった/); // 倒れ方がばらばらで、差が開き続けた時は、最初の1人を言う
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

test("流れが変わった出来事を先に選ぶ。逆転、手榴弾1つで何人も、抜け出した所、1人の働きの順", () => {
  const down = (side, t, more = {}) => fall({ t, side, by: { side: side === "blue" ? "orange" : "blue", number: 2 }, ...more });
  const of = (falls, side = "blue") => review({ ...lost([]), falls }, side, "human");
  const flip = [down("orange", 5), down("blue", 12), down("orange", 14), down("blue", 20), down("blue", 31, { cause: "snipe" })];
  assert.equal(of(flip).text, "31秒、橙2番の狙い撃ちで3対2に逆転"); assert.ok(of(flip).tip);
  assert.deepEqual(of(flip, "orange"), { text: "31秒、橙2番の狙い撃ちで3対2に逆転", tip: null }, "勝った側も、見ていた人も同じ出来事");
  const frag = { cause: "frag" }, own = { cause: "frag", own: true, by: { side: "blue", number: 3 }, number: 4 };
  assert.equal(of([down("blue", 9, frag), down("blue", 9, frag)]).text, "9秒、橙2番の手榴弾1つで、2人が倒れた");
  assert.equal(of([down("orange", 5), down("blue", 9, frag), down("blue", 9, frag)]).text, "9秒、橙2番の手榴弾1つで2人倒れ、4対3に逆転");
  assert.equal(of([down("orange", 5), down("blue", 9), down("blue", 15, own)]).text, "15秒、青4番が味方の手榴弾で倒れ、橙が4対3に逆転");
  assert.equal(of([down("blue", 5), down("orange", 9), down("blue", 15)]).text, "15秒、橙2番の銃撃で4対3とし、そのまま押し切った");
  assert.equal(of([down("blue", 5), down("blue", 9), down("blue", 15)]).text, "橙2番が、1人で3人を倒した");
  assert.match(of([down("blue", 5), down("blue", 9)]).text, /5人のうち2人/, "当てはまる出来事が無ければ、数えた結果");
});

test("最後の1発は逆転と呼ばず、倒れ方の多かった物を言う。ほかの事実は2つまで添える", () => {
  const down = (side, t, more = {}) => fall({ t, side, by: { side: side === "blue" ? "orange" : "blue", number: 4 }, ...more });
  const falls = [down("blue", 5, { moving: true }), down("orange", 9), down("orange", 12), down("blue", 20, { moving: true }), down("orange", 25), down("orange", 40), down("blue", 50, { moving: true }), down("blue", 60), down("blue", 97)];
  const last = { ...lost([]), falls, left: { blue: 0, orange: 1 } };
  assert.doesNotMatch(review(last, "blue", "human").text, /逆転|1対0/); assert.deepEqual(detailsOf(last, "blue").at(-1), "最後は1対1。97秒、橙4番の銃撃で決着");
  const mixed = [down("orange", 5), down("blue", 9, { cause: "frag" }), down("blue", 9, { cause: "frag" }), down("orange", 14), down("orange", 15), down("blue", 30), down("blue", 40), down("blue", 50)];
  const told = [review({ ...last, falls: mixed }, "blue", "human").text, ...detailsOf({ ...last, falls: mixed }, "blue")];
  assert.ok(told.length <= 3 && new Set(told).size === told.length); assert.ok(told.some((t) => /手榴弾1つで/.test(t)), told.join("/")); assert.deepEqual(detailsOf({ falls: null }, "blue"), []);
});

test("1つの爆発で敵と味方が倒れた時は、全員を数え終えてから、逆転や1対1を決める", () => {
  const down = (side, t, more = {}) => fall({ t, side, by: { side: side === "blue" ? "orange" : "blue", number: 4 }, ...more }), boom = { cause: "frag", blast: 7, by: { side: "orange", number: 3 } };
  // 5対4 → 橙の手榴弾で青2人と橙1人 → 3対3。4対3になった瞬間は無い
  const even = [down("orange", 5), down("blue", 20, boom), down("blue", 20, boom), down("orange", 20, { ...boom, own: true }), down("blue", 30), down("blue", 40), down("blue", 50)];
  const last = { ...lost([]), falls: even, left: { blue: 0, orange: 3 } };
  assert.equal(review(last, "blue", "human").text, "30秒、橙4番の銃撃で3対2に逆転");
  // 1対2から、青の手榴弾で橙2人が同時に倒れて決着
  const blue = { cause: "frag", blast: 9, by: { side: "blue", number: 1 } }, two = [...[1, 2, 3, 4].map((t) => down("blue", t)), ...[5, 6, 7].map((t) => down("orange", t)), down("orange", 30, blue), down("orange", 30, blue)];
  assert.doesNotMatch(detailsOf({ ...last, falls: two, winner: "blue", left: { blue: 1, orange: 0 } }, "blue").join("/"), /1対1/);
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
      for (const t of detailsOf(last, side)) { assert.ok([...t].length <= 40 && t !== text, t); assert.doesNotMatch(t, /undefined|NaN/); }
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
