// 実況: 場面の選び方、続けて起きた時の選び方、番号から文を組み立て直せること、伏せた情報が混ざらないこと。
import test from "node:test";
import assert from "node:assert/strict";
import { Commentator, SCENES, allLines, lineOf, secondsOf } from "../src/commentary.js";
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
  assert.equal(see(35, ...kill("blue")), "first blue", "最初のひとりは、言い方を変える");
  assert.equal(see(40, ...kill("blue")), "die blue");
  assert.equal(see(45, ...kill("blue", 2)), "last blue");
  assert.equal(see(55, ...kill("orange", 4)), "duel both");
  assert.equal(see(RULES.timeLimit - 20), "hurry both");
  assert.equal(see(RULES.timeLimit - 10), null);
  b.result = { winner: "orange" };
  const end = see(RULES.timeLimit);
  assert.equal(end, "win orange"); assert.equal(see(RULES.timeLimit), null, "決着は1回だけ");
});

test("狙い撃ちは、当たった時だけ、倒れたことより先に読む", () => {
  const { see, kill } = field(), shot = (id, what, sniped) => ["shot", id, 0, 0, 0, what, sniped];
  assert.equal(see(4, shot(1, "body", false)), null, "ふつうの弾は読まない");
  assert.equal(see(5, shot(1, "wall", true)), null, "外れたら読まない");
  assert.equal(see(6, shot(11, "body", true), ...kill("blue")), "snipe orange");
});

test("試合の途中の文に、決着と読める言い方を入れない", () => {
  for (const [scene, { lines, num = [], at = [] }] of Object.entries(SCENES)) if (!["win", "draw"].includes(scene)) for (const text of [...lines, ...num, ...at]) assert.doesNotMatch(text, /決着|決めたのは|これで決ま|勝負あり|勝利|の勝ち|勝った|引き分け|終了|おしまい/, `${scene}: ${text}`);
});

test("同時に倒れた時と、大差がついた時は、言い方を変える", () => {
  const { see, kill } = field();
  assert.equal(see(5, ...kill("blue"), ...kill("orange")), "clash both");
  assert.equal(see(12, ...kill("orange", 2)), "multi orange");
  assert.equal(see(19, ...kill("orange")), "last orange", "大差より、残りひとりが大事");
  const late = field();
  late.see(5, ...late.kill("orange")); assert.equal(late.see(12, ...late.kill("orange")), "die orange");
  assert.equal(late.see(19, ...late.kill("orange")), "rout blue"); assert.equal(late.see(24, ...late.kill("blue")), "die blue");
  late.see(24.5, ...late.kill("orange")); assert.equal(late.see(27.5), null, "前の文を読む間に、古くなった");
});

test("8秒ほど読む文がなければ、人数と時間から戦況を読む", () => {
  const { see, kill } = field();
  assert.equal(see(6), null); assert.equal(see(12), "even both"); assert.equal(see(16), null);
  assert.equal(see(24), "early both"); assert.equal(see(30, ...kill("blue")), "first blue");
  assert.equal(see(42), "ahead orange"); assert.equal(see(54), "ahead orange", "序盤でも後半でもなければ、人数を読む");
  assert.equal(see(66), "ahead orange"); assert.equal(see(78), "late both"); assert.equal(see(90), "ahead orange");
  assert.equal(see(101), "hurry both"); assert.equal(see(115), "ahead orange", "残りわずかの後は、時間を読まない");
});

test("人数の多い側が入れ替わった時だけ、逆転と読む", () => {
  const { see, kill } = field();
  assert.equal(see(5, ...kill("blue")), "first blue","最初のリードは逆転ではない");
  assert.equal(see(15, ...kill("orange")), "die orange", "並んだだけでは逆転ではない");
  assert.equal(see(25, ...kill("orange")), "flip blue");
  assert.equal(see(26.5, ...kill("blue", 2)), null, "前の文を読んでいる");
  assert.equal(see(27, ...kill("orange")), null); assert.equal(see(28.4), null, "待つ間に並び直されたら、逆転とは読まない");
});

test("続けて起きたら大事な方だけを、前の文が終わってから読む。古くなったら読まない", () => {
  const { b, see, kill } = field();
  assert.equal(see(5, ["wall", 50, "blue"], ...kill("blue"), ["throw", 11, 99, "frag"]), "first blue");
  assert.equal(see(7.1, ["throw", 1, 99, "frag"]), null); assert.equal(see(7.2, ["wall", 51, "orange"]), null);
  assert.equal(see(8.2), "frag blue", "土のうより手榴弾を残す");
  assert.equal(see(8.5, ["wall", 52, "blue"]), null); assert.equal(see(12), null, "1.2秒より前の出来事は捨てる");
  see(20, ["wall", 53, "blue"]); b.result = { winner: null };
  assert.equal(see(20.1), "draw both", "決着だけは、読んでいる途中でも出す");
});

test("大事なことが起きたら、読んでいる途中でも読み替える。同じくらいのことでは止めない", () => {
  const { b, c, see, kill } = field(), at = (time, ...events) => { b.time = time; return c.watch(b, events); };
  assert.equal(at(5, ["throw", 1, 99, "frag"]).quick, false);
  const out = at(6, ...kill("blue")); assert.match(out.lines[0].id, /-first-blue-/); assert.deepEqual([out.quick, out.cut], [true, false]);
  assert.equal(see(6.5, ...kill("orange")), null, "倒れた文を、次の倒れた文では止めない");
  assert.equal(at(20, ...kill("blue", 3)).quick, false);
  assert.equal(at(20.5, ["throw", 1, 99, "frag"]), null);
});

test("番号と場所は、確かに分かる時だけ入れる。番号を読む文には、声の札を付けない", () => {
  const { field: map } = new Battle(), say = (x, z, matchNo, what = map) => {
    const units = [1, 2, 3].map((n) => ({ id: n, side: "blue", number: n, dead: n === 2, x, z })), b = { time: 9, units: [...units, ...units.map((u) => ({ ...u, id: u.id + 9, side: "orange", dead: false }))], field: what, alive: (s) => b.units.filter((u) => u.side === s && !u.dead) };
    const c = new Commentator(matchNo); c.watch(b, []); c.fallen = true;
    return c.watch(b, [["die", 2, 0, 0]]).lines[0];
  };
  const seen = (...at) => [1, 2, 3, 4, 5, 6].map((n) => say(...at.slice(0, 2), n, at[2]));
  const near = seen(-0.02, -1.02), far = seen(0, -0.2), none = seen(-0.02, -1.02, null);
  assert.ok(near.some((l) => /箱/.test(l.text))); assert.ok(near.some((l) => /2番/.test(l.text) && !("tone" in l)));
  for (const l of [...far, ...none]) assert.doesNotMatch(l.text, /箱|本の|カップ|びん/);
  for (const l of [...near, ...far]) assert.deepEqual(lineOf(l.id), l);
});

test("試合ごとに言い方の順が変わり、一巡するまで同じ文に戻らない", () => {
  const n = SCENES.snipe.lines.length, of = (match) => Array.from({ length: n }, (_, i) => lineOf(`${match}-snipe-blue-${i + 1}`).text);
  for (let m = 1; m < 30; m++) assert.equal(new Set(of(m)).size, n);
  assert.ok(new Set(Array.from({ length: 20 }, (_, m) => of(m + 1).join())).size >= 10);
});

test("文は短く、番号だけから同じ文を組み立て直せる", () => {
  const all = allLines().map((x) => x.text), made = new Set(all);
  assert.equal(made.size, all.length, "同じ文を2回作らない"); assert.ok(all.length <= 300 && all.join("").length <= 6000, `合計 ${all.length}文 ${all.join("").length}字`);
  for (const line of allLines()) {
    assert.ok([...line.text].length <= 25, line.text); assert.doesNotMatch(line.text, /[◯●#△]|undefined/); assert.deepEqual(lineOf(line.id), line);
    assert.equal("tone" in line, !/[0-9]/.test(line.text), "数字を読む文には、声の札を付けない");
  }
  for (const [scene, { lines }] of Object.entries(SCENES)) {
    assert.ok(lines.length >= 2);
    const sides = lines.some((x) => /[◯●]/.test(x)) ? ["blue", "orange"] : ["both"];
    for (const i of lines.keys()) for (const side of sides) {
      const line = lineOf(`0-${scene}-${side}-${i}`);
      assert.deepEqual(Object.keys(line), ["id", "voice", "text", "tone"]); assert.equal(line.voice, "host"); assert.equal(line.tone, "excited"); assert.ok(made.has(line.text), "先に作っておく文に入っている"); assert.ok([...line.text].length <= 25, line.text); assert.doesNotMatch(line.text, /[◯●0-9０-９]/); assert.ok(secondsOf(line.text) < 4.5);
    }
  }
  assert.notEqual(lineOf("1-die-blue-1").text, lineOf("1-die-blue-2").text, "続けて同じ言い方にしない");
  for (const id of ["", "1-die-both-1", "1-die-both-2", "1-hurry-blue-1", "1-constructor-blue-1", "1-die-blue-1x", "x-die-blue-1", "1-die-blue-99999", "1-die-blue-1-n6", "1-die-blue-1-n0", "1-die-blue-1-pdesk", "1-die-blue-1-pconstructor", "1-smoke-blue-1-n1", "1-win-blue-1-pbox", "1-die-blue-1-n1-pbox"]) assert.equal(lineOf(id), null, id);
});

test("狙い撃ちの準備・行き先・作戦が違っても、実況は同じ", () => {
  const talk = (hide) => {
    const battle = new Battle({ seed: 7 }), sides = ["blue", "orange"].map((s) => new Commander(battle, s, DEFAULT_PLAN)), c = new Commentator(1), said = [];
    while (!battle.result) {
      for (const x of sides) x.step(); battle.step();
      if (battle.tick % 2 && !battle.result) continue;
      const units = battle.units.map(({ id, side, dead, number, x, z }) => ({ id, side, dead, number, x, z })), nades = battle.nades.map(({ id, x, z }) => ({ id, x, z }));
      const shown = { time: battle.time, result: battle.result, units, nades, field: battle.field, alive: (s) => units.filter((u) => u.side === s && !u.dead) };
      const out = c.watch(hide ? shown : battle, battle.takeEvents());
      if (out) said.push(...out.lines.map((l) => l.id));
    }
    return said;
  };
  const said = talk(false);
  assert.ok(said.length > 5); assert.deepEqual(said, talk(true)); assert.match(said.at(-1), /-(win|draw)-/);
});
