// 効果音: 画面側（site/sfx.js）・一覧の検査（scripts/sfx.js）・作るスクリプト（scripts/make-sfx.js）。ElevenLabs は偽の応答にする。
import t, { mock } from "node:test";
import a from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { GAMES } from "../games/registry.js";
import { SYNTH, createSfx } from "../site/sfx.js";
import { make, plan } from "../scripts/make-sfx.js";
import { MAX_BYTES, manifest, readSounds } from "../scripts/sfx.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), flush = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
t.afterEach(() => mock.restoreAll());

const LIST = { boom: { synth: "hit", file: "boom.mp3", volume: 0.5 }, tap: { synth: "click" } };
async function stage({ list = LIST, web = true, saved, audience = true, missing = false } = {}) {
  const { window } = new JSDOM("<body></body>", { url: "https://arena.test/" }), heard = [], asked = []; let duck = null;
  const param = (value = 1) => ({ value, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime(v) { this.value = v; } }), node = (extra) => ({ connect() {}, disconnect() { heard.push("cut"); }, ...extra });
  class Context {
    constructor() { this.state = "suspended"; this.currentTime = 0; this.sampleRate = 100; }
    async resume() { this.state = "running"; } createGain() { const g = node({ gain: param() }); duck = (this.gains = [...(this.gains ?? []), g])[1]; return g; }
    async decodeAudioData() { return { duration: 1 }; } createBuffer(_, n) { return { getChannelData: () => new Float32Array(n) }; } createBiquadFilter() { return node({ Q: param(), frequency: param() }); }
    createBufferSource() { return node({ playbackRate: param(), start() { heard.push(this.buffer.duration ? "mp3" : "synth"); } }); } createOscillator() { return node({ frequency: param(), start() { heard.push("synth"); }, stop() {} }); }
  }
  if (web) window.AudioContext = Context;
  Object.assign(globalThis, { window, document: window.document, addEventListener: window.addEventListener.bind(window) }); Object.defineProperty(globalThis, "localStorage", { configurable: true, value: window.localStorage });
  if (saved) window.localStorage.setItem("arena-sfx-audience", saved);
  mock.method(globalThis, "fetch", async (url) => { asked.push(url); return missing ? new Response("", { status: 404 }) : url.endsWith(".json") ? Response.json(list) : new Response("x"); });
  const sfx = createSfx({ base: "/games/x/sfx/", audience }), click = async (el) => { el.dispatchEvent(new window.Event("click", { bubbles: true })); await flush(); }; window.document.body.append(sfx.el); await flush();
  return { sfx, heard, asked, window, touch: () => click(window.document.body), press: () => click(sfx.el.children[0]), duck: () => duck.gain.value };
}

t("画面: 押されるまでは鳴らず、その後は mp3 を、なければ合成音を鳴らす。知らない名前と連打は鳴らさない", async () => {
  const s = await stage(); a.equal(s.sfx.play("boom"), false); a.deepEqual(s.asked, ["/games/x/sfx/sounds.json"], "押されるまで mp3 を取りに行かない"); await s.touch(); a.deepEqual(s.asked.slice(1), ["/games/x/sfx/boom.mp3"]);
  a.equal(s.sfx.play("boom"), true); a.equal(s.sfx.play("boom"), false, "連打"); a.deepEqual(s.heard, ["mp3"]); a.equal(s.sfx.play("tap"), true); a.equal(s.sfx.play("tap", { delay: 0.2 }), true, "ずらして鳴らす音は、連打に数えない"); a.ok(s.heard.includes("synth")); for (const x of ["nope", "constructor", undefined]) a.equal(s.sfx.play(x), false);
  s.heard.length = 0; s.sfx.stop(); a.deepEqual(s.heard, ["cut", "cut", "cut"]);
});
t("画面: 声の間だけ音量を下げる", async () => {
  const s = await stage(); await s.touch(); a.equal(s.duck(), 1); const tell = (speaking) => s.window.dispatchEvent(new s.window.CustomEvent("arena-voice", { detail: { speaking } })); tell(true); a.ok(s.duck() < 0.5); tell(false); a.equal(s.duck(), 1);
});
t("画面: 最初から鳴るのは会場の画面だけ。切った設定は次も残る。一覧や Web Audio がなくても壊れない", async () => {
  const p = await stage({ audience: false }); await p.touch(); a.equal(p.sfx.chosen(), false); a.equal(p.sfx.play("boom"), false); await p.press(); a.deepEqual(p.heard, ["mp3"], "入れたら、すぐ1つ鳴る"); await p.press(); a.equal(p.sfx.play("tap"), false); a.equal(p.sfx.chosen(), true);
  const off = await stage({ saved: '{"on":false}' }); await off.touch(); a.equal(off.sfx.play("boom"), false);
  for (const x of [{ web: false }, { missing: true }]) { const s = await stage(x); await s.touch(); a.equal(s.sfx.play("boom"), false); s.sfx.stop(); }
});
t("合成音: どの種類も、例外なく鳴る", async () => {
  const s = await stage({ list: Object.fromEntries(Object.keys(SYNTH).map((k) => [k, { synth: k }])) }); await s.touch(); for (const k of Object.keys(SYNTH)) { s.heard.length = 0; a.equal(s.sfx.play(k), true, k); a.ok(s.heard.length, k); }
});

t("一覧: 全部のゲームの sfx.json が正しく、mp3 は1つのゲームで1MBまで。mp3 の名前は一覧にある", () => {
  for (const g of GAMES) {
    const dir = path.join(ROOT, "games", g.id), list = readSounds(dir), out = path.join(dir, "public", "sfx"); if (!list) continue; a.ok(Object.values(manifest(dir)).every((x) => !("prompt" in x)));
    const files = fs.existsSync(out) ? fs.readdirSync(out) : []; a.ok(files.reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0) <= MAX_BYTES, g.id); for (const f of files) a.ok(Object.hasOwn(list, path.basename(f, ".mp3")), `${g.id}: ${f}`);
  }
});
t("作る: ない音と、文を変えた音だけを作る。失敗したら止まり、キーはどこにも出さない", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sfx-")), write = (x) => fs.writeFileSync(path.join(dir, "sfx.json"), JSON.stringify(x)), sound = (prompt) => ({ prompt, seconds: 0.5, scene: "場面", synth: "hit" }), said = mock.method(console, "log", () => {}); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  write({ one: sound("a"), two: sound("b") }); let calls = [], fail = true; mock.method(globalThis, "fetch", async (url, init) => { calls.push(JSON.parse(init.body)); return calls.length === 2 && fail ? Response.json({ detail: { status: "missing_permissions", message: "test-key-not-real" } }, { status: 401 }) : new Response("mp3", { headers: { "content-type": "audio/mpeg" } }); });
  const names = (only) => plan(dir, only).jobs.map((j) => j.name); a.deepEqual(names(), ["one", "two"]); a.equal(plan(dir).jobs[0].credits, 20);
  await a.rejects(make(plan(dir), "test-key-not-real"), (e) => /two.*401 missing_permissions/.test(e.message) && !e.message.includes("not-real")); a.deepEqual(names(), ["two"], "できた分は残る"); a.deepEqual(calls[0], { text: "a", duration_seconds: 0.5, prompt_influence: 0.5, model_id: "eleven_text_to_sound_v3" });
  a.deepEqual(manifest(dir), { one: { synth: "hit", file: "one.mp3" }, two: { synth: "hit" } }); fail = false; await make(plan(dir), "test-key-not-real"); a.deepEqual(names(), []); write({ one: sound("a"), two: sound("c") }); a.deepEqual(names(), ["two"]); a.deepEqual(names("one"), ["one"]);
  a.ok(!JSON.stringify(said.mock.calls.map((c) => c.arguments)).includes("not-real"));
  write({ one: { ...sound("z"), name: "../../evil" } }); a.deepEqual(names(), ["one"], "保存先は、検査した名前だけで決まる");
  mock.method(globalThis, "fetch", async () => { throw new TypeError("Headers.append: test-key-not-real is invalid"); }); await a.rejects(make(plan(dir), "test-key-not-real"), (e) => !`${e.message}${e.stack}${e.cause}`.includes("not-real"));
  for (const bad of [{ "A b": sound("a") }, { x: { ...sound("a"), synth: "nope" } }, { x: { ...sound("a"), seconds: 9 } }, { x: sound("") }]) { write(bad); a.throws(() => readSounds(dir)); }
});
