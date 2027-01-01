// 入口の画面。「2人で対戦」を押すと、両方が人になるか。
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import "../../../test/site-modules.js";

const { window } = new JSDOM("<div id=root></div>", { url: "https://arena.test/games/kijo/", pretendToBeVisual: true });
window.matchMedia = () => ({ matches: false }); window.Element.prototype.scrollIntoView = () => {};
Object.assign(globalThis, { window, document: window.document, location: window.location, matchMedia: window.matchMedia, localStorage: window.localStorage, sessionStorage: window.sessionStorage });
const sent = [];
globalThis.fetch = async (url, init) => { if (init?.method === "POST") sent.push(JSON.parse(init.body)); return new Response(JSON.stringify(init?.method === "POST" ? { roomId: "r", urls: { blue: "https://arena.test/b", orange: "https://arena.test/o", spectator: "https://arena.test/s" } } : { aiReady: true }), { headers: { "content-type": "application/json" } }); };
const { home } = await import("../public/home.js");
const root = window.document.querySelector("#root"), later = () => new Promise((go) => setTimeout(go, 20));
const picked = (side) => root.querySelector(`.make .side.${side} input:checked`).value, make = async () => { root.querySelector(".make").requestSubmit(); await later(); };

test("入口: 「2人で対戦」を押すと、両方が人になり、作戦の欄は隠れ、できた部屋の案内に、相手が来ない時の替え方が出る", async () => {
  home(root); assert.deepEqual([picked("blue"), picked("orange")], ["human", "ai"], "押す前は、1人でもすぐ始められる組み合わせ");
  [...root.querySelectorAll(".way")].find((b) => b.textContent.includes("2人で対戦")).click();
  assert.deepEqual([picked("blue"), picked("orange")], ["human", "human"]);
  assert.ok([...root.querySelectorAll(".make .brain")].every((b) => b.hidden));
  await make(); assert.deepEqual([sent.at(-1).blue.kind, sent.at(-1).orange.kind], ["human", "human"]); assert.equal(sent.at(-1).tricks.rescue, true, "救助は、最初からオン");
  assert.match(root.querySelector(".make").textContent, /相手が来ない時は/);
});

test("入口: 「2人で対戦」の後に相手を AI へ替えたら、AI のまま部屋ができる。来ない人がいないので、替え方は出ない", async () => {
  root.replaceChildren(); home(root);
  [...root.querySelectorAll(".way")].find((b) => b.textContent.includes("2人で対戦")).click();
  root.querySelector(".make .side.orange input[value=ai]").click();
  await make(); assert.equal(sent.at(-1).orange.kind, "ai"); assert.doesNotMatch(root.querySelector(".make").textContent, /相手が来ない時は/);
});

test("入口: 「試合を見る」でも、救助は最初からオン。この端末でオフにしていれば、オフのまま部屋を作る", async (t) => {
  const real = globalThis.fetch, asked = []; t.after(() => { globalThis.fetch = real; window.localStorage.clear(); });
  globalThis.fetch = (url, init) => { if (init?.method !== "POST") return real(url, init); asked.push(JSON.parse(init.body)); return new Promise(() => {}); }; // 渡した物だけを見る。部屋の画面へは進まない
  for (const [kept, on] of [[null, true], [{ rescue: false }, false]]) {
    window.localStorage.clear(); if (kept) window.localStorage.setItem("arena-tricks-kijo", JSON.stringify(kept));
    root.replaceChildren(); home(root); [...root.querySelectorAll(".way")].find((b) => b.textContent.includes("試合を見る")).click(); await later(); assert.equal(asked.at(-1).tricks.rescue, on);
  }
  assert.equal(asked.length, 2);
});
