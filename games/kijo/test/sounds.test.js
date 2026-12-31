// 効果音: 一覧と音声ファイルがそろっていること、種類を順番に選ぶこと、撃ち合いで銃声が下がること、間隔と同時の数、画面の合図。
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { AIR, LAP, LONG, createAir } from "../public/air.js";
import { MIX, createSounds } from "../public/sounds.js";

const file = (path) => new URL(`../${path}`, import.meta.url);
const clock = (t) => { const c = { now: 0 }; t.mock.method(performance, "now", () => c.now); return c; };
const recorder = (on = () => true) => { const heard = []; return { heard, play: (name, o) => { if (!on()) return false; heard.push([name, o]); return true; } }; };

test("一覧・音声ファイル・鳴らし方の決まりが、1対1でそろう。合計は1MB以内", async () => {
  const list = JSON.parse(await readFile(file("sfx.json"), "utf8")), names = Object.keys(list).sort(), files = (await readdir(file("public/sfx/"))).sort();
  assert.deepEqual(files, names.map((n) => `${n}.mp3`).sort());
  assert.deepEqual([...Object.values(AIR), ...Object.entries(MIX).flatMap(([n, [, , , kinds]]) => (kinds ? Array.from({ length: kinds }, (_, i) => `${n}-${i + 1}`) : [n]))].sort(), names);
  const sizes = await Promise.all(files.map(async (n) => (await stat(file(`public/sfx/${n}`))).size));
  assert.ok(sizes.every((n) => n > 500)); assert.ok(sizes.reduce((a, b) => a + b) <= 1_000_000);
  for (const [name, x] of Object.entries(list)) assert.ok(x.source && x.scene && x.synth, name);
});

test("環境音: 終わる前に、同じ音をちょうど重ねて流し続ける。切ったら止まり、入れたら、戦場が替わったら、はじめから鳴らす", async (t) => {
  const { DESK_IDS } = await import("../public/shared/desks.js").then(({ DESKS }) => ({ DESK_IDS: Object.keys(DESKS) }));
  assert.deepEqual(Object.keys(AIR).sort(), DESK_IDS.sort(), "どの戦場にも、環境音がある");
  const c = clock(t), air = createAir(), state = { on: true, open: true, ready: true, shown: true, stops: 0 }, heard = [];
  const sfx = { on: () => state.on, open: () => state.open, stop() { state.stops++; }, play(name, { delay = 0 }) { if (!state.shown) return false; if (state.ready) heard.push([name, c.now + delay * 1000]); else air.synth[name](); return true; } };
  const pass = (seconds, desk) => { for (let i = 0; i < seconds * 4; i++) { air.tick(sfx, desk); c.now += 250; } };
  state.ready = false; pass(3, "night"); assert.equal(heard.length, 0, "mp3 が読み込めるまで、別の音を鳴らさない");
  state.ready = true; pass(LONG * 4, "night"); assert.ok(heard.length >= 4 && heard.every(([n]) => n === "air-night"));
  for (let i = 1; i < heard.length; i++) assert.equal(Math.round(heard[i][1] - heard[i - 1][1]), (LONG - LAP) * 1000, "重なる長さが、いつも同じ");
  heard.length = 0; state.on = false; pass(5, "night"); assert.equal(heard.length, 0); state.on = true; pass(1, "night"); assert.equal(heard.length, 1, "入れたら、すぐに鳴る");
  pass(1, "workshop"); assert.deepEqual([state.stops, heard.at(-1)[0]], [1, "air-workshop"], "前の戦場の音を止めてから鳴らす");
  heard.length = 0; air.again(); pass(1, "workshop"); assert.equal(heard.length, 1, "場面の変わり目で全部止めた後");
  heard.length = 0; state.shown = false; pass(LONG * 2, "workshop"); assert.equal(heard.length, 0); state.shown = true; pass(1, "workshop"); assert.equal(heard.length, 1, "隠れたタブから戻った時");
});

test("環境音: 画面を離れた時と、端末が音を止めた時は、鳴っている分を必ず止める。戻ったら、1つだけ鳴らす", (t) => {
  const c = clock(t), air = createAir(), state = { open: true, hidden: false }; let live = [], stops = 0;
  const sfx = { on: () => true, open: () => state.open, stop() { stops++; live = []; }, play(name, { delay = 0 }) { if (state.hidden || !state.open) return false; live.push(c.now + (delay + LONG) * 1000); return true; } };
  const pass = (seconds) => { for (let i = 0; i < seconds * 4; i++) { air.tick(sfx, "night"); c.now += 250; live = live.filter((end) => end > c.now); } };
  pass(5); assert.equal(live.length, 1); state.hidden = true; air.leave(sfx); assert.equal(live.length, 0, "離れたタブで、鳴り続けている"); pass(3); state.hidden = false; pass(3); assert.equal(live.length, 1, "重なっている");
  state.open = false; pass(1); assert.equal(live.length, 0, "止まった音が、残っている"); state.open = true; pass(3); assert.equal(live.length, 1, "重なっている");
  const before = stops; state.open = false; pass(10); assert.equal(stops, before + 1, "止めるのは1回だけ。ほかの効果音を、何度も切らない");
});

test("撃ち合いが続くほど、銃声1発を小さくする", (t) => {
  const c = clock(t), sfx = recorder(), s = createSounds(sfx);
  for (let i = 0; i < 12; i++) { s.gun(i % 2 ? "b" : "o", 1, 0.2); c.now += 60; }
  assert.deepEqual(sfx.heard.slice(0, 4).map((x) => x[0]), ["gun-orange-1", "gun-blue-1", "gun-orange-2", "gun-blue-2"]);
  assert.ok(sfx.heard.at(-1)[1].volume < sfx.heard[0][1].volume * 0.6);
});

test("種類のある音は順番に選び、高さを6%まで揺らす。1つだけの音は揺らさない", (t) => {
  const c = clock(t), sfx = recorder(), s = createSounds(sfx);
  for (let i = 0; i < 5; i++) { s.step(-0.3); c.now += 1000; }
  assert.deepEqual(sfx.heard.map((x) => x[0]), ["step-1", "step-2", "step-3", "step-4", "step-1"]);
  assert.ok(sfx.heard.every(([, o]) => Math.abs(o.rate - 1) <= 0.06)); assert.ok(new Set(sfx.heard.map(([, o]) => o.rate)).size > 1);
  s.play("start"); assert.equal(sfx.heard.at(-1)[1].rate, 1);
});

test("最短の間隔と、同時に鳴る数を守る。鳴らなかった時は数えない", (t) => {
  let on = false; const c = clock(t), sfx = recorder(() => on), s = createSounds(sfx);
  assert.equal(s.boom(0.5, 0), false, "効果音を切っている"); on = true;
  assert.equal(s.boom(0.5, 0), true); assert.equal(s.boom(0.5, 0), false, "続けては鳴らさない");
  c.now = 200; assert.equal(s.boom(), true); c.now = 400; assert.equal(s.boom(), false, "同時に2つまで");
  c.now = 3000; assert.equal(s.boom(), true);
  assert.equal(s.play("nothing"), false); assert.equal(s.play("constructor"), false);
  let beats = 0; for (let i = 0; i < 100; i++) { c.now += 100; if (s.heart()) beats++; }
  assert.ok(beats >= 9 && beats <= 12, `10秒で ${beats}回`);
});

test("戦場の絵が呼ぶ名前が、全部そろっている", async (t) => {
  const c = clock(t), sfx = recorder(), s = createSounds(sfx);
  const own = (await readdir(file("public/"))).filter((n) => n.endsWith(".js")), read = (f) => readFile(file(f), "utf8");
  const stage = (await Promise.all(own.map((n) => read(`public/${n}`)))).join("\n"), fx = await read("public/solo/kijo/fx.js");
  for (const [, name] of stage.matchAll(/sounds\.play\("([a-z-]+)"/g)) assert.ok(MIX[name], name);
  for (const [, name] of stage.matchAll(/sounds\.([a-z]+)\(/g)) assert.equal(typeof s[name], "function", name);
  for (const [, name] of fx.matchAll(/\bA\.([a-z]+)\(/g)) assert.equal(typeof s[name], "function", name);
  for (const [call, name] of [[() => s.snipe(false, 0.1), "snipe"], [() => s.snipe(true, 0.1), "crit"], [() => s.rise(), "rise"],[() => s.tick("wall", 1, 0), "impact-1"], [() => s.play("hit", { pan: 0.4 }), "hit-1"], [() => s.warn(), "warn"], [() => s.finish(), "finish"]]) {
    c.now += 5000; assert.equal(call(), true, name); assert.equal(sfx.heard.at(-1)[0], name); assert.deepEqual(Object.keys(sfx.heard.at(-1)[1]), ["volume", "rate", "delay", "pan"]);
  }
  c.now += 5000; s.gun("b", 0.6, -0.4); assert.equal(sfx.heard.at(-1)[1].pan, -0.4, "左で撃った音は、左から");
});

test("画面の合図: 狙い撃ちの準備・作戦の決まり・手榴弾の警告・最後のひとりで鳴らし、字幕を出して消す", async (t) => {
  const dom = new JSDOM("<!doctype html>"), old = globalThis.document;
  globalThis.document = dom.window.document; t.after(() => { globalThis.document = old; }); t.mock.timers.enable({ apis: ["setTimeout"] });
  const { hud } = await import("../public/hud.js"), { RULES } = await import("../public/shared/rules.js");
  const rung = [], sounds = Object.fromEntries(["ready", "rule", "warn", "heart"].map((n) => [n, () => rung.push(n)]));
  const view = (kind) => ({ wins: { blue: 0, orange: 0 }, sides: { blue: { name: "A", kind, here: true }, orange: { name: "B", kind: "program" } }, mine: { plan: { rules: [{ when: "w", do: "d" }] } } });
  const frame = (at, alive = [5, 5], nades = []) => ({ t: at, nades, items: { blue: RULES.items, orange: RULES.items }, units: [0, 1].flatMap((side) => Array.from({ length: 5 }, (_, i) => [side * 5 + i, side, 0, 0, 0, 0, 0, 0, i < alive[side] ? 3 : 0])) });
  const stage = { aim: null, nades: new Map(), anySight: () => true, list: () => [{ x: 0, z: 0 }] }, make = (me, kind) => { const H = hud({ me, sounds, onarm() {} }); H.state(view(kind)); H.begin(view(kind)); return H; };

  const H = make("blue", "human");
  H.frame(frame(1), stage); assert.deepEqual(rung, [], "始まった時は鳴らさない");
  H.mine({ aim: { readyAt: 9 }, log: [] }); H.frame(frame(2), stage); H.frame(frame(9.1), stage); H.frame(frame(9.2), stage); assert.deepEqual(rung.splice(0), ["ready"]);
  H.frame(frame(10), stage); stage.nades.set(7, { x: 0.05, z: 0.05 }); // 投げた知らせは、HUD が次の場面を受け取る前に来る。場所は、先に描画の側に入っている
  H.event("throw", { unit: { side: "orange" }, args: [7, "frag"] }, stage); assert.deepEqual(rung.splice(0), ["warn"]);
  H.event("throw", { unit: { side: "blue" }, args: [7, "frag"] }, stage); assert.deepEqual(rung, [], "味方の手榴弾では鳴らさない");
  H.frame(frame(11, [2, 1]), stage); assert.deepEqual(rung, [], "相手が最後のひとり"); H.frame(frame(12, [1, 1]), stage); assert.deepEqual(rung.splice(0), ["heart"]);
  H.frame(frame(13, [0, 1]), stage); assert.deepEqual(rung, [], "全員倒れたら止める");

  const words = H.bottom.querySelector(".caption"); assert.equal(words.hidden, true);
  H.caption({ text: "決着！" }); assert.equal(words.textContent, "決着！"); assert.equal(words.hidden, false); t.mock.timers.tick(1000); assert.equal(words.hidden, false); t.mock.timers.tick(1000); assert.equal(words.hidden, true);
  // 決着の一言は、次の試合まで残す。次の試合が始まるか、字幕を消したら、時間がたっても戻ってこない
  const late = () => { t.mock.timers.tick(9000); return words.hidden; };
  H.caption({ text: "勝負あり！" }, true); assert.equal(late(), false); H.begin(view("human")); assert.equal(late(), true);
  H.caption({ text: "勝負あり！" }, true); H.begin(view("human")); assert.equal(words.hidden, true); assert.equal(late(), true, "前の試合の一言が、次の試合に戻ってきた");
  H.caption({ text: "勝負あり！" }, true); H.caption(null); assert.equal(late(), true, "消した一言が、戻ってきた");
  H.caption({ text: "リード！" }); t.mock.timers.tick(500); H.caption({ text: "勝負あり！" }, true); assert.equal(late(), false, "前の字幕を消す時刻に、決着の一言まで消えた");
  H.caption({ text: "リード！" }); H.begin(view("human")); t.mock.timers.tick(1000); H.caption({ text: "始まりました！" }); t.mock.timers.tick(1100); assert.equal(words.hidden, false, "前の試合の字幕を消す時刻に、いまの字幕が消えた"); H.caption(null);

  const A = make("blue", "ai"), log = [{ rule: 0, at: 3 }];
  A.frame(frame(4), stage); A.mine({ aim: { readyAt: 0 }, log }); assert.deepEqual(rung, [], "開き直した直後の、まとめて届いた分では鳴らさない（場面が先に届く）");
  A.mine({ aim: { readyAt: 0 }, log }); assert.deepEqual(rung, []);
  A.mine({ aim: { readyAt: 0 }, log: [...log, { rule: 0, at: 5 }] }); assert.deepEqual(rung.splice(0), ["rule"]);
  // 倒した兵士の番号は、その兵士が画面に写っている時だけ、大きな文字で言う
  for (const [on, title] of [[true, "橙2番が青3番を倒した！"], [false, "青3番 倒れる"]]) {
    const V = make(null, "human"), by = { id: 7, side: "orange", number: 2 }; V.event("die", { unit: { side: "blue", number: 3 }, args: [0, 7] }, { ...stage, units: new Map([[7, by]]), onscreen: (u) => u === by && on });
    assert.equal(V.shout.querySelector("b").textContent, title); assert.match(V.top.textContent + V.bottom.textContent + V.shout.textContent, /橙2/, "だれが倒したかは、倒れた記録の欄で分かる");
  }
  // 「逆転！」は、並ぶか抜き返されたら、すぐ消す。もう並んでいたら、出さない
  const F = make(null, "human"), up = () => F.shout.classList.contains("show"); rung.length = 0;
  F.frame(frame(4, [3, 2]), stage); F.turn("1-flip-blue-1"); assert.equal(up(), true); F.frame(frame(4.2, [3, 2]), stage); assert.equal(up(), true); F.frame(frame(4.4, [2, 2]), stage); assert.equal(up(), false, "2対2に戻っても、逆転と出たまま");
  F.turn("1-flip-blue-2"); assert.equal(up(), false); F.frame(frame(5, [3, 2]), stage); F.turn("1-flip-blue-3"); F.big("ほかの題字", { weight: 9 }); F.frame(frame(5.2, [2, 2]), stage); assert.equal(up(), true, "ほかの題字は消さない");
  // 字幕の呼び名は、画面のほかの所とそろえる。声の文は変えない
  const line = { text: "オレンジチーム、どのうの陰！ 青チームと両チーム" }; F.caption(line); assert.equal(F.bottom.querySelector(".caption").textContent, "橙軍、土のうの陰！ 青軍と両軍"); assert.match(line.text, /どのう/);
  const S = make(null, "human"); S.frame(frame(5, [3, 1]), stage); assert.deepEqual(rung, ["heart"], "観戦では、どちらの側でも");
});
