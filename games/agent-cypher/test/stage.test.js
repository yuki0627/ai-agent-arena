// 会場の画面（stage.js）の、声援の数え方と結果の表示。絵・音・観客席の通信は代用品に替え、届いた様子と声援だけを渡す
import t, { mock } from "node:test";
import a from "node:assert/strict";
import { registerHooks } from "node:module";
import { JSDOM } from "jsdom";

const code = (text) => `data:text/javascript,${encodeURIComponent(text)}`, STUBS = {
  "./arena.js": code(`export const prepare = async () => {}, robot = () => document.createElement("i");
    export const createArena = ({ roster }) => { const n = roster.map(() => 0); return { root: document.createElement("div"), duel: null, cheer(i, k = 1) { if (i >= 0) n[i] += k; }, voices: () => n, roars(list) { globalThis.crowdSeat.roars = list; }, votes() {}, speak() {}, stop() {} }; };`),
  "./sound.js": code(`export const play = () => {}, silent = () => false, soundPanel = () => ({ el: document.createElement("div"), voice: { hush() {}, play() {} }, scene() {}, end() {} });`),
  "/crowd.js": code(`export const crowdBoard = ({ oncheer }) => { const box = () => document.createElement("div"), seat = globalThis.crowdSeat; seat.oncheer = oncheer; return { el: box(), seats: box(), join: box(), view: () => seat.view, close() {} }; };`),
};
registerHooks({ resolve: (spec, ctx, next) => (Object.hasOwn(STUBS, spec) ? { url: STUBS[spec], format: "module", shortCircuit: true } : next(spec, ctx)) });

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done)); };
const NAMES = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`p${i + 1}`, `機体${i + 1}`])), ONE = ["p1", "p2", "p3", "p4"], TWO = ["p5", "p6", "p7", "p8"];
let rev = 0;
const view = (phase, step, no, players, best) => ({
  role: "watch", mode: "battle", phase, step, rev: ++rev, now: Date.now(), crowd: { room: "r", key: "k" }, entrants: Object.entries(NAMES).map(([id, name]) => ({ id, name, type: "standard" })),
  match: { no, label: `第${no}戦`, stage: null, players, slots: [0, 1, 2, 3], arena: null, gift: null, startsAt: Date.now(), ...(phase === "result" && { rows: players.map((id, i) => ({ id, rank: i + 1, kills: 0, damage: 0, hp: i ? 0 : 50, outAt: i ? 100 : null, drawn: false, dq: false, ...(best && { best }) })) }) },
});

// 最初の様子 first で会場の画面を開く。show は次の様子を届け、cheer は no 戦目への声援を届ける
async function hall(first, run) {
  const { window } = new JSDOM('<!doctype html><body><div id="app"></div><div id="toast"></div>', { url: "https://arena.test/games/agent-cypher/host/room" }), saved = {}, sockets = [], seat = { view: null, oncheer: null };
  class Socket { constructor() { this.readyState = 1; sockets.push(this); } send() {} close() {} }
  class Observer { observe() {} disconnect() {} takeRecords() { return []; } }
  const globals = { window, document: window.document, location: window.location, localStorage: window.localStorage, innerWidth: 1280, innerHeight: 720, WebSocket: Socket, ResizeObserver: Observer, MutationObserver: Observer, matchMedia: () => ({ matches: true }), requestAnimationFrame: () => 1,
    addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window), crowdSeat: seat, fetch: async (url) => ({ ok: true, json: async () => (url.includes("/record/") ? {} : { view: first }) }) };
  for (const [k, value] of Object.entries(globals)) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value, configurable: true, writable: true }); }
  mock.timers.enable({ apis: ["setInterval"] }); // 画面が続ける問い合わせで、テストが終わらなくならないように
  try {
    const { enterStage } = await import("../public/stage.js"), root = window.document.getElementById("app"); enterStage(root, "room", "token"); await settle();
    // 戦闘の画面は、途中で失敗しても、その文を出すだけで止まらない。見逃さないよう、場面が変わるたびに確かめる
    const sound = () => a.equal(root.querySelector(".battle .waiting")?.textContent, undefined, "戦闘の画面に、読み込みの失敗が出ている"); sound();
    await run({
      root, roars: () => seat.roars, loud: () => [...root.querySelectorAll(".crowdnews .loud")].map((x) => x.textContent), news: () => root.querySelector(".crowdnews")?.textContent ?? "",
      async show(v) { sockets.at(-1).onmessage({ data: JSON.stringify({ type: "view", view: v }) }); await settle(); sound(); },
      cheer(no, option, n) { seat.view = { cheer: { id: `cheer-${no}` } }; seat.oncheer({ id: 1, option, n, word: "いけー！" }); },
    });
  } finally { mock.timers.reset(); for (const [k, d] of Object.entries(saved)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
}

t("戦闘の画面: 開いた時にもう出ていた掛け声も、後から届いた掛け声も、描く側へ渡す", () => {
  const first = { who: 1, word: 0, at: 6000 }, second = { who: 2, word: 1, at: 7000 }, battle = (list) => { const v = view("battle", 4, 1, ONE); v.match.roars = { on: true, list }; return v; };
  return hall(battle([first]), async ({ show, roars }) => { a.deepEqual(roars(), [first]); await show(battle([first, second])); a.deepEqual(roars(), [first, second]); });
});
t("声援の最多: その戦いの結果にだけ、その戦いの出場者の名前で出る", () => hall(view("battle", 4, 1, ONE), async ({ show, cheer, loud, news }) => {
  cheer(1, "p2", 5); cheer(1, "p1", 2); await show(view("result", 5, 1, ONE)); a.deepEqual(loud(), ["機体2"]); a.match(news(), /5回/);
}));
t("声援の最多: 通信が切れて、別の戦いの結果に戻った時は、前の戦いの声援を出さない", async () => {
  await hall(view("battle", 4, 1, ONE), async ({ show, cheer, loud }) => { cheer(1, "p1", 5); await show(view("result", 8, 2, TWO)); a.deepEqual(loud(), [], "出場者が違う戦い"); });
  await hall(view("battle", 4, 1, ONE), async ({ show, cheer, loud }) => { cheer(1, "p1", 5); await show(view("result", 8, 2, ["p4", "p3", "p2", "p1"])); a.deepEqual(loud(), [], "同じ4機の、並びが違う戦い"); });
});
t("声援の最多: 次の戦いへの声援が、場面の知らせより先に届いても、前の戦いに足さず、次の戦いで数える", () => hall(view("battle", 4, 1, ONE), async ({ show, cheer, loud, news }) => {
  cheer(1, "p2", 4); cheer(2, "p1", 9); await show(view("result", 5, 1, ONE)); a.deepEqual(loud(), ["機体2"]); a.match(news(), /4回/);
  await show(view("battle", 7, 2, ONE)); await show(view("result", 8, 2, ONE)); a.deepEqual(loud(), ["機体1"]); a.match(news(), /9回/);
}));
t("効いた一行: 割合が無い物や0の物は、会場の画面に出さない", () => hall(view("result", 5, 1, ONE, { text: "敵が近ければ格闘する", share: null }), async ({ root, show }) => {
  a.equal(root.querySelector(".best"), null); a.ok(!root.textContent.includes("null%")); await show(view("result", 6, 2, ONE, { text: "敵が近ければ格闘する", share: 0 })); a.equal(root.querySelector(".best"), null);
  await show(view("result", 7, 3, ONE, { text: "敵が近ければ格闘する", share: 40 })); a.match(root.querySelector(".best").textContent, /40%/);
}));
