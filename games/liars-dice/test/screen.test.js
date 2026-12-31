// 会場・手元・観客のスマホの画面を、本物の部屋と観客席につないで動かす（通信だけが代用品）
import t, { mock } from "node:test";
import a from "node:assert/strict";
import { JSDOM } from "jsdom";
import { BASE, addCrowd, human, makeRoom, makeServer, program } from "./helpers.js";
import { TRICKS } from "../public/tricks.js";
import "../../../test/site-modules.js";

const OFF = Object.fromEntries(TRICKS.map((x) => [x.id, false])), only = (...ids) => ({ ...OFF, ...Object.fromEntries(ids.map((id) => [id, true])) });
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((ok) => setImmediate(ok)); };
const { window } = new JSDOM('<!doctype html><body><div id="toast"></div></body>', { url: "https://dice.test/" }), store = window.localStorage;
for (const [k, value] of Object.entries({ window, document: window.document, localStorage: store, sessionStorage: window.sessionStorage, location: window.location, FormData: window.FormData, addEventListener: () => {} })) Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
const { enterRoom } = await import("../public/room.js"), { enterVote } = await import("../public/vote.js");

async function play(body, run) {
  mock.timers.enable({ apis: ["Date", "setTimeout", "setInterval"], now: 1_800_000_000_000 }); for (const k of ["log", "warn", "error"]) mock.method(console, k, () => {});
  const nodeFetch = globalThis.fetch, s = makeServer(), desk = addCrowd(s), r = await makeRoom(s, { blue: program("あお"), red: program("あか"), ...body }), seats = desk.of(r.roomId);
  store.clear(); window.document.body.replaceChildren(Object.assign(window.document.createElement("div"), { id: "toast" }));
  globalThis.fetch = async (path, init = {}) => {
    if (!path.startsWith(BASE)) return new Response("", { status: 404 });
    const { status, body: data } = await s.call(init.method ?? "GET", path.slice(BASE.length), init.body, init.headers); return { ok: status < 400, status, json: async () => data };
  };
  globalThis.WebSocket = class {
    constructor(url) {
      this.url = url; this.readyState = 0; const crowd = url.includes("/ws/crowd/");
      this.ready = (crowd ? seats.obj.fetch().then((x) => x.webSocket) : r.knock()).then((ws) => { this.ws = ws; this.say = (text) => (crowd ? seats.obj.webSocketMessage(ws.peer, text) : r.say(ws, text)); ws.received = { push: (m) => this.onmessage?.({ data: JSON.stringify(m) }) }; this.readyState = 1; this.onopen?.(); });
    }
    send(text) { if (text === "ping") this.onmessage?.({ data: "pong" }); else this.say(text); }
    close() { this.readyState = 3; this.ws?.peer.close(1000); }
  };
  const root = () => window.document.body.appendChild(window.document.createElement("div"));
  const open = async (role) => { const el = root(); if (role === "vote") enterVote(el, r.roomId); else enterRoom(el, r.roomId, role, r.tokens[role]); await settle(); return el; };
  const tick = async (ms) => { mock.timers.tick(ms); await settle(); }, ring = async () => { await r.ring(); await settle(); await tick(200); };
  const press = async (el, text) => { const b = [...el.querySelectorAll("button")].find((x) => x.textContent.startsWith(text)); a.ok(b, `「${text}」のボタン: ${el.textContent.slice(0, 200)}`); b.click(); await settle(); await tick(200); };
  const join = async (name) => { const el = await open("vote"), form = el.querySelector("form"); form.querySelector("input").value = name; form.dispatchEvent(new window.Event("submit", { cancelable: true })); await settle(); await tick(200); return el; };
  try { await run({ s, r, seats, open, tick, ring, press, join }); } finally { mock.timers.reset(); mock.restoreAll(); globalThis.fetch = nodeFetch; }
}
const QR = ".crowd-join svg";

t("みんなで見破る: 会場の QR コードは1つ。スマホで予想し、ダウトで選ぶと、判定の後に当たりが出る。会場には開けるまで答えが出ない", () => play({ tricks: only("crowd") }, async ({ r, seats, open, ring, press, join }) => {
  const tv = await open("spectator"); a.equal(tv.querySelectorAll(QR).length, 1); a.equal(tv.querySelectorAll(".gate svg").length, 1, "前の予想用の QR コードは出さない");
  const phone = await join("ゆき"); a.match(phone.textContent, /どちらが勝つ/); await press(phone, "あお"); a.match(tv.querySelector(".gate").textContent, /1人が予想/); a.match(tv.querySelector(".hall").textContent, /ゆき/);
  await press(tv, "試合を始める"); a.equal(tv.querySelector(".gate"), null);
  while (r.obj.room.game.phase === "bidding") { a.doesNotMatch(tv.textContent, /本当（場に|ウソ（場には/, "カップがオフでも、開けるまで隠す"); a.ok([...tv.querySelectorAll(".corner .die")].every((x) => x.classList.contains("secret"))); await ring(); }
  const h = r.obj.room.game.history.at(-1), right = h.truth ? "本当" : "ウソ"; a.equal(h.asked, true);
  a.match(tv.querySelector(".center").textContent, /そろってから開けます/); a.ok([...tv.querySelectorAll(".corner .die")].every((x) => x.classList.contains("secret"))); a.equal(tv.querySelector(".crowd-board").hidden, false);
  await press(phone, right); a.equal(seats.poll("doubt-1-1").picks.size, 1); a.match(tv.querySelector(".crowd-tag[data-state=done]").textContent, /ゆき/);
  await ring(); await ring(); a.match(phone.textContent, /当たり！/); a.match(phone.textContent, /1点/);
}));

t("みんなで見破る: 出番の人の端末で会場の QR コードを開くと、観客ではなく出番の人として入り、答えられない", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, seats, open, press, join, tick }) => {
  const guest = await join("客"); store.clear(); const mine = await open("blue"); await r.post("spectator", "start"); await tick(200);
  a.deepEqual(JSON.parse(store.getItem(`arena-crowd-liars-dice-${r.roomId}`)), { key: r.obj.room.crowd.seats.blue, name: "ゆき" });
  const phone = await open("vote"); a.equal(phone.querySelector("form"), null, "名前を聞かない"); a.equal(seats.obj.people.size, 3);
  const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 6, face: 6 }); await r.move(first === "blue" ? "red" : "blue", { action: "doubt" }); await tick(200);
  a.match(phone.textContent, /今回は、ほかの人が答えます/); a.match(mine.querySelector(".center").textContent, /そろってから開けます/); a.doesNotMatch(mine.textContent, /ウソ！|本当！|あなたの勝ち|あなたの負け/);
  await press(guest, "ウソ"); a.equal(seats.poll("doubt-1-1").picks.size, 1);
}));

t("前の試合に出た人も、次に出番でなければ答えられる。名前を変えると、観客席の名札も変わる", () => play({ blue: human("ゆき"), tricks: only("crowd") }, async ({ r, seats, ring }) => {
  const g = async () => { for (let i = 0; i < 200 && (r.obj.room.game.phase !== "match_over" || r.obj.room.cues?.length); i++) { const { game, rev } = r.obj.room; if (game.phase === "bidding" && game.turn === "blue") await r.post("spectator", "standin", { rev }); else await ring(); } };
  await r.post("spectator", "start"); const { key } = (await r.state("blue")).crowd, me = await seats.phone(1, key); await g();
  await r.post("spectator", "rematch", { edit: true }); await r.post("spectator", "config", { blue: { name: "ゆきこ" } }); await r.post("spectator", "start"); a.equal((await r.state("blue")).crowd.key, key); a.equal(seats.view(me).me.name, "ゆきこ"); await g();
  await r.post("spectator", "rematch", { edit: true }); await r.post("spectator", "config", { blue: { kind: "program" } }); await r.post("spectator", "start"); a.equal((await r.state("blue")).crowd, undefined);
  while (r.obj.room.game.phase === "bidding") await ring(); a.equal(r.obj.room.game.history.at(-1).asked, true); a.equal(seats.view(me).poll.can, true);
}));

t("運命のサイコロ: 試合の前に全員へ知らせ、オンにすると準備完了を押し直してもらう。目は、最後に開けるまで会場にも出ない", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("cups") }, async ({ r, open, press, join, tick, ring }) => {
  const tv = await open("spectator"), mine = await open("blue"), phone = await join("客"), notice = (el) => el.querySelector(".tricks-rule")?.textContent ?? "";
  a.deepEqual([notice(tv), notice(mine)], ["", ""]); await press(mine, "準備完了"); a.equal(r.obj.room.ready.blue, true);
  const box = [...tv.querySelectorAll(".tricks label")].find((x) => x.textContent.includes("運命のサイコロ")).querySelector("input"); box.checked = true; box.dispatchEvent(new window.Event("change")); await tick(700); await tick(200);
  a.equal(r.obj.room.config.tricks.fate, true); a.equal(r.obj.room.ready.blue, false); for (const el of [tv, mine]) a.match(notice(el), /今日の特別ルール.*運命のサイコロ/); a.match(phone.textContent, /今日の特別ルール「運命のサイコロ」/);
  await press(mine, "準備完了"); await r.post("spectator", "config", { tricks: { tower: true } }); a.equal(r.obj.room.ready.blue, true, "見せ方だけの仕掛けでは、押し直さない");
  await r.post("spectator", "start"); const g = r.obj.room.game; g.score = { blue: 2, red: 2 }; g.fate = 4; Object.assign(g, { dice: { blue: [1, 2, 3], red: [1, 2, 3] }, turn: "blue" }); r.obj.save(); r.obj.broadcast(); await settle(); // 最後のラウンドの形にする
  await r.move("blue", { action: "bid", count: 1, face: 4 }); await tick(200); const fate = (el) => el.querySelector(".fate .die"); for (const el of [tv, mine]) a.ok(fate(el).classList.contains("secret"));
  await r.move("red", { action: "doubt" }); await tick(6000); a.ok(fate(tv).classList.contains("secret"), "最後まで伏せる"); await tick(9000); for (const el of [tv, mine]) a.equal(fate(el).getAttribute("aria-label"), "4の目"); a.match(tv.querySelector(".center").textContent, /本当！/);
  for (let i = 0; i < 5 && r.obj.room.cues?.length; i++) await ring(); a.equal(r.obj.room.game.phase, "match_over");
}));

t("全部オン・全部オフ: 会場とスマホの画面を開いたまま、最後まで進む。終わると、見破った人が会場に出る", async () => {
  for (const tricks of [{ ...OFF, cups: true, crowd: true, tower: true, edge: true, fate: true }, only("shadow"), OFF]) await play({ tricks }, async ({ r, seats, open, press, ring, join, tick }) => {
    const tv = await open("spectator"), phone = await join("ゆき"); await press(tv, "試合を始める");
    for (let i = 0; i < 300 && (r.obj.room.game.phase !== "match_over" || r.obj.room.cues?.length); i++) {
      await ring(); const poll = seats.obj.pollView("now", null); if (poll?.state === "open" && !poll.total) await press(phone, r.obj.room.game.history.at(-1).truth ? "本当" : "ウソ");
    }
    await tick(20000); a.equal(r.obj.room.game.phase, "match_over"); a.match(tv.querySelector(".panel").textContent, /の優勝！/); a.equal(/今日いちばん見破った人.*ゆき/.test(tv.querySelector(".panel").textContent), !!tricks.crowd);
    a.ok(seats.obj.people.get(1)); await press(tv, "次の試合へ"); a.equal(tv.querySelectorAll(QR).length, 1); a.match(phone.textContent, /どちらが勝つ/);
  });
});
