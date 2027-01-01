// 結果の紙に出す、前の試合と比べた記録。
import test from "node:test";
import assert from "node:assert/strict";
import { beat, progress } from "../public/ladder.js";
import { record } from "../public/result.js";

const store = (text = null) => ({ text, getItem() { return this.text; }, setItem(_, v) { this.text = v; } });
const game = (matchNo, won, left = 1, kills = 5) => ({ matchNo, sides: { blue: { kind: "human" }, orange: { kind: "program" } }, last: { winner: won ? "blue" : "orange", left: { blue: left, orange: 0 }, sides: { blue: { kills }, orange: { kills: 0 } }, falls: Array.from({ length: kills }, () => ({ t: 1, side: "orange", by: { side: "blue", number: 3 } })) } });

test("記録: 連勝を数え、同じ結果を開き直しても増えない。間に別の部屋の試合があっても同じ", () => {
  const s = store(); assert.equal(record(game(1, true), "blue", "a", s), null, "最初は比べる物が無い");
  assert.equal(record(game(1, true), "blue", "b", s), "2連勝中！"); assert.doesNotMatch(record(game(1, true), "blue", "a", s), /連勝/);
  assert.equal(JSON.parse(s.text).kills[3], 10); assert.equal(JSON.parse(s.text).games.length, 2);
  for (let i = 2; i < 45; i++) record(game(i, true), "blue", "b", s);
  assert.equal(record(game(45, true), "blue", "b", s), "46連勝中！"); assert.equal(record(game(45, true), "blue", "b", s), "46連勝中！");
  const { text } = s; assert.equal(record(game(1, true), "blue", "a", s), null, "30試合より前の結果を開いても"); assert.equal(s.text, text, "数え直さない");
});

test("記録: 負けた時は、前より良くなった所か、兵士の通算を言う", () => {
  const s = store(); record(game(1, false, 0, 1), "blue", "a", s);
  assert.equal(record(game(2, false, 0, 3), "blue", "a", s), "前の試合より2人多く倒した");
  assert.equal(record(game(3, false, 0, 3), "blue", "a", s), "3番の兵士は、これまでに合わせて7人を倒している");
});

test("記録: 同じ相手に負けたすぐ後は、前に最初に倒れた兵士が、今回どうなったかを言う", () => {
  // falls: [兵士の番号, 倒れた時刻]
  const play = (matchNo, won, falls, rival = 2) => { const g = game(matchNo, won, won ? 5 - falls.length : 0, 0); g.sides.orange.rival = rival; g.last.falls = falls.map(([number, t]) => ({ t, side: "blue", number, by: { side: "orange", number: 1 } })); return g; };
  const next = (...second) => { const s = store(); record(play(1, false, [[3, 12.4], [1, 20]]), "blue", "a", s); return record(...second, s); };
  assert.equal(next(play(2, true, [[1, 9]]), "blue", "a"), "前は12秒で倒れた3番が、最後まで残った");
  assert.equal(next(play(2, false, [[1, 9], [3, 31]]), "blue", "a"), "前は12秒で倒れた3番が、31秒まで持ちこたえた");
  assert.equal(next(play(2, false, [[1, 9], [3, 18]]), "blue", "a"), null, "少し延びただけでは言わない");
  for (const [g, room] of [[play(2, true, [[1, 9]], 3), "a"], [play(3, true, [[1, 9]]), "a"], [play(2, true, [[1, 9]]), "b"], [play(2, true, [[1, 9]], null), "a"]]) assert.doesNotMatch(next(g, "blue", room) ?? "", /3番/, "別の相手・続きでない試合・別の部屋");
});

test("記録: 保存した物が壊れていても、保存できなくても、止まらない", () => {
  for (const text of ['{"games":{}}', "[]", "3", '{"games":[null,1],"kills":{"3":"x"}}']) assert.doesNotThrow(() => record(game(1, true), "blue", "a", store(text)));
  assert.equal(record(game(1, true), "blue", "a", store("{")), null); assert.equal(record(game(1, true), "blue", "a", undefined), null);
  assert.equal(record(game(1, true), null, "a", store()), null, "観戦では出さない");
});

test("記録と勝ち抜き: 保存場所を触っただけで断られるブラウザでも、止まらない", (t) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage"); t.after(() => (before ? Object.defineProperty(globalThis, "localStorage", before) : delete globalThis.localStorage));
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("SecurityError"); } });
  assert.equal(record(game(1, true), "blue", "a"), null); assert.equal(record(game(1, true), null, "a"), null); assert.equal(progress().at, 0); assert.doesNotThrow(() => beat(0, "a", 1));
});
