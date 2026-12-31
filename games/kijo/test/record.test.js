// 結果の紙に出す、前の試合と比べた記録。
import test from "node:test";
import assert from "node:assert/strict";
import { record } from "../public/result.js";

const store = (text = null) => ({ text, getItem() { return this.text; }, setItem(_, v) { this.text = v; } });
const game = (matchNo, won, left = 1, kills = 5) => ({ matchNo, sides: { blue: { kind: "human" }, orange: { kind: "program" } }, last: { winner: won ? "blue" : "orange", left: { blue: left, orange: 0 }, sides: { blue: { kills }, orange: { kills: 0 } }, falls: Array.from({ length: kills }, () => ({ t: 1, side: "orange", by: { side: "blue", number: 3 } })) } });

test("記録: 連勝を数え、同じ結果を開き直しても増えない。間に別の部屋の試合があっても同じ", () => {
  const s = store(); assert.equal(record(game(1, true), "blue", "a", s), null, "最初は比べる物が無い");
  assert.equal(record(game(1, true), "blue", "b", s), "2連勝中！"); assert.doesNotMatch(record(game(1, true), "blue", "a", s), /連勝/);
  assert.equal(JSON.parse(s.text).kills[3], 10); assert.equal(JSON.parse(s.text).games.length, 2);
  for (let i = 2; i < 45; i++) record(game(i, true), "blue", "b", s);
  assert.equal(record(game(45, true), "blue", "b", s), "46連勝中！"); assert.equal(record(game(45, true), "blue", "b", s), "46連勝中！");
});

test("記録: 負けた時は、前より良くなった所か、兵士の通算を言う", () => {
  const s = store(); record(game(1, false, 0, 1), "blue", "a", s);
  assert.equal(record(game(2, false, 0, 3), "blue", "a", s), "前の試合より2人多く倒した");
  assert.equal(record(game(3, false, 0, 3), "blue", "a", s), "3番の兵士は、これまでに合わせて7人を倒している");
});

test("記録: 保存した物が壊れていても、保存できなくても、止まらない", () => {
  for (const text of ['{"games":{}}', "[]", "3", '{"games":[null,1],"kills":{"3":"x"}}']) assert.doesNotThrow(() => record(game(1, true), "blue", "a", store(text)));
  assert.equal(record(game(1, true), "blue", "a", store("{")), null); assert.equal(record(game(1, true), "blue", "a", undefined), null);
  assert.equal(record(game(1, true), null, "a", store()), null, "観戦では出さない");
});
