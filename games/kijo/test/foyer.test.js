// 会場の「入場待ち」の画面（public/foyer.js）
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import "../../../test/site-modules.js";

const { window } = new JSDOM("<!doctype html>"); globalThis.document = window.document;
const { afterParty, foyer, lineup, nameSize } = await import("../public/foyer.js"), { h } = await import("../public/util.js"), { DESKS } = await import("../public/shared/desks.js");

const wait = async (until) => { for (let i = 0; i < 200 && !until(); i++) await new Promise((go) => setTimeout(go, 5)); };
const side = (name) => ({ name, kind: "ai", here: false, ready: false }), view = (more = {}) => ({ desk: { now: "night" }, tricks: { fan: true }, wins: { blue: 2, orange: 1 }, sides: { blue: side("さくら"), orange: side("たける") }, ...more });
function make(more = {}) {
  const pressed = [], calls = [], stage = { near: true, marks: false, reset() { calls.push("reset"); }, push(f) { calls.push(f); } }, el = h("div", {}, "QRコードと名札");
  const f = foyer({ stage, start: h("button", { onclick: () => pressed.push("start") }, "試合を始める"), why: h("p"), settings: [h("input", { type: "checkbox" })], spot: { el }, seat: () => "準備完了", ...more });
  const $ = (q) => f.el.querySelector(q), button = (text) => [...f.el.querySelectorAll(".bar button")].find((b) => b.textContent === text); return { ...f, stage, calls, pressed, $, button };
}

test("準備の画面: 設定は、押すまで開かない。「試合を始める」は、設定を開いていても、いちばん右にあって1回で押せる", () => {
  const f = make(); f.update(view()); assert.equal(f.$(".sheet").hidden, true); assert.equal(f.$(".card").textContent, "さくら準備完了対たける準備完了");
  f.button("試合を始める").click(); f.button("設定").click(); assert.equal(f.$(".sheet").hidden, false); assert.equal(f.button("設定を閉じる").getAttribute("aria-expanded"), "true");
  f.button("試合を始める").click(); assert.deepEqual(f.pressed, ["start", "start"]); assert.equal(f.$(".bar").lastElementChild.textContent, "試合を始める"); assert.ok(!f.$(".sheet").contains(f.button("試合を始める")));
  f.button("設定を閉じる").click(); assert.equal(f.$(".sheet").hidden, true); assert.equal(make({ open: true }).$(".sheet").hidden, false);
});

test("準備の画面: 今日の特別ルールは、オンの時だけ、設定を開かなくても名前で見える", () => {
  const f = make(); f.update(view()); assert.equal(f.$(".today").hidden, true);
  f.update(view({ tricks: { fan: true, drop: true, rescue: true } })); assert.equal(f.$(".today").hidden, false); assert.equal(f.$(".today").textContent, "今日の特別ルール観客が机に物を落とすピンセットの救助");
});

test("準備の画面: 机に両軍の5人ずつを並べる。戦場が替わったら並べ直し、始まったら片付ける。後から届いた並びは出さない", async () => {
  for (const desk of Object.keys(DESKS)) { const f = await lineup(desk); assert.equal(f.t, 0); assert.deepEqual([0, 1].map((s) => f.units.filter((u) => u[1] === s).length), [5, 5], desk); assert.deepEqual([f.nades, f.walls, f.events], [[], [], []]); }
  const f = make(), men = () => f.calls.filter((x) => x !== "reset"); f.update(view()); f.update(view()); await wait(() => men().length); assert.equal(men().length, 1); assert.equal(f.stage.marks, true); assert.equal(f.stage.near, false, "左下の図は出さない");
  f.update(view({ desk: { now: "breakfast" } })); await wait(() => men().length > 1); assert.equal(men().length, 2);
  f.update(view({ desk: { now: "workshop" } })); f.leave(); await new Promise((go) => setTimeout(go, 100)); assert.equal(men().length, 2); assert.equal(f.calls.at(-1), "reset"); assert.equal(f.stage.marks, false);
});

test("対戦カードの名前は、長いほど小さくし、長すぎる名前でも読める大きさを残す", () => {
  assert.deepEqual([nameSize("ゆき"), nameSize("さくらさくらさく"), nameSize("あ".repeat(16))], [2.7, 17 / 8, 1.5]);
});

test("試合の後: 答え合わせの途中で推しの受付が始まり、その後だれも選ばなくても、答え合わせが終われば替わる", () => {
  let busy = true; const paper = h("div"), p = afterParty({ paper, again: h("button"), back() {}, spot: { el: h("div") }, matchNo: 3, busy: () => busy, onturn() {} });
  p.asked(); assert.equal(p.el.hidden, true, "まだ何も届いていない"); p.asked({ stay: { id: "fan-4", state: "open" } }); assert.equal(p.el.hidden, true); busy = false; p.asked(); assert.equal(p.el.hidden, false); assert.equal(paper.hidden, true);
});

test("試合の後: 次の試合の推しを聞き始めたら、入場待ちの画面に1回だけ替わる。結果へ戻れて、戻った後は勝手に替わらない", () => {
  const paper = h("div"), state = { busy: true, turns: 0 }, again = () => h("button", {}, "もう一度戦う"), asked = (no, state = "open") => ({ stay: { id: `fan-${no}`, state } });
  const p = afterParty({ paper, again: again(), back: () => {}, spot: { el: h("div") }, matchNo: 3, busy: () => state.busy, onturn: () => state.turns++ }); p.update(view());
  const open = () => !p.el.hidden && paper.hidden; assert.equal(open(), false);
  p.asked(asked(4)); assert.equal(open(), false, "決着の場面や、答え合わせの途中では替えない"); state.busy = false; p.asked(asked(3)); p.asked(asked(4, "shown")); p.asked({ stay: null }); assert.equal(open(), false);
  p.asked(asked(4)); assert.equal(open(), true); assert.equal(state.turns, 1); assert.equal(p.el.querySelector(".card").textContent, "さくら2勝対たける1勝"); assert.deepEqual([...p.el.querySelectorAll(".bar button")].map((b) => b.textContent), ["結果を見る", "準備に戻る", "もう一度戦う"]);
  p.update(view({ answer: { need: ["blue"], shown: [], texts: null } })); assert.equal(p.el.querySelector(".bar button").textContent, "結果と作戦の答え合わせ", "「見せる」を押す所が、結果の紙にあると分かる"); p.update(view({ answer: { need: ["blue"], shown: ["blue"], texts: { blue: "守る" } } })); assert.equal(p.el.querySelector(".bar button").textContent, "結果を見る");
  p.el.querySelector(".bar button").click(); assert.equal(open(), false); p.asked(asked(4)); assert.equal(open(), false);
});
