// 読み上げの画面側（site/voice.js）。音の出口・通信・ブラウザの声を、記録するだけの代用品に差し替える。
import t, { mock } from "node:test";
import a from "node:assert/strict";
import { JSDOM } from "jsdom";
import { WAIT_MS, createVoice } from "../site/voice.js";

const flush = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
const stages = []; // 作った画面。テストごとに黙らせないと、本物の時計で3秒後に読み終わり、後のテストの window に知らせが届く
const line = (id, text = id) => ({ id, voice: "blue", text });

// reply(line, signal) で音声の応答を決める。heard には、鳴った順に「声:文」が入る
function stage({ reply = (l) => new Response(l.id), state = "running", web = true, saved, ...options } = {}) {
  const { window } = new JSDOM("<body></body>", { url: "https://arena.test/" }), heard = [], asked = [], playing = [];
  class Context {
    constructor() { this.state = "suspended"; }
    createGain() { return { gain: { value: 1 }, connect() {} }; }
    async resume() { this.state = state; }
    async decodeAudioData(bytes) { const id = new TextDecoder().decode(bytes); if (id === "broken") throw new Error("decode"); if (id === "hang") return new Promise(() => {}); return { id, duration: 2 }; }
    createBufferSource() { const s = { connect() {}, start() { heard.push(`el:${s.buffer.id}`); playing.push(s); }, stop() { heard.push("stop"); s.onended?.(); } }; return s; }
  }
  if (web) window.AudioContext = Context;
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.speechSynthesis = { speak(u) { heard.push(`web:${u.text}`); u.onstart?.(); playing.push({ onended: () => u.onend() }); }, cancel() { heard.push("cancel"); } };
  Object.assign(globalThis, { window, document: window.document, addEventListener: window.addEventListener.bind(window) });
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: window.localStorage });
  if (saved) for (const k of ["audience", "player"]) window.localStorage.setItem(`arena-voice-${k}`, saved);
  const voice = createVoice({ audience: true, get: async (l, signal) => { asked.push(l.id); return reply(l, signal); }, ...options });
  window.document.body.append(voice.el); stages.push(voice);
  const fire = (el, type) => el.dispatchEvent(new window.Event(type, { bubbles: true })), [button, slider] = voice.el.children;
  return {
    voice, heard, asked, button, slider, window,
    touch: async () => { fire(window.document.body, "click"); await flush(); },
    press: async (key = false) => { if (key) { fire(button, "keydown"); await flush(); } else fire(button, "pointerdown"); fire(button, "click"); await flush(); },
    end: async () => { playing.shift().onended(); await flush(); },
    play: async (...lines) => { voice.play(lines); await flush(); },
  };
}
t("割り込み: cut を付けると、いまの声を止めてすぐ始める。onstart は、読み始めた文でだけ呼ぶ", async () => {
  const s = stage(), started = [], onstart = (l) => { started.push(l.id); if (l.id === "c") throw new Error("画面側の失敗"); }; mock.method(console, "error", () => {}); a.equal(s.voice.play([line("x")], { onstart }), false); await s.touch();
  a.equal(s.voice.play([line("a"), line("b")], { onstart }), true); await flush(); a.deepEqual(started, ["a"]);
  s.voice.play([line("c"), line("d")], { cut: true, onstart }); await flush(); a.deepEqual([s.heard, started], [["el:a", "stop", "el:c"], ["a", "c"]]);
});
t("after を付けた文は、前の文が早く終わっても、その長さがたつまで読まない。割り込まれたら、待つのをやめる", async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] }); const s = stage(); await s.touch(); s.voice.play([line("a"), { ...line("b"), after: 3000 }]); await flush(); await s.end(); a.deepEqual(s.heard, ["el:a"]);
  mock.timers.tick(2900); await flush(); a.deepEqual(s.heard, ["el:a"]); mock.timers.tick(200); await flush(); a.deepEqual(s.heard, ["el:a", "el:b"]); await s.end();
  s.voice.play([{ ...line("c"), after: 5000 }]); await flush(); s.voice.play([line("d")], { cut: true }); await flush(); a.deepEqual(s.heard, ["el:a", "el:b", "el:d"]);
});
t("after で長く待つ間は、読んでいないと知らせる（BGM の大きさが戻る）。読む時に、また知らせる", async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] }); const s = stage(), told = []; s.window.addEventListener("arena-voice", (e) => told.push(e.detail.speaking)); await s.touch();
  s.voice.play([{ ...line("a"), after: 3000 }]); await flush(); a.deepEqual(told, []); mock.timers.tick(3000); await flush(); a.deepEqual(told, [true]); await s.end(); a.deepEqual(told, [true, false]);
  told.length = 0; s.voice.play([line("x"), { ...line("y"), after: 3000 }]); await flush(); await s.end(); a.deepEqual(told, [true, false]); s.voice.hush(); await flush(); a.deepEqual(told, [true, false], "待っている間に止めたら、下げ直さない");
  told.length = 0; s.voice.play([{ ...line("b"), after: 300 }]); await flush(); a.deepEqual(told, [true], "短い待ちでは、上げ下げしない");
});
t("after で長く待つ間は、音声がまだ届いていなくても、BGM の大きさを戻しておく", async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] }); let give; const s = stage({ reply: () => new Promise((done) => { give = done; }) }), told = []; s.window.addEventListener("arena-voice", (e) => told.push(e.detail.speaking)); await s.touch();
  s.voice.play([{ ...line("a"), after: 3000 }]); await flush(); mock.timers.tick(2400); a.deepEqual(told, []); give(new Response("a")); await flush(); mock.timers.tick(600); await flush(); a.deepEqual([told, s.heard], [[true], ["el:a"]]);
});
t("onstart は、声が実際に出た文でだけ呼ぶ。声を出す手段がなければ呼ばない。切った時は onoff で知らせる", async () => {
  const started = [], onstart = (l) => started.push(l.id); let off = 0; const s = stage({ reply: () => new Response("{}", { status: 503 }), onoff: () => off++ }); await s.touch(); s.voice.play([line("a")], { onstart }); await flush(); a.deepEqual(started, ["a"]);
  await s.end(); delete s.window.SpeechSynthesisUtterance; s.voice.play([line("b"), line("c")], { onstart }); await flush(); a.deepEqual(started, ["a"]); await s.press(); a.equal(off, 1);
});
t.afterEach(async () => { for (const voice of stages.splice(0)) voice.hush(); await flush(); mock.timers.reset(); mock.restoreAll(); });

t("観戦画面は最初から入っていて、画面を一度押すと鳴り始める", async () => {
  const s = stage(); a.match(s.button.textContent, /画面を押すと/); await s.play(line("a")); a.deepEqual(s.asked, []);
  await s.touch(); a.match(s.button.textContent, /ON/); await s.play(line("b")); a.deepEqual(s.heard, ["el:b"]);
});
t("プレイヤーの画面は切ってあり、押した時だけ鳴る", async () => {
  const s = stage({ audience: false }); await s.touch(); await s.play(line("a")); a.deepEqual([s.asked, s.heard], [[], []]); a.match(s.button.textContent, /OFF/); a.ok(s.slider.hidden);
  await s.press(); await s.play(line("b")); a.deepEqual(s.heard, ["el:b"]);
});
t("「画面を押すと声が出ます」のボタンを押すと、切れずに鳴る。もう一度押すと切れて止まる", async () => {
  const s = stage({ hello: line("hello") }); await s.press(); a.match(s.button.textContent, /ON/); a.deepEqual(s.heard, ["el:hello"]);
  await s.press(); a.match(s.button.textContent, /OFF/); a.deepEqual(s.heard, ["el:hello", "stop"]);
});
t("押している途中（pointerdown）では表示を変えず、押すつもりのボタンをずらさない。キーで押しても鳴る", async () => {
  const s = stage({ hello: line("hello") }), before = s.button.textContent; s.window.document.body.dispatchEvent(new s.window.Event("pointerdown", { bubbles: true })); await flush(); a.equal(s.button.textContent, before);
  await s.press(true); a.match(s.button.textContent, /ON/); a.deepEqual(s.heard, ["el:hello"]);
});
t("同じ場面の文は、重ならずに順番に読む", async () => {
  const s = stage(); await s.touch(); await s.play(line("a"), line("b")); a.deepEqual(s.heard, ["el:a"]); await s.end(); a.deepEqual(s.heard, ["el:a", "el:b"]);
});
t("試合に遅れたら、まだ読んでいない古い文を捨てて、最新の場面へ進む", async () => {
  const s = stage(); await s.touch(); await s.play(line("a"), line("b")); await s.play(line("c")); await s.play(line("d")); await s.end(); a.deepEqual(s.heard, ["el:a", "el:d"]);
});
t("失敗した文だけをブラウザの声で読む。壊れた音声でも止まらない", async () => {
  const s = stage({ reply: (l) => (l.id === "ng" ? Response.json({ error: { code: "http_500" } }, { status: 503 }) : new Response(l.id)) }); await s.touch();
  await s.play(line("ng"), line("broken"), line("c")); await s.end(); await s.end(); a.deepEqual(s.heard, ["web:ng", "web:broken", "el:c"]);
});
t("キーがない・上限の時は、1分間は取りに行かずにブラウザの声で読む", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1e12 }); const s = stage({ reply: () => Response.json({ error: { code: "daily_limit" } }, { status: 503 }) }); await s.touch();
  for (const id of ["a", "b"]) { await s.play(line(id)); await s.end(); } a.deepEqual([s.asked, s.heard], [["a"], ["web:a", "web:b"]]);
  mock.timers.tick(60001); await s.play(line("c")); a.deepEqual(s.asked, ["a", "c"]);
});
t("遅い時は待ちきらずにブラウザの声で読み、後から届いても二重に鳴らさない", async () => {
  mock.timers.enable({ apis: ["setTimeout"] }); let late; const s = stage({ reply: (_, signal) => new Promise((ok, ng) => { late = () => ok(new Response("late")); signal.addEventListener("abort", () => ng(new Error("abort"))); }) });
  await s.touch(); await s.play(line("a")); a.deepEqual(s.heard, []); mock.timers.tick(WAIT_MS); await flush(); a.deepEqual(s.heard, ["web:a"]); late(); await flush(); a.deepEqual(s.heard, ["web:a"]);
});
t("試合が速くても無音にならず、読まずに捨てた文の音声は取りに行かない", async () => {
  let ok; const s = stage({ reply: (l) => (l.id === "slow" ? new Promise((r) => { ok = () => r(new Response("slow")); }) : new Response(l.id)) }); await s.touch();
  await s.play(line("slow")); await s.play(line("b")); await s.play(line("c")); ok(); await flush(); a.deepEqual(s.heard, ["el:slow"]); await s.end(); a.deepEqual([s.heard, s.asked], [["el:slow", "el:c"], ["slow", "c"]]);
});
t("音声の読み取りが終わらない時も、待ちきらずにブラウザの声で読む。切れば、待つのをやめる", async () => {
  mock.timers.enable({ apis: ["setTimeout"] }); const s = stage(); await s.touch();
  await s.play(line("hang"), line("b")); mock.timers.tick(WAIT_MS); await flush(); a.deepEqual(s.heard, ["web:hang"]); await s.end(); a.deepEqual(s.heard, ["web:hang", "el:b"]); await s.end();
  await s.play(line("hang")); await s.press(); await s.press(); await s.play(line("c")); a.deepEqual(s.heard, ["web:hang", "el:b", "el:c"]);
});
t("人が書いた文（local）は、サーバーへ取りに行かずにブラウザの声で読む", async () => {
  const s = stage(); await s.touch(); await s.play(line("a"), { ...line("ひとこと"), local: true }); await s.end(); a.deepEqual([s.heard, s.asked], [["el:a", "web:ひとこと"], ["a"]]);
});
t("終わりの通知が来なくても、前の音を止めてから次の文へ進む", async () => {
  mock.timers.enable({ apis: ["setTimeout"] }); const s = stage(); await s.touch(); await s.play(line("a"), line("b")); mock.timers.tick(3000); await flush(); a.deepEqual(s.heard, ["el:a", "stop", "el:b"]);
});
t("音の出口を作れないブラウザでは、取りに行かずにブラウザの声で読む", async () => {
  const s = stage({ web: false }); await s.touch(); await s.play(line("a")); a.deepEqual([s.asked, s.heard], [[], ["web:a"]]);
});
t("入切と音量を覚える。壊れた記録は既定に戻す", async () => {
  const s = stage(); await s.touch(); s.slider.value = "30"; s.slider.dispatchEvent(new s.window.Event("input")); await s.press(); a.deepEqual(JSON.parse(s.window.localStorage.getItem("arena-voice-audience")), { on: false, volume: 0.3 });
  const kept = stage({ saved: '{"on":false,"volume":0.3}' }); a.match(kept.button.textContent, /OFF/); a.equal(kept.slider.value, "30");
  for (const saved of ["{", "null", '{"on":"x","volume":9}']) { const b = stage({ saved }); a.equal(b.slider.value, "80"); a.match(b.button.textContent, /押すと/); }
});
t("前後の無音は飛ばす。読んでいる間は arena-voice で知らせ、読み終えたら onidle を呼ぶ", async () => {
  let idle = 0; const s = stage({ onidle: () => idle++ }), told = [], ranges = []; s.window.addEventListener("arena-voice", (e) => told.push(e.detail.speaking));
  const { AudioContext } = s.window, decode = AudioContext.prototype.decodeAudioData, make = AudioContext.prototype.createBufferSource;
  AudioContext.prototype.decodeAudioData = async function (bytes) { const wave = new Float32Array(2000); if (new TextDecoder().decode(bytes) === "a") wave.fill(0.5, 500, 1500); return { ...(await decode.call(this, bytes)), sampleRate: 1000, getChannelData: () => wave }; };
  AudioContext.prototype.createBufferSource = function () { const x = make.call(this), start = x.start; x.start = (...args) => { ranges.push(args.map((n) => Math.round(n * 100) / 100)); start(); }; return x; };
  await s.touch(); await s.play(line("a"), line("silent")); a.deepEqual([told, idle], [[true], 0]); await s.end(); await s.end(); a.deepEqual([told, idle], [[true, false], 1]);
  a.deepEqual(ranges, [[0, 0.45, 1.1], [0, 0, 2]], "全部が無音なら、そのまま鳴らす");
});
