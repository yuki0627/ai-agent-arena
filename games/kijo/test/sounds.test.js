// 効果音: 一覧と合成音がそろっていること、撃ち合いで銃声が下がること、切っている間は鳴らないこと。
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { MIX, SYNTH, createPlayer, createSounds } from "../public/sounds.js";

test("一覧の音には、全部に合成音と音量の決まりがある", async () => {
  const list = JSON.parse(await readFile(new URL("../sfx.json", import.meta.url), "utf8")), names = list.map((x) => x.name);
  assert.equal(new Set(names).size, names.length);
  for (const x of list) { assert.ok(x.scene && x.sound && x.seconds > 0, x.name); assert.match(x.name, /^[a-z-]+$/); }
  assert.deepEqual(Object.keys(MIX).sort(), Object.keys(SYNTH).sort());
  assert.deepEqual(names.filter((n) => !MIX[n]), []); assert.deepEqual(Object.keys(MIX).filter((n) => !names.includes(n) && !n.startsWith("ui-")), []);
});

test("撃ち合いが続くほど、銃声1発を小さくする", () => {
  const heard = [], s = createSounds({ play: (name, o) => heard.push([name, o]) });
  for (let i = 0; i < 12; i++) s.gun(i % 2 ? "b" : "o", 1, 0.2);
  assert.deepEqual(heard.slice(0, 2).map((x) => x[0]), ["gun-orange", "gun-blue"]);
  assert.ok(heard[11][1].gain < heard[0][1].gain * 0.6); assert.equal(heard[0][1].pan, 0.2);
});

test("最初から鳴るのは観戦画面だけ。間隔と同時の数を守り、実況の間は小さくする", (t) => {
  const dom = new JSDOM("", { url: "https://kijo.test/" }), ducked = [], param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime(v) { ducked.push(v); } });
  const node = () => ({ gain: param(), frequency: param(), Q: param(), pan: param(), threshold: param(), ratio: param(), connect() {}, disconnect() {}, start() {}, stop() {} });
  class Context { state = "running"; currentTime = 0; sampleRate = 100; destination = {}; createBuffer() { return { getChannelData: () => new Float32Array(200) }; } }
  for (const n of ["Gain", "BiquadFilter", "BufferSource", "Oscillator", "DynamicsCompressor", "StereoPanner"]) Context.prototype[`create${n}`] = node;
  dom.window.AudioContext = Context;
  let now = 0; const old = { window: globalThis.window, localStorage: Object.getOwnPropertyDescriptor(globalThis, "localStorage"), add: globalThis.addEventListener };
  globalThis.window = dom.window; Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true, writable: true }); globalThis.addEventListener = (...a) => dom.window.addEventListener(...a);
  t.after(() => { globalThis.window = old.window; globalThis.addEventListener = old.add; if (old.localStorage) Object.defineProperty(globalThis, "localStorage", old.localStorage); else delete globalThis.localStorage; });
  t.mock.method(performance, "now", () => now); t.mock.timers.enable({ apis: ["setTimeout"] });

  let talk = false; const host = createPlayer({ audience: true, talking: () => talk }), guest = createPlayer({ audience: false });
  assert.equal(host.play("boom"), false, "押すまでは鳴らない"); dom.window.dispatchEvent(new dom.window.Event("click"));
  assert.equal(guest.play("boom"), false); assert.equal(guest.toggle(), true); assert.equal(guest.play("boom"), true);
  assert.equal(host.play("boom"), true); assert.equal(host.play("boom"), false, "続けては鳴らさない");
  now = 200; talk = true; assert.equal(host.play("boom"), true); assert.ok(ducked.at(-1) < 0.5); now = 400; assert.equal(host.play("boom"), false, "同時に2つまで");
  t.mock.timers.tick(2000); assert.equal(host.play("boom"), true); now = 9000;
  for (const name of Object.keys(MIX)) assert.equal(host.play(name), true, name);
  host.toggle(); now = 20000; assert.equal(host.play("start"), false);
});
