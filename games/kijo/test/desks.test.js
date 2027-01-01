// 戦場の一覧（public/shared/desks.js）。どの戦場でも、兵士・道・実況・旗の台が、机の形と合っているか
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { makeRoom, makeServer } from "./helpers.js";
import { Battle } from "../public/shared/battle.js";
import { cellIndex } from "../public/shared/battlefield.js";
import { Commander, SKILL } from "../public/shared/commander.js";
import { DESKS, DESK_CHOICES, deskFor, isDeskChoice } from "../public/shared/desks.js";
import { SAMPLES, planFromWords } from "../public/shared/plan.js";
import { SIDES } from "../public/shared/rules.js";
import { allLines, lineOf } from "../src/commentary.js";

const ids = Object.keys(DESKS), ai = (strategy) => ({ kind: "ai", strategy });

for (const id of ids) test(`${DESKS[id].name}: 素材があり、兵士が立て、旗の台の高さが合い、どの作戦でも決着する`, () => {
  for (const f of ["desk.bin", "desk.jpg", "props.jpg", "night.jpg"]) assert.ok(existsSync(new URL(`../public/table/${DESKS[id].files}${f}`, import.meta.url)), f);
  const { field } = new Battle({ desk: id }), { flag, places } = DESKS[id];
  assert.equal(field.desk, id); assert.ok(field.spots.length > 20, "物陰が足りない");
  for (const u of new Battle({ desk: id }).units) assert.ok(field.play[cellIndex(u.x, u.z)] && field.H[cellIndex(u.x, u.z)] < 0.05, `${u.side}${u.number}の場所`);
  assert.ok(Math.abs(field.H[cellIndex(flag.x, flag.z)] - flag.top) < 0.012, `旗の台 ${field.H[cellIndex(flag.x, flag.z)]}`);
  for (const [name, x, z] of Object.values(places)) assert.ok(field.H[cellIndex(x, z)] > 0.03, `${name}が、その場所に無い`);
  for (const [i, s] of SAMPLES.entries()) {
    const b = new Battle({ seed: i + 1, desk: id }), sides = SIDES.map((side, n) => new Commander(b, side, planFromWords(SAMPLES[(i + n) % SAMPLES.length].text), SKILL.ai));
    while (!b.result) { for (const c of sides) c.step(); b.step(); }
    assert.ok(b.time > 10, `${s.name ?? i}: ${b.time}秒`);
  }
});

test("場所の名前は、戦場どうしで重ならず、その戦場にある物だけを呼ぶ", () => {
  const keys = ids.flatMap((id) => Object.keys(DESKS[id].places)); assert.equal(new Set(keys).size, keys.length);
  const made = new Set(allLines().map((l) => l.text)); for (const k of keys) assert.ok(made.has(lineOf(`1-smoke-blue-1-p${k}`).text), `${k}の声が、先に作る文に入っていない`);
  assert.equal(lineOf("1-smoke-blue-1-pnowhere"), null);
});

test("「順番に」は1試合ごとに次の戦場へ替わる。選んだ時は、ずっと同じ戦場。知らない名前は断る", () => {
  assert.deepEqual([1, 2, 3, 4].map((no) => deskFor("turn", no)), [...ids, ids[0]]); assert.equal(deskFor(undefined, 1), "night");
  assert.deepEqual([1, 2].map((no) => deskFor("workshop", no)), ["workshop", "workshop"]);
  assert.ok(DESK_CHOICES.every(([id]) => isDeskChoice(id))); for (const bad of ["", "moon", "constructor", null, 3]) assert.equal(isDeskChoice(bad), false);
});

test("部屋: 観戦の画面だけが、試合の前に戦場を替えられる。選んだ戦場は、次の試合でも続く",async () => {
  const room = await makeRoom(makeServer(), { blue: ai("攻める"), orange: ai("守る") }); await room.join("spectator");
  assert.deepEqual((await room.state("spectator")).desk, { now: "night", next: "night", choice: "turn" });
  assert.equal((await room.post("blue", "config", { desk: "workshop" })).status, 403); assert.equal((await room.post("spectator", "config", { desk: "moon" })).status, 400);
  assert.equal((await room.post("spectator", "config", { desk: "breakfast" })).status, 200); assert.equal((await room.state("blue")).desk.now, "breakfast");
  assert.equal((await room.post("spectator", "start")).status, 200); assert.equal(room.obj.battle.field.desk, "breakfast");
  room.obj.battle.time = 119.9; for (let i = 0; i < 10 && room.obj.room.phase === "playing"; i++) { room.obj.clock = Date.now() - 200; room.obj.tick(); }
  assert.equal(room.obj.room.phase, "over"); assert.equal((await room.post("spectator", "config", { desk: "workshop" })).status, 409, "結果を見ている間は、変えられない");
  assert.equal((await room.state("spectator")).desk.now, "breakfast"); await room.post("spectator", "rematch"); assert.equal(room.obj.room.phase, "playing"); assert.equal(room.obj.battle.field.desk, "breakfast");
  room.obj.stop({ phase: "over" }); // 止めないと、試合が終わるまでテストが終わらない
});
