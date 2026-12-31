// 音: 効果音（site/sfx.js）・BGM（site/bgm.js）・「音」のパネル（site/sound.js）・一覧の検査（scripts/sounds.js）。
import t, { mock } from "node:test";
import a from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { GAMES } from "../games/registry.js";
import { SYNTH, createSfx } from "../site/sfx.js";
import { NONE, createBgm } from "../site/bgm.js";
import { createSound } from "../site/sound.js";
import { MAX_BGM_BYTES, MAX_BYTES, manifest, readSounds, readTracks } from "../scripts/sounds.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), flush = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
t.afterEach(() => mock.restoreAll());

const LIST = { boom: { synth: "hit", file: "boom.mp3", volume: 0.5 }, tap: { synth: "click" } };
async function stage({ list = LIST, web = true, saved, audience = true, missing = false, synth = {} } = {}) {
  const { window } = new JSDOM("<body></body>", { url: "https://arena.test/", pretendToBeVisual: true }), heard = [], asked = []; let duck = null;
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
  const sfx = createSfx({ base: "/games/x/sfx/", audience, synth }), click = async (el) => { el.dispatchEvent(new window.Event("click", { bubbles: true })); await flush(); }; window.document.body.append(sfx.el); await flush();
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

t("鳴らし方: 音ごとの間隔と同時の数、左右、ゲーム専用の合成音", async () => {
  const mine = mock.fn(), s = await stage({ list: { a: { synth: "click", every: 0, max: 2 }, b: { every: 5000 }, c: {} }, synth: { c: mine } }); await s.touch(); const put = (n, o) => s.sfx.play(n, o);
  a.deepEqual([put("a"), put("a"), put("a")], [true, true, false], "同時に2つまで"); a.deepEqual([put("b"), put("b", { delay: 1 }), put("b", { delay: 6 })], [true, false, true]); a.equal(put("c", { pan: -0.5, gain: 0.5, rate: 1.5 }), true); a.equal(mine.mock.callCount(), 1); a.equal(mine.mock.calls[0].arguments[3], 1.5);
});

/* ---------- BGM とパネル ---------- */
const TRACKS = [{ id: "one", name: "いち", file: "one.mp3", loop: [0.25, 9] }, { id: "two", name: "に", file: "two.mp3" }];
async function music({ audience = true, saved, web = true, missing = false, make = (x) => createBgm(x), track } = {}) {
  const { window } = new JSDOM("<body></body>", { url: "https://arena.test/", pretendToBeVisual: true }), sources = [], gains = [], asked = [], param = (value = 1) => ({ value, setTargetAtTime(v) { this.value = v; } });
  class Context {
    constructor() { this.state = "suspended"; this.currentTime = 0; } async resume() { this.state = "running"; } async suspend() { this.state = "suspended"; } createGain() { const g = { gain: param(), connect() {}, disconnect() {} }; gains.push(g.gain); return g; } async decodeAudioData() { return { duration: 9 }; }
    createBufferSource() { const s = { playbackRate: param(), connect() {}, start(...x) { this.started = x; }, stop() { this.stopped = true; } }; sources.push(s); return s; }
  }
  if (web) window.AudioContext = Context; Object.assign(globalThis, { window, document: window.document, addEventListener: window.addEventListener.bind(window) }); Object.defineProperty(globalThis, "localStorage", { configurable: true, value: window.localStorage });
  if (saved) window.localStorage.setItem("arena-bgm-audience", saved); mock.method(globalThis, "fetch", async (url) => { asked.push(url); return missing ? new Response("", { status: 404 }) : url.endsWith("tracks.json") ? Response.json(TRACKS) : url.endsWith(".json") ? Response.json(LIST) : new Response("x"); });
  const made = make({ audience, track }); window.document.body.append(made.el); await flush(); const fire = async (el, type = "click") => { el.dispatchEvent(new window.Event(type, { bubbles: true })); await flush(); };
  return { made, window, sources, gains, asked, fire, touch: () => fire(window.document.body), stored: () => JSON.parse(window.localStorage.getItem("arena-bgm-audience")) };
}
t("BGM: 観戦画面は、押されたら選んだ曲だけを読み込み、決めた範囲を繰り返す。声の間は下げ、終わると戻す", async () => {
  const s = await music(); a.deepEqual(s.asked, ["/bgm/tracks.json"]); await s.touch(); a.deepEqual(s.asked.slice(1), ["/bgm/one.mp3"]); const [x] = s.sources; a.deepEqual([x.loop, x.loopStart, x.loopEnd, x.started], [true, 0.25, 9, [0, 0.25]]); a.ok(s.gains[0].value < 0.5, "最初は小さめ");
  const tell = (speaking) => s.window.dispatchEvent(new s.window.CustomEvent("arena-voice", { detail: { speaking } })); tell(true); a.ok(s.gains[2].value < 0.5); tell(false); a.equal(s.gains[2].value, 1); s.made.level(0.4); a.equal(s.gains[1].value, 0.4); await s.touch(); a.equal(s.sources.length, 1, "押すたびに重ねて鳴らさない");
  mock.timers.enable({ apis: ["setTimeout"] }); s.made.hush(2); a.equal(s.gains[1].value, 0); mock.timers.tick(2000); a.equal(s.gains[1].value, 0.4); mock.timers.reset();
});
t("BGM: 曲を選べて、なしにもでき、選んだ内容が残る。スマホは切った状態から。読み込めなくても壊れない", async () => {
  const s = await music({ track: "two" }); await s.touch(); a.equal(s.asked.at(-1), "/bgm/two.mp3"); const [, select] = s.made.el.children; a.deepEqual([...select.options].map((o) => o.textContent), ["なし", "いち", "に"]);
  select.value = "one"; await s.fire(select, "change"); a.equal(s.asked.at(-1), "/bgm/one.mp3"); a.equal(s.sources[0].stopped, true); a.deepEqual(s.stored(), { on: true, volume: 0.35, track: "one" }); select.value = NONE; await s.fire(select, "change"); a.equal(s.sources[1].stopped, true); a.equal(s.stored().on, false); a.equal(s.made.on(), false);
  await s.fire(s.made.el.children[0]); a.equal(select.value, "one", "入れ直すと、前の曲に戻る"); const again = await music({ saved: '{"on":true,"volume":0.8,"track":"two"}' }); await again.touch(); a.equal(again.asked.at(-1), "/bgm/two.mp3"); a.equal(again.gains[0].value, 0.8);
  const phone = await music({ audience: false }); await phone.touch(); a.equal(phone.sources.length, 0); for (const x of [{ web: false }, { missing: true }]) { const b = await music(x); await b.touch(); b.made.hush(1); b.made.level(1); a.equal(b.sources.length, 0); }
});
t("BGM: suggest で場面の曲に替え、null で最初の曲に戻す。遊ぶ人が選んだ後と、切ってある時は替えない", async () => {
  const s = await music(), suggest = async (id) => { s.made.suggest(id); await flush(); }, last = () => s.asked.at(-1), [, select] = s.made.el.children; await suggest("two"); a.equal(s.sources.length, 0, "押される前は鳴らさない"); await s.touch(); a.deepEqual([last(), select.value], ["/bgm/two.mp3", "two"]);
  await suggest("two"); a.equal(s.sources.length, 1); await suggest(null); a.deepEqual([last(), s.sources[0].stopped], ["/bgm/one.mp3", true]); a.equal(s.stored(), null, "選んだ内容としては残さない"); await suggest("nope"); a.equal(s.sources.length, 2, "知らない曲なら、最初の曲のまま");
  select.value = "one"; await s.fire(select, "change"); await suggest("two"); a.deepEqual([s.sources.length, select.value], [2, "one"]); const off = await music({ saved: '{"on":false}' }); await off.touch(); off.made.suggest("two"); await flush(); a.equal(off.sources.length, 0);
});
t("BGM: 裏に回ったら止め、戻ったら続ける。読み込み中に元の曲へ戻したら、後から届いた曲を鳴らさない。部屋が終わったら止まり、設定は残る", async () => {
  const s = await music(), hide = async (hidden) => { Object.defineProperty(s.window.document, "hidden", { configurable: true, value: hidden }); await s.fire(s.window.document, "visibilitychange"); }; await s.touch();
  await hide(true); a.equal(s.made.open(), false); await hide(false); a.equal(s.made.open(), true); a.equal(s.sources.length, 1, "重ねて鳴らさない");
  const select = s.made.el.querySelector("select"), pick = (id) => { select.value = id; select.dispatchEvent(new s.window.Event("change", { bubbles: true })); }; pick("two"); pick("one"); await flush(); a.equal(s.sources.length, 1); a.ok(!s.sources[0].stopped);
  s.made.end(); a.equal(s.sources[0].stopped, true); await s.touch(); a.equal(s.sources.length, 1); a.equal(s.stored().on, true);
});
t("「音」のパネル: 3つを1つにまとめる。まだ鳴らせない時は、押せば鳴ると出す", async () => {
  const s = await music({ make: ({ audience }) => createSound({ audience, voice: { get: async () => new Response("", { status: 503 }) }, sfx: { base: "/games/x/sfx/" } }) }), head = s.made.el.querySelector("summary"); a.match(head.textContent, /押すと音が出ます/); a.equal(s.made.el.querySelectorAll(".sound-panel > .voice").length, 3); await s.touch(); a.equal(head.textContent, "🔊 音");
  for (const x of s.made.el.querySelectorAll(".sound-panel button")) await s.fire(x); a.equal(head.textContent, "🔇 音 OFF"); const phone = await music({ audience: false, make: ({ audience }) => createSound({ audience, sfx: { base: "/games/x/sfx/" } }) }); a.equal(phone.made.voice, null); a.match(phone.made.el.querySelector("summary").textContent, /OFF/);
});
t("止めて、また始める: 止めている間は押されても鳴らず、resume で続きから使える。設定は変えない。end の後は始まらない", async () => {
  const s = await music({ make: ({ audience }) => createSound({ audience, sfx: { base: "/games/x/sfx/" } }) }), { pause, resume, end, bgm, sfx } = s.made, loops = () => s.sources.filter((x) => x.loop); await s.touch(); a.equal(loops().length, 1); const before = s.window.localStorage.length;
  pause(); a.equal(loops()[0].stopped, true); await s.touch(); bgm.suggest("two"); await flush(); Object.defineProperty(s.window.document, "hidden", { configurable: true, value: false }); await s.fire(s.window.document, "visibilitychange"); a.equal(loops().length, 1); a.equal(bgm.on(), true); a.equal(sfx.play("boom"), true, "効果音は、呼べば鳴る");
  resume(); await flush(); a.equal(loops().length, 2); a.equal(s.asked.at(-1), "/bgm/two.mp3"); resume(); await flush(); a.equal(loops().length, 2, "重ねて鳴らさない"); a.equal(s.asked.filter((x) => x.endsWith(".json")).length, 2, "読めた一覧は取り直さない"); a.equal(s.asked.filter((x) => x.endsWith("boom.mp3")).length, 1); a.equal(s.window.localStorage.length, before);
  end(); resume(); await flush(); a.equal(loops().length, 2); a.equal(loops()[1].stopped, true);
});
t("止めて、また始める: 読み込んでいる途中で止めたら、後から届いた曲を鳴らさない。前に読めなかった一覧・曲・効果音は、resume で取り直す", async () => {
  const s = await music({ missing: true, make: ({ audience }) => createSound({ audience, sfx: { base: "/games/x/sfx/" } }) }), { made } = s, get = (lost = []) => mock.method(globalThis, "fetch", async (url) => { s.asked.push(url); return lost.some((x) => url.endsWith(x)) ? new Response("", { status: 503 }) : url.endsWith("tracks.json") ? Response.json(TRACKS) : url.endsWith(".json") ? Response.json(LIST) : new Response("x"); }), loops = () => s.sources.filter((x) => x.loop).length;
  await s.touch(); a.equal(made.sfx.play("boom"), false); a.equal(loops(), 0); made.pause(); get(["one.mp3", "boom.mp3"]); made.resume(); await flush(); a.equal(loops(), 0); get(); made.pause(); made.resume(); await flush(); a.equal(loops(), 1); a.equal(s.asked.at(-1).endsWith(".mp3"), true); a.equal(made.sfx.play("boom"), true); a.equal(s.sources.length, 2, "合成音でなく mp3 で鳴る");
});
t("止めて、また始める: 取りに行っている途中の曲・一覧・効果音が、止めた後に届いても鳴らない", async () => {
  const hold = (want) => { const wait = []; mock.method(globalThis, "fetch", (url) => (url.endsWith(want) ? new Promise((done) => wait.push(done)) : Promise.resolve(url.endsWith("tracks.json") ? Response.json(TRACKS) : url.endsWith(".json") ? Response.json(LIST) : new Response("x")))); return wait; };
  const s = await music(), old = hold("one.mp3"); await s.touch(); a.equal(old.length, 1, "取りに行っている"); s.made.pause(); old[0](new Response("x")); await flush(); a.equal(s.sources.length, 0); s.made.resume(); await flush(); s.made.pause(); s.made.resume(); await flush(); a.equal(old.length, 3); old[1](new Response("x")); await flush(); a.equal(s.sources.length, 0, "前の頼みの曲は使わない"); old[2](new Response("x")); await flush(); a.equal(s.sources.length, 1);
  let lists; const late = await music({ make: (x) => { lists = hold("tracks.json"); return createBgm(x); } }); await late.touch(); late.made.pause(); late.made.resume(); lists[0](new Response("", { status: 503 })); await flush(); a.equal(lists.length, 2, "途中で頼み直されていたら、失敗した時に取り直す"); late.made.resume(); lists[1](new Response("", { status: 503 })); await flush(); a.equal(lists.length, 3, "取り直している途中の頼みも、消えない"); late.made.pause(); lists[2](Response.json(TRACKS)); await flush(); a.equal(late.sources.length, 0, "止めている間に一覧が届いても、鳴らさない"); late.made.resume(); await flush(); a.deepEqual([late.sources.length, lists.length], [1, 3]);
  let once; const idle = await music({ make: (x) => { once = hold("tracks.json"); return createBgm(x); } }); await idle.touch(); once[0](new Response("", { status: 503 })); await flush(); a.equal(once.length, 1, "頼まれていなければ、取り直しをくり返さない");
  const fx = await stage({ missing: true }), names = hold("sounds.json"); fx.sfx.reload(); fx.sfx.reload(); names[0](new Response("", { status: 503 })); await flush(); fx.sfx.reload(); names[1](new Response("", { status: 503 })); await flush(); a.equal(names.length, 3, "効果音の一覧も同じ"); names[2](Response.json(LIST)); await flush();
  const f = await stage({ audience: false }), mp3 = hold("boom.mp3"); f.sfx.turn(true); await flush(); a.equal(mp3.length, 1); f.sfx.stop(); mp3[0](new Response("x")); await flush(); a.deepEqual(f.heard, [], "入れた時の確認の音も鳴らさない"); a.equal(f.sfx.play("boom"), true);
});

/* ---------- 一覧 ---------- */
const size = (dir, files) => files.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
t("一覧: 全部のゲームの sfx.json と曲の一覧が正しく、mp3 は上限まで。一覧にない mp3 はなく、出どころは SOUNDS.md にもある", () => {
  const credits = fs.readFileSync(path.join(ROOT, "SOUNDS.md"), "utf8");
  for (const g of GAMES) {
    const dir = path.join(ROOT, "games", g.id), list = readSounds(dir), out = path.join(dir, "public", "sfx"); if (!list) continue; a.ok(Object.values(manifest(dir)).every((x) => !("mix" in x) && !("scene" in x)));
    const files = fs.existsSync(out) ? fs.readdirSync(out) : []; a.ok(size(out, files) <= MAX_BYTES, g.id); for (const f of files) a.ok(Object.hasOwn(list, path.basename(f, ".mp3")), `${g.id}: ${f}`);
    for (const pack of new Set(Object.values(list).flatMap((x) => x.mix ?? []).map((m) => m.file.split("/")[0]))) a.ok(credits.includes(`/${pack}>`), pack);
  }
  const dir = path.join(ROOT, "site", "bgm"), list = readTracks(dir), files = fs.readdirSync(dir).filter((f) => f !== "tracks.json"); a.ok(list.length); a.deepEqual(files.sort(), list.map((x) => x.file).sort()); a.ok(size(dir, files) <= MAX_BGM_BYTES); for (const x of list) a.ok(credits.includes(x.page), x.id);
});
t("一覧の検査: 出どころのない mp3 と、まちがった書き方を断る", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sfx-")), write = (x) => fs.writeFileSync(path.join(dir, "sfx.json"), JSON.stringify(x)); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); const ok = { scene: "場面", synth: "hit" }, mix = [{ file: "pack/one" }];
  write({ one: ok }); a.deepEqual(JSON.parse(JSON.stringify(manifest(dir))), { one: { synth: "hit" } }); fs.mkdirSync(path.join(dir, "public", "sfx"), { recursive: true }); fs.writeFileSync(path.join(dir, "public", "sfx", "one.mp3"), "x"); a.throws(() => readSounds(dir), /出どころ/);
  for (const x of [{ ...ok, source: "自分で録音" }, { ...ok, seconds: 1, mix }]) { write({ one: x }); a.equal(manifest(dir).one.file, "one.mp3"); }
  for (const bad of [{ "A b": ok }, { x: { ...ok, synth: "constructor" } }, { x: { ...ok, volume: 9 } }, { x: { synth: "hit" } }, { x: { ...ok, mix } }, { x: { ...ok, seconds: 1, mix: [{ file: "../../secret" }] } }, { x: { ...ok, max: 0 } }]) { write(bad); a.throws(() => readSounds(dir), JSON.stringify(bad)); }
  const track = { id: "a", name: "曲", author: "人", page: "https://example.com/", license: "CC0 1.0", file: "a.mp3" }, tracks = (x) => { fs.writeFileSync(path.join(dir, "tracks.json"), JSON.stringify(x)); return () => readTracks(dir); }; fs.writeFileSync(path.join(dir, "a.mp3"), "x"); a.equal(tracks([track])().length, 1);
  for (const bad of [[track, track], [{ ...track, author: "" }], [{ ...track, page: "javascript:alert(1)" }], [{ ...track, file: "../a.mp3" }], [{ ...track, file: "b.mp3" }], [{ ...track, id: "none" }], [{ ...track, loop: [3, 1] }]]) a.throws(tracks(bad), JSON.stringify(bad));
});
