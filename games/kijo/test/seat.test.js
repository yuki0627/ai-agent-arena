// 観客のスマホの画面（public/seat.js）。共通の部品（/crowd.js の crowdPhone）を本物のまま埋め込み、サーバーから届く状態だけを作って渡す
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import "../../../test/site-modules.js";
import { Fans } from "../src/fans.js";

const ROOM = "r".repeat(22), SOLDIERS = ["blue", "orange"].flatMap((s) => [1, 2, 3, 4, 5].map((n) => ({ id: `${s}-${n}`, label: `${s === "blue" ? "青" : "橙"}${n}番`, color: s === "blue" ? "#1f6fc4" : "#c2540f" })));
const { window } = new JSDOM('<!doctype html><body><main id="seat"></main>', { url: `https://arena.test/games/kijo/seat#${ROOM}` }), sockets = [];
window.localStorage.setItem(`arena-crowd-kijo-${ROOM}`, JSON.stringify({ key: "k".repeat(22), name: "ゆき" }));
for (const k of ["window", "document", "location", "localStorage", "MutationObserver", "FormData"]) Object.defineProperty(globalThis, k, { value: k === "window" ? window : window[k], configurable: true, writable: true });
const every = globalThis.setInterval; globalThis.setInterval = (...x) => every(...x).unref(); // つながっているかを確かめる時計が、テストの後も残って終わらなくなるのを防ぐ
globalThis.addEventListener = () => {}; globalThis.WebSocket = class { constructor(url) { this.url = url; this.readyState = 1; this.sent = []; sockets.push(this); } send(x) { this.sent.push(x); } close() {} };
await import("../public/seat.js");

const root = window.document.getElementById("seat"), ME = { id: 1, name: "ゆき", score: 0, streak: 0, fan: null, fixed: false };
const arrive = async (view) => { sockets[0].onmessage({ data: JSON.stringify({ type: "state", view: { title: "机上作戦", here: 1, me: ME, poll: null, stay: null, cheer: null, ...view } }) }); await new Promise((go) => setTimeout(go, 5)); };
const stay = (no, state, pick) => ({ id: `fan-${no}`, title: "推し", note: "", options: SOLDIERS, state, can: true, pick, total: 1, counts: null, answer: null, ms: null, left: null });
// 声援の画面は、部屋が本当に観客席へ頼む形のまま使う
const asked = [], fans = new Fans({ CROWD_ROOM: { getByName: () => ({ cheer: async (x) => { asked.push(x); return {}; } }) } }, ROOM), SIX = fans.up, pad = async (no, down = []) => { fans.up = SIX.filter((x) => !down.includes(x.label)); await fans.pad(no); return { ...asked.at(-1), words: ["いけー！"], of: null }; };
const chosen = () => root.querySelector('.targets [aria-pressed="true"]')?.textContent ?? null, tap = async (label) => { [...root.querySelectorAll(".targets button")].find((b) => b.textContent === label).click(); await new Promise((go) => setTimeout(go, 5)); };

test("声援の画面は、最初の推しを選んだ所から始まる。倒れたら自分で選び直す。前の試合の相手は、次の試合へ持ち越さない", async () => {
  assert.match(sockets[0].url, new RegExp(`/ws/crowd/kijo/${ROOM}$`));
  await arrive({ stay: stay(1, "open", "blue-1") }); await arrive({ stay: stay(1, "flipped", "blue-1"), cheer: await pad(1, ["橙5番"]) }); assert.equal(chosen(), "青1番", "もう一度選ばせない"); assert.equal(root.querySelectorAll(".words button").length, 1);
  await arrive({ stay: stay(1, "flipped", "blue-1"), cheer: await pad(1, ["橙5番", "青1番"]) }); assert.equal(chosen(), null, "勝手に別の兵士へは移さない"); assert.equal(root.querySelectorAll(".words button").length, 0);
  await tap("橙2番"); await arrive({ stay: stay(1, "flipped", "blue-1"), cheer: await pad(1, ["橙5番", "青1番", "青4番"]) }); assert.equal(chosen(), "橙2番", "ほかの兵士が倒れても、選んだ相手のまま");
  await arrive({ stay: stay(2, "open", null) }); await arrive({ stay: stay(2, "open", "blue-3") }); await arrive({ stay: stay(2, "flipped", "blue-3"), cheer: await pad(2) }); assert.equal(chosen(), "青3番");
  await arrive({ stay: stay(3, "open", null) }); await arrive({ stay: stay(3, "flipped", null), cheer: await pad(3) }); assert.equal(chosen(), null, "推しを選ばなかった試合に、前の試合の相手が残っている");
});

test("スマホのページと CSS は、同じ部屋の番号を # で受け取る形で置いてある", () => {
  const html = readFileSync(new URL("../public/seat.html", import.meta.url), "utf8"); assert.match(html, /id="seat"/); assert.match(html, /href="\/games\/kijo\/seat\.css"/); assert.ok(existsSync(new URL("../public/seat.css", import.meta.url)));
  // 共通の /crowd.css は、/crowd.js が後から読み込む。負けないよう、席の中の決まりは全部 #seat から書く
  const css = readFileSync(new URL("../public/seat.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{/g, ""); for (const [, rule] of css.matchAll(/([^{}]+)\{/g)) assert.match(rule.trim(), /^(:root|body(::before)?$|#seat)/, rule.trim());
});
