// 作戦の答え合わせ。文だけの画面で待たせないか、押せば進むか。
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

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
});
