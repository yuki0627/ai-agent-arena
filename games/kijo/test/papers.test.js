// 紙（命令書・結果）に出す文とボタン。
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { describe, planFromWords } from "../public/shared/plan.js";

const css = (await readFile(new URL("../public/style.css", import.meta.url), "utf8")).replace(/\/\*.*?\*\//gs, "");
const page = (t, more = {}) => { const { window } = new JSDOM("<!doctype html>"), had = {}; for (const [k, v] of Object.entries({ document: window.document, innerWidth: 1280, innerHeight: 720, ...more })) { had[k] = globalThis[k]; globalThis[k] = v; } t.after(() => Object.assign(globalThis, had)); };

test("命令書: 「敵が近づいたら撃つ」と書いた人には、自動で撃つことを伝え、伝わらなかった文には入れない", async (t) => {
  page(t); const { planCard } = await import("../public/plan-card.js"), of = (text) => planCard({ ...describe(planFromWords(text)), source: "words" }).textContent;
  assert.match(of("敵が近づいたら撃つ。犬を呼ぶ。"), /自動で撃ちます.*伝わらなかった文「犬を呼ぶ」/); assert.doesNotMatch(of("敵が近づいたら撃つ。"), /伝わらなかった/); assert.doesNotMatch(of("守る。"), /自動で撃ちます/);
});

test("結果の紙: 下に続きがある間だけ、続きを見るボタンを出し、押すと紙が進む", async (t) => {
  let seen, end; page(t, { matchMedia: () => ({ matches: false }), IntersectionObserver: class { constructor(f) { seen = f; } observe(e) { end = e; } } });
  const { resultCard } = await import("../public/result.js"), side = { kills: 0, snipeHits: 0, snipes: 0, used: {} }, view = { matchNo: 1, wins: { blue: 1, orange: 0 }, sides: { blue: { name: "A", kind: "ai" }, orange: { name: "B", kind: "ai" } }, last: { winner: "blue", reason: "soldiers", time: 60, falls: [], left: { blue: 3, orange: 2 }, hp: { blue: 6, orange: 4 }, sides: { blue: side, orange: side } } };
  const panel = document.createElement("div"), went = []; panel.className = "panel"; panel.scrollBy = (o) => went.push(o.top); panel.append(resultCard(view, null, { again: "", edit: "", stay() {}, roomId: "r" }));
  const more = panel.querySelector(".more-below"); assert.equal(panel.querySelector(".result").lastElementChild, end, "紙のいちばん下を見ている");
  seen([{ isIntersecting: false }]); assert.equal(more.hidden, false); more.click(); assert.ok(went[0] > 100); seen([{ isIntersecting: false }, { isIntersecting: true }]); assert.equal(more.hidden, true, "いちばん下まで来たら、消す");
});

test("最初の状態が届くまで、点数と道具の作りかけの表示を見せない", () => {
  const hidden = [...css.matchAll(/([^{}]+)\{ visibility: hidden; \}/g)].map((m) => m[1].trim()), room = (phase) => new JSDOM(`<main class="room"${phase}><div class="stage"></div><header class="top"></header><footer class="bottom"></footer></main>`).window.document;
  for (const part of [".top", ".bottom"]) { const hit = (doc) => hidden.some((s) => doc.querySelector(part).matches(s)); assert.equal(hit(room("")), true, part); assert.equal(hit(room(' data-phase="playing" data-scene=""')), false, part); }
});
