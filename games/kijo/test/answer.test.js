// 作戦の答え合わせ。文だけの画面で待たせないか、押せば進むか。
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";

test("答え合わせ: 観戦の通信が切れて抜けた場面は選ばない。流せる場面が無くても、止まらずに次へ進む", async (t) => {
  globalThis.matchMedia ??= () => ({ matches: false });
  const { Stage } = await import("../public/stage.js"), { scenesOf, fellAt } = await import("../public/shared/answer.js"), frame = (n) => ({ t: n / 10, units: [], events: [] });
  const tape = Array.from({ length: 401 }, (_, n) => frame(n)).filter((f) => f.t <= 15 || f.t >= 28), ran = [], s = Object.assign(Object.create(Stage.prototype), { tape, finale: null, director: { set() {}, focus: null }, reset() {}, cutTo() {}, foresee() {}, replay: (frames) => ran.push(frames.length) });
  assert.equal(s.taped(5, null), true); assert.equal(s.taped(20, null), false, "丸ごと抜けた"); assert.equal(s.taped(14.5, 29), false, "途中が抜けた"); assert.equal(s.taped(27.5, null), false, "始まりが抜けた"); assert.equal(s.taped(38, 40), true, "試合の終わり");
  assert.equal(s.clip(20, null), 0); assert.deepEqual(ran, []); assert.ok(s.clip(5, 7) > 3); assert.equal(ran.length, 1);
  const by = { side: "blue", number: 1 }, falls = [{ t: 22, side: "orange", by, cause: "shot" }], order = (when, at, downs) => ({ when, do: "x", at: [at], downs: [downs] }), sides = { blue: { orders: [order("a", 20, 1), order("b", 5, 0)] }, orange: {} };
  assert.deepEqual(scenesOf(sides, { winner: "blue", falls, ok: (at, c) => s.taped(at, fellAt(c, falls)) }).map((c) => c.at), [5]);

  const dom = new JSDOM("<!doctype html>"), old = globalThis.document; globalThis.document = dom.window.document; t.after(() => { globalThis.document = old; });
  const { answerShow } = await import("../public/answer.js"), view = { sides: { blue: { name: "A" }, orange: { name: "B" } }, answer: { need: ["blue"], texts: { blue: "守る" } }, last: { sides: { blue: { orders: [order("a", 7, 0)] }, orange: { orders: [] } } } };
  let done = 0; const show = answerShow({ view, stage: { taped: () => true, clip: () => 0, endClip() {} }, done: () => done++ }); show.el.querySelector(".btn.go").click(); assert.equal(done, 1); show.end();
});

test("答え合わせ: 敵が自分たちの手榴弾で倒れた分は、勝った側が倒した人数に入れない。場面は、本当に倒した所まで流す", async () => {
  const { fellAt, scenesOf } = await import("../public/shared/answer.js"), by = { side: "blue", number: 2 };
  const falls = [{ t: 29, side: "orange", by: { side: "orange", number: 1 }, own: true, cause: "frag" }, { t: 30, side: "orange", by, cause: "shot" }], [last] = scenesOf({ blue: {}, orange: {} }, { winner: "blue", falls });
  assert.equal(last.downs, 1); assert.equal(fellAt(last, falls), 30);
  // 手榴弾が飛んでいる間に、銃撃で倒した分があっても、爆発まで流す
  const mixed = ["shot", "shot", "frag", "frag"].map((cause) => ({ t: cause === "frag" ? 12.2 : 10.2, side: "orange", by, cause })), order = { side: "blue", when: "敵がかたまった時", at: 10, downs: 2 };
  assert.equal(fellAt({ ...order, do: "手榴弾を投げる" }, mixed), 12.2); assert.equal(fellAt({ ...order, do: "攻める" }, mixed), 10.2);
});

test("答え合わせ: 文だけの画面は、長い作戦でも5秒までで次へ進む。画面のどこを押しても進み、「結果へ」は1回で終わる", async (t) => {
  const dom = new JSDOM("<!doctype html>"), old = globalThis.document; globalThis.document = dom.window.document; t.after(() => { globalThis.document = old; });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { answerShow } = await import("../public/answer.js"), order = { when: "敵が近づいてきたら", do: "手榴弾を投げる", at: [7], downs: [2] };
  const make = (text) => {
    const seen = { clips: 0, done: 0 }, stage = { taped: () => true, clip: () => { seen.clips++; return 4; }, endClip() {} };
    const view = { sides: { blue: { name: "A" }, orange: { name: "B" } }, answer: { need: ["blue"], texts: { blue: text } }, last: { sides: { blue: { orders: [order] }, orange: { orders: [] } } } };
    const show = answerShow({ view, stage, done: () => seen.done++ }); document.body.append(show.el); return { ...show, seen };
  };
  for (const text of ["守る", "敵が来たら手榴弾。".repeat(40)]) {
    const a = make(text); t.mock.timers.tick(3900); assert.equal(a.seen.clips, 0, "4秒は読める"); t.mock.timers.tick(1100); assert.equal(a.seen.clips, 1, `${text.length}字の文`); a.end();
  }
  const b = make("守る"); b.el.querySelector(".words").click(); assert.equal(b.seen.clips, 1); b.el.querySelector(".order").click(); assert.ok(b.el.querySelector(".order small").textContent.includes("7秒"), "場面の間は、ボタンだけで進む");
  b.el.querySelector(".btn.go").click(); assert.ok(b.el.querySelector(".order.best"), "ボタンを1回押して、2つ進まない"); b.end();
  const c = make("守る"); [...c.el.querySelectorAll(".btn")].find((x) => x.textContent === "結果へ").click(); assert.deepEqual(c.seen, { clips: 0, done: 1 });
  const d = make("守る"); d.el.querySelector(".btn.go").click(); assert.equal(d.seen.clips, 1); assert.ok(d.el.querySelector(".order:not(.best)"), "「次へ」を1回押して、2つ進まない"); d.end();
  const e = make("守る"); for (let i = 0; i < 2; i++) e.el.querySelector(".btn.go").click();
  t.mock.timers.tick(3900); assert.equal(e.seen.done, 0, "締めの文も、4秒は読める"); t.mock.timers.tick(200); assert.equal(e.seen.done, 1, "止まった絵で、4秒より長く待たせない");
});

test("答え合わせ: 倒した人数は、手榴弾の命令にだけ添える。「守りに切り替える」のおかげで倒したとは読ませない", async (t) => {
  const dom = new JSDOM("<!doctype html>"), old = globalThis.document; globalThis.document = dom.window.document; t.after(() => { globalThis.document = old; }); t.mock.timers.enable({ apis: ["setTimeout"] });
  const { answerShow } = await import("../public/answer.js"), stage = { taped: () => true, clip: () => 4, endClip() {} }, order = (act, downs) => ({ when: "味方が2人以下になったら", do: act, at: [7], downs: [downs] });
  const read = (orders) => { const view = { sides: { blue: { name: "A" }, orange: { name: "B" } }, answer: { need: ["blue"], texts: { blue: "守る" } }, last: { sides: { blue: { orders }, orange: { orders: [] } } } }, show = answerShow({ view, stage, done() {} }), out = []; show.el.querySelector(".btn.go").click(); for (let i = 0; i < 2; i++) { t.mock.timers.tick(3900); out.push(show.el.querySelector(".order")?.textContent ?? ""); t.mock.timers.tick(200); } show.end(); return out; };
  const [scene, end] = read([order("守りに切り替える", 1)]); assert.match(scene, /守りに切り替える/); assert.doesNotMatch(scene, /倒/); assert.doesNotMatch(end, /合わせて/);
  const [nade, best] = read([order("手榴弾を投げる", 2)]); assert.match(nade, /その後、2人倒した/); assert.match(best, /いちばん多く倒した、手榴弾の命令.*合わせて2人/);
});

test("答え合わせ: 締めの文の色は、紙のための濃い青・濃い橙にしない。暗い背景で読めなくなる", async () => {
  const css = await readFile(new URL("../public/style.css", import.meta.url), "utf8"), dom = new JSDOM('<div class="reveal scene"><div class="order best blue"><b></b></div></div><div class="paper result"><p class="best"><b class="blue"></b></p></div>'), inky = [...css.replace(/\/\*.*?\*\//gs, "").matchAll(/([^{}]+)\{[^{}]*color: var\(--(?:side-ink|mute)\)/g)].map((m) => m[1].trim());
  const hit = (sel) => inky.some((s) => dom.window.document.querySelector(sel).matches(s));
  assert.equal(hit(".reveal b"), false); assert.equal(hit(".paper b"), true, "結果の紙の上では、濃い色のまま");
});
