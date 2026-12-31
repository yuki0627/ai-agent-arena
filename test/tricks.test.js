// 「仕掛け」の共通部品（site/tricks.js）
import t from "node:test";
import a from "node:assert/strict";
import { JSDOM } from "jsdom";
import { changedRules, createTricks, mergeTricks, ruleNotice, startOf } from "../site/tricks.js";

const LIST = [{ id: "cups", name: "カップ", note: "開ける。", on: true }, { id: "fate", name: "運命", note: "1個増える。", rule: true }, { id: "leak", name: "心の声", note: "聞こえる。", not: ["cups"] }];

t("値: 最初の設定に、変えた物だけを重ねる。一緒に使えない物は後から入れた方を残し、知らない物や形の違う物は断る", () => {
  a.deepEqual(startOf(LIST), { cups: true, fate: false, leak: false });
  a.deepEqual(mergeTricks(LIST, startOf(LIST), { leak: true }), { cups: false, fate: false, leak: true });
  a.deepEqual(mergeTricks(LIST, { cups: false, leak: true }, { cups: true }), { cups: true, fate: false, leak: false }); // not は片方に書けばよい
  a.deepEqual(mergeTricks(LIST, { cups: false, gone: true }), { cups: false, fate: false, leak: false }); // なくした仕掛けは消え、足した仕掛けは最初の設定
  a.deepEqual(mergeTricks(LIST, undefined), startOf(LIST));
  for (const bad of [null, [], "cups", 1, { nope: true }, { cups: "yes" }, { __proto__: null, constructor: true }]) a.equal(mergeTricks(LIST, startOf(LIST), bad), null);
  a.deepEqual(changedRules(LIST, { cups: true, fate: true }).map((x) => x.id), ["fate"]);
});

t("画面: 選ぶと変わった物だけが届き、次に開いた時も残る。サーバーの値に合わせられる", () => {
  const { window } = new JSDOM("<!doctype html><body>", { url: "https://dice.test" }), saved = {}; for (const k of ["document", "localStorage"]) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: window[k], configurable: true, writable: true }); }
  try {
    const got = [], x = createTricks({ list: LIST, key: "g", onchange: (p) => got.push(p) }), [cups, , leak] = x.el.querySelectorAll("input"), click = (box) => box.click();
    a.equal(x.el.open, false); a.match(x.el.querySelector("summary").textContent, /カップ/); a.equal(cups.checked, true); a.match(x.el.textContent, /ルールが変わる/);
    document.body.append(x.el); click(leak); a.deepEqual(got, [{ cups: false, leak: true }]); a.equal(cups.checked, false);
    a.deepEqual(createTricks({ list: LIST, key: "g" }).value(), { cups: false, fate: false, leak: true }); a.deepEqual(createTricks({ list: LIST, key: "other" }).value(), startOf(LIST));
    x.update({ cups: false, fate: false, leak: false }); a.match(x.el.querySelector("summary").textContent, /なし/); a.equal(got.length, 1);
    localStorage.setItem("arena-tricks-g", "{こわれた"); a.deepEqual(createTricks({ list: LIST, key: "g" }).value(), startOf(LIST));
    a.equal(ruleNotice(LIST, startOf(LIST)), null); a.match(ruleNotice(LIST, { fate: true }).textContent, /今日の特別ルール.*運命/);
    a.equal(document.querySelectorAll('link[href="/tricks.css"]').length, 1);
  } finally { for (const [k, d] of Object.entries(saved)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
});
