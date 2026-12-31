// 実況: 場面の選び方、続けて起きた時の選び方、番号から文を組み立て直せること、伏せた情報が混ざらないこと。
import test from "node:test";
import assert from "node:assert/strict";
import { Commentator, SCENES, lineOf, secondsOf } from "../src/commentary.js";
import { Battle } from "../public/shared/battle.js";
import { Commander } from "../public/shared/commander.js";
import { DEFAULT_PLAN } from "../public/shared/plan.js";
import { RULES } from "../public/shared/rules.js";

// 時間と人数だけを自由に決められる、試合の代わり
function field() {
  const units = ["blue", "orange"].flatMap((side, k) => Array.from({ length: RULES.soldiers }, (_, i) => ({ id: k * 10 + i + 1, side, dead: false })));
  const b = { time: 0, result: null, units, alive: (side) => units.filter((u) => !u.dead && u.side === side) }, c = new Commentator(1);
  const scene = (out) => out && out.lines[0].id.split("-").slice(1, 3).join(" ");
  assert.equal(scene(c.watch(b, [])), "start both");
  return { b, c, see: (time, ...events) => { b.time = time; return scene(c.watch(b, events)); }, kill: (side, n = 1) => b.alive(side).slice(0, n).map((u) => { u.dead = true; return ["die", u.id, 0, 0]; }) };
}

test("道具・倒れた兵士・残りひとり・一騎打ち・残り時間・決着を読む", () => {
  const { b, see, kill } = field();
  assert.equal(see(5, ["throw", 1, 99, "frag"]), "frag blue");
  assert.equal(see(15, ["throw", 11, 99, "smoke"]), "smoke orange");
  assert.equal(see(25, ["wall", 50, "orange"]), "wall orange");
  assert.equal(see(35, ...kill("blue")), "die blue");
  assert.equal(see(45, ...kill("blue", 3)), "last blue");
  assert.equal(see(55, ...kill("orange", 4)), "duel both");
  assert.equal(see(RULES.timeLimit - 20), "hurry both");
  assert.equal(see(RULES.timeLimit - 10), null);
  b.result = { winner: "orange" };
  const end = see(RULES.timeLimit);
  assert.equal(end, "win orange"); assert.equal(see(RULES.timeLimit), null, "決着は1回だけ");
});

test("人数の多い側が入れ替わった時だけ、逆転と読む", () => {
  const { see, kill } = field();
  assert.equal(see(5, ...kill("blue")), "die blue", "最初のリードは逆転ではない");
  assert.equal(see(15, ...kill("orange")), "die orange", "並んだだけでは逆転ではない");
  assert.equal(see(25, ...kill("orange")), "flip blue");
  assert.equal(see(25.5, ...kill("blue", 2)), null, "前の文を読んでいる");
  assert.equal(see(26, ...kill("orange")), null); assert.equal(see(28.4), null, "待つ間に並び直されたら、逆転とは読まない");
});

test("続けて起きたら大事な方だけを、前の文が終わってから読む。古くなったら読まない", () => {
  const { b, see, kill } = field();
  assert.equal(see(5, ["wall", 50, "blue"], ...kill("blue"), ["throw", 11, 99, "frag"]), "die blue");
  assert.equal(see(5.1, ["throw", 1, 99, "frag"]), null); assert.equal(see(5.2, ["wall", 51, "orange"]), null);
  assert.equal(see(7.9), "frag blue", "土のうより手榴弾を残す");
  assert.equal(see(8, ["wall", 52, "blue"]), null); assert.equal(see(12), null, "3秒より前の出来事は捨てる");
  see(20, ["wall", 53, "blue"]); b.result = { winner: null };
  assert.equal(see(20.1), "draw both", "決着だけは、読んでいる途中でも出す");
});

test("文は短く、名前や数字を含まず、番号だけから同じ文を組み立て直せる", () => {
  for (const [scene, { lines }] of Object.entries(SCENES)) {
    assert.ok(lines.length >= 2);
    for (const [i, text] of lines.entries()) for (const side of /[◯●]/.test(text) ? ["blue", "orange"] : ["both"]) {
      const line = lineOf(`0-${scene}-${side}-${i}`);
      assert.equal(line.voice, "host"); assert.ok([...line.text].length <= 25, line.text); assert.doesNotMatch(line.text, /[◯●0-9０-９]/); assert.ok(secondsOf(line.text) < 4.5);
    }
  }
  assert.notEqual(lineOf("1-die-blue-1").text, lineOf("1-die-blue-2").text, "続けて同じ言い方にしない");
  for (const id of ["", "1-die-both-1", "1-constructor-blue-1", "1-die-blue-1x", "x-die-blue-1", "1-die-blue-99999"]) assert.equal(lineOf(id), null, id);
});

test("狙い撃ちの準備・行き先・作戦が違っても、実況は同じ", () => {
  const talk = (hide) => {
    const battle = new Battle({ seed: 7 }), sides = ["blue", "orange"].map((s) => new Commander(battle, s, DEFAULT_PLAN)), c = new Commentator(1), said = [];
    while (!battle.result) {
      for (const x of sides) x.step(); battle.step();
      if (battle.tick % 2 && !battle.result) continue;
      const shown = { time: battle.time, result: battle.result, units: battle.units.map(({ id, side, dead }) => ({ id, side, dead })), alive: (s) => battle.alive(s) };
      const out = c.watch(hide ? shown : battle, battle.takeEvents());
      if (out) said.push(...out.lines.map((l) => l.id));
    }
    return said;
  };
  const said = talk(false);
  assert.ok(said.length > 5); assert.deepEqual(said, talk(true)); assert.match(said.at(-1), /-(win|draw)-/);
});
