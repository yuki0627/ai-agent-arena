// 会場・手元・観客のスマホの画面を、本物の部屋と観客席につないで動かす（通信だけが代用品）
import t, { mock } from "node:test";
import a from "node:assert/strict";
import { JSDOM } from "jsdom";
import { BASE, addCrowd, human, makeRoom, makeServer, program, useBrowser } from "./helpers.js";
import { TRICKS } from "../public/tricks.js";
import { revealPlan } from "../public/reveal.js";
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
  const enter = async (el, name) => { const form = el.querySelector("form"); form.querySelector("input").value = name; form.dispatchEvent(new window.Event("submit", { cancelable: true })); await settle(); await tick(200); return el; }, join = async (name) => enter(await open("vote"), name);
  // 別のブラウザの観客。通信だけをする（画面を開くと、このテストの localStorage と Cookie を読むので、手元と同じブラウザの人になってしまう）
  const stranger = async () => { const ws = await seats.phone(1); await tick(200); return ws; }, vote = async (ws, text) => { await seats.pick(ws, "doubt-1-1", text === "本当" ? "true" : "lie"); await settle(); await tick(200); };
  try { await run({ s, r, seats, open, tick, ring, press, join, enter, stranger, vote }); } finally { mock.timers.reset(); mock.restoreAll(); globalThis.fetch = nodeFetch; }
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

t("みんなで見破る: 出番の人の端末で開いた観客席からは、先に開いていても、名前を入れる途中でも、答えられない", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, seats, open, enter, tick, stranger, vote }) => {
  const guest = await stranger(), early = await open("vote"), mine = await open("blue"); await enter(early, "ゆうき"); await r.post("spectator", "start"); await tick(200);
  a.deepEqual([JSON.parse(store.getItem(`arena-crowd-liars-dice-${r.roomId}`)).key], r.obj.room.crowd.seats.blue);
  const phone = await open("vote"); a.equal(phone.querySelector("form"), null, "名前を聞かない"); a.equal(seats.obj.people.size, 2, "先に開いていた観客席と、同じ人");
  const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 6, face: 6 }); await r.move(first === "blue" ? "red" : "blue", { action: "doubt" }); await tick(200);
  for (const el of [phone, early]) a.match(el.textContent, /今回は、ほかの人が答えます/); a.match(mine.querySelector(".center").textContent, /そろってから開けます/); a.doesNotMatch(mine.textContent, /ウソ！|本当！|あなたの勝ち|あなたの負け/);
  await vote(guest, "ウソ"); a.equal(seats.poll("doubt-1-1").picks.size, 1); a.equal(mine.querySelectorAll(".corner.red .die.secret").length, 3);
  for (let i = 0; i < 2; i++) { await r.ring(); await tick(200); } a.match(mine.textContent, /あなたの勝ち|あなたの負け/, "選び終わると、手元にも答えが届いて、続きが動く");
}));

t("試合の途中で開いた2台目の手元も、開いた時に登録される",() => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, open, tick }) => {
  await open("blue"); await r.post("spectator", "start"); await tick(200); a.equal(r.obj.room.crowd.seats.blue.length, 1); store.clear(); await open("blue"); await tick(200); a.equal(r.obj.room.crowd.seats.blue.length, 2);
}));

t("手元の画面は、最初の通信から全部に、端末の番号を付ける。WebSocket の名乗りが届かなくても、出目を受け取った時には登録が済んでいる。同じ番号は1つと数える", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, open, press, tick }) => {
  const Socket = globalThis.WebSocket, sockets = [], hellos = [], real = globalThis.fetch, calls = []; let lose = true;
  globalThis.fetch = (path, init) => { if (/role=blue/.test(path)) calls.push([path, init.headers["x-arena-seat"]]); return real(path, init); };
  globalThis.WebSocket = class extends Socket { constructor(url) { super(url); sockets.push(this); } send(text) { if (text.includes('"hello"')) { hellos.push(JSON.parse(text).seat); if (lose) return; } super.send(text); } };
  const cut = async () => { const ws = sockets.at(-1); ws.close(); ws.onclose({ code: 1006 }); await tick(1000); await tick(200); }, seats = () => r.obj.room.crowd.seats.blue ?? [];
  await r.post("spectator", "start"); const mine = await open("blue"), { key } = JSON.parse(store.getItem(`arena-crowd-liars-dice-${r.roomId}`)); a.equal(mine.querySelectorAll(".corner.blue .die:not(.secret)").length, 3, "出目は、最初の HTTP で届く"); a.deepEqual(seats(), [key]);
  lose = false; await cut(); await cut(); a.deepEqual([sockets.length, seats()], [3, [key]], "つなぎ直しても、増えない"); a.deepEqual(hellos, [key, key, key]);
  r.obj.room.game.turn = "blue"; r.obj.room.rev += 1; r.obj.save(); r.obj.broadcast(); await settle(); await press(mine, "宣言する！"); a.equal(r.obj.room.game.bids.length, 1);
  a.ok(calls.some(([path]) => path.includes("/move"))); for (const [path, seat] of calls) { a.equal(seat, key, path); a.ok(!path.includes(key), "番号は URL に載せない"); }
}));

t("保存できない端末でも、ページを開いている間は同じ番号を使う", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, open, tick }) => {
  // 観客席の番号だけが保存できない
  const kept = globalThis.localStorage, guard = (k) => { if (k.startsWith("arena-crowd")) throw new Error("x"); }, Socket = globalThis.WebSocket, sockets = [];
  globalThis.localStorage = { getItem(k) { guard(k); return store.getItem(k); }, setItem(k, x) { guard(k); store.setItem(k, x); }, removeItem: (k) => store.removeItem(k) }; globalThis.WebSocket = class extends Socket { constructor(url) { super(url); sockets.push(this); } };
  try {
    await r.post("spectator", "start"); await open("blue");
    for (let i = 0; i < 3; i++) { const ws = sockets.at(-1); ws.close(); ws.onclose({ code: 1006 }); await tick(1000); await tick(200); }
    a.equal(sockets.length, 4); a.equal(r.obj.room.crowd.seats.blue.length, 1);
  } finally { globalThis.localStorage = kept; }
}));

for (const storage of ["full", "denied"]) for (const cookies of [true, false]) for (const early of [true, false]) t(`localStorage に残せないブラウザ（${storage}、Cookie ${cookies ? "あり" : "なし"}、${early ? "観客席" : "手元"}が先）: 手元と観客席を同時に開いても、出場者は0点、一般の観客は1点`, () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, seats, open, press, enter, tick, stranger, vote }) => {
  const guest = await stranger(), browser = useBrowser(window, { storage, cookies }); let phone;
  const sit = async () => { phone = await open("vote"); if (phone.querySelector("form")) await enter(phone, "ゆうき"); };
  try {
    if (early) { await sit(); await press(phone, "けん"); a.equal(seats.poll("win-1").picks.size, 1, "点の付かない予想は、どのブラウザからでもできる"); }
    await open("blue"); await r.post("spectator", "start"); await tick(200); if (!early) await sit();
    const [one, me] = [...seats.obj.people.values()]; a.equal(seats.obj.people.size, 2); a.equal(r.obj.room.crowd.seats.blue.length, 1); a.equal(r.obj.room.crowd.seats.blue[0] === me.key, cookies, "Cookie に残せれば、同じ番号になる"); a.deepEqual([!!one.apart, !!me.apart], [false, !cookies]);
    const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 6, face: 6 }); await r.move(first === "blue" ? "red" : "blue", { action: "doubt" }); await tick(200); const h = r.obj.room.game.history.at(-1); a.equal(h.asked, true);
    a.equal(phone.querySelector(".options"), null); a.match(phone.textContent, cookies ? /今回は、ほかの人が答えます/ : /点の付く質問には答えられません/);
    await vote(guest, h.truth ? "本当" : "ウソ"); for (let i = 0; i < 2; i++) { await r.ring(); await tick(200); }
    a.equal(seats.poll("doubt-1-1").state, "shown"); a.deepEqual([one.score, me.score], [1, 0]);
  } finally { browser.close(); }
}));

// 手元を開いた時は、どこにも残せなかった。その後で残せるようになり、同じブラウザの観客席が、別の番号を作る
const doubtNow = async (r, tick) => { const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 6, face: 6 }); await r.move(first === "blue" ? "red" : "blue", { action: "doubt" }); await tick(200); const h = r.obj.room.game.history.at(-1); a.equal(h.asked, true); return h.truth ? "本当" : "ウソ"; };
for (const storage of ["denied", "full"]) for (const heal of ["cookies", "storage"]) for (const order of ["手元→観客席→開始", "手元→開始→観客席", "開始→手元→観客席"]) t(`手元を開いた後に、${heal === "cookies" ? "Cookie" : "localStorage"} に残せるようになったブラウザ（${storage}、${order}）: 出場者は0点、先にいた一般の観客は1点`, () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, seats, open, enter, tick, stranger, vote }) => {
  const guest = await stranger(), browser = useBrowser(window, { storage, cookies: false }); let phone;
  const steps = { 手元: () => open("blue"), 開始: async () => { await r.post("spectator", "start"); await tick(200); }, 観客席: async () => { if (heal === "cookies") browser.cookies = true; else browser.storage = "ok"; phone = await open("vote"); if (phone.querySelector("form")) await enter(phone, "ゆうき"); } };
  try {
    for (const step of order.split("→")) await steps[step]();
    const [one, me] = [...seats.obj.people.values()]; a.equal(seats.obj.people.size, 2); a.equal(me.apart, undefined, "観客席は、番号を残せている"); if (order.endsWith("観客席")) a.ok(!r.obj.room.crowd.seats.blue.includes(me.key), "手元とは、違う番号になっている");
    const right = await doubtNow(r, tick); a.equal(phone.querySelector(".options"), null); a.match(phone.textContent, /今回は、ほかの人が答えます/);
    await vote(guest, right); for (let i = 0; i < 2; i++) { await r.ring(); await tick(200); }
    a.equal(seats.poll("doubt-1-1").state, "shown"); a.deepEqual([one.score, me.score], [1, 0]);
  } finally { browser.close(); }
}));

// 逆の順番。観客席に入った時は残せたのに、その後で残せなくなり、手元が別の番号を作る
for (const storage of ["denied", "full"]) for (const cookies of [true, false]) for (const back of [true, false]) t(`観客席に入った後に、localStorage に残せなくなったブラウザ（${storage}、Cookie ${cookies ? "あり" : "なし"}、画面の切り替え${back ? "あり" : "なし"}）: 出場者は0点、一般の観客は1点`, () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, seats, open, enter, tick, stranger, vote }) => {
  const guest = await stranger(), browser = useBrowser(window, { cookies });
  try {
    const phone = await enter(await open("vote"), "ゆうき"), [one, me] = [...seats.obj.people.values()]; a.equal(me.apart, undefined, "入った時は、番号を残せている");
    browser.storage = storage; await open("blue"); await r.post("spectator", "start"); await tick(200); const [hand] = r.obj.room.crowd.seats.blue; a.equal(hand === me.key, storage === "full", "拒否されると、手元は別の番号になる");
    if (back) { window.document.dispatchEvent(new window.Event("visibilitychange")); await settle(); await tick(200); }
    const right = await doubtNow(r, tick); a.equal(phone.querySelector(".options"), null); a.match(phone.textContent, storage === "denied" && !cookies ? /点の付く質問には答えられません/ : /今回は、ほかの人が答えます/); a.deepEqual(seats.obj.pollView("now", null).cannot, [me.id]);
    await vote(guest, right); for (let i = 0; i < 2; i++) { await r.ring(); await tick(200); }
    a.equal(seats.poll("doubt-1-1").state, "shown"); a.deepEqual([one.score, me.score], [1, 0]);
  } finally { browser.close(); }
}));

t("観客席に入った後に、保存したデータを消してから手元を開いても: 出場者は0点、一般の観客は1点", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, seats, open, enter, tick, stranger, vote }) => {
  const guest = await stranger(), browser = useBrowser(window);
  try {
    const phone = await enter(await open("vote"), "ゆうき"), [one, me] = [...seats.obj.people.values()]; store.clear();
    await open("blue"); await r.post("spectator", "start"); await tick(200); a.equal(r.obj.room.crowd.seats.blue.includes(me.key), false, "手元は別の番号になる");
    const right = await doubtNow(r, tick); a.equal(phone.querySelector(".options"), null); a.match(phone.textContent, /今回は、ほかの人が答えます/); a.deepEqual(seats.obj.pollView("now", null).cannot, [me.id]);
    await vote(guest, right); for (let i = 0; i < 2; i++) { await r.ring(); await tick(200); }
    a.equal(seats.poll("doubt-1-1").state, "shown"); a.deepEqual([one.score, me.score], [1, 0]);
  } finally { browser.close(); }
}));

// 観客席の画面は、Cookie が止まっていたことに気付かない。手元が、部屋から状態が届いた時に確かめ直して、観客席の番号も登録する
t("Cookie だけに残せるブラウザで、手元を開く間だけ Cookie を止め、試合中に許可し直しても: 出場者は0点、一般の観客は1点", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, seats, open, enter, tick, stranger, vote }) => {
  const guest = await stranger(), browser = useBrowser(window, { storage: "denied" });
  try {
    const phone = await enter(await open("vote"), "ゆうき"), [one, me] = [...seats.obj.people.values()]; a.equal(me.apart, undefined, "入った時は、番号を残せている");
    browser.cookies = false; await open("blue"); await r.post("spectator", "start"); await tick(200); a.equal(r.obj.room.crowd.seats.blue.includes(me.key), false, "手元は別の番号になる"); browser.cookies = true;
    const right = await doubtNow(r, tick); a.equal(r.obj.room.crowd.seats.blue.includes(me.key), true); a.equal(phone.querySelector(".options"), null); a.match(phone.textContent, /今回は、ほかの人が答えます/); a.deepEqual(seats.obj.pollView("now", null).cannot, [me.id]);
    await vote(guest, right); for (let i = 0; i < 2; i++) { await r.ring(); await tick(200); }
    a.equal(seats.poll("doubt-1-1").state, "shown"); a.deepEqual([one.score, me.score], [1, 0]);
  } finally { browser.close(); }
}));

for (const hand of [false, true]) for (const again of [true, false]) t(`番号を残せなかった観客席が、残せるようになってから名前を変えると（${again ? "開き直す" : "そのまま"}）、${hand ? "同じブラウザに手元があれば、答えられないまま" : "一般の観客なら、点の付く質問に答えられる"}`, () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, seats, open, press, enter, tick, stranger, vote }) => {
  const guest = await stranger(), browser = useBrowser(window, { storage: "denied", cookies: false });
  try {
    let phone = await enter(await open("vote"), "ゆうき"); const [one, me] = [...seats.obj.people.values()]; a.equal(me.apart, true); if (hand) await open("blue"); await tick(10);
    browser.cookies = true; await press(phone, "名前を変える"); await enter(phone, "ゆうた"); if (again) phone = await open("vote"); a.equal(seats.obj.people.size, 2, "同じ人のまま"); a.deepEqual([me.name, me.apart], ["ゆうた", undefined]);
    await r.post("spectator", "start"); await tick(200); const right = await doubtNow(r, tick); if (hand) { a.equal(phone.querySelector(".options"), null); a.match(phone.textContent, /今回は、ほかの人が答えます/); } else await press(phone, right);
    await vote(guest, right); for (let i = 0; i < 2; i++) { await r.ring(); await tick(200); } a.equal(seats.poll("doubt-1-1").state, "shown"); a.deepEqual([one.score, me.score], [1, hand ? 0 : 1]);
  } finally { browser.close(); }
}));

t("勝者予想: 名前とルールを変える前に押した答えが、聞き直した後に遅れて届いても、スマホにも集計にも、新しい相手への予想として残らない", () => play({ tricks: only() }, async ({ r, seats, open, press, enter, tick }) => {
  const Socket = globalThis.WebSocket; let held = null; globalThis.WebSocket = class extends Socket { send(text) { if (held && text.includes('"pick"')) held.push(() => super.send(text)); else super.send(text); } };
  const phone = await enter(await open("vote"), "ゆき"), on = () => phone.querySelectorAll('.options [aria-pressed="true"]').length; held = []; await press(phone, "あお"); a.deepEqual([held.length, on(), seats.poll("win-1").picks.size], [1, 1, 0]);
  await r.post("spectator", "config", { blue: { name: "そら" }, red: { name: "ほのお" }, tricks: { fate: true } }); await tick(200); a.match(phone.textContent, /そら/); a.equal(on(), 0, "聞き直されたら、選んでいない形に戻る");
  const [late] = held; held = null; late(); await settle(); await tick(200); a.deepEqual([on(), seats.poll("win-1").picks.size], [0, 0]); await r.post("spectator", "start"); await tick(200); a.deepEqual([r.obj.room.crowd.vote.blue, r.obj.room.crowd.vote.red], [0, 0]);
}));

t("手元を開いた後に残せるようになったら、画面を切り替えた時に、手元と観客席の両方の番号を登録する。そろった後は、後から来た一般の観客も答えられる", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, seats, open, enter, tick }) => {
  const browser = useBrowser(window, { storage: "denied", cookies: false });
  try {
    await open("blue"); await r.post("spectator", "start"); await tick(200); const { crowd } = r.obj.room, [hand] = crowd.seats.blue; a.deepEqual(Object.keys(crowd.loose), [hand]);
    browser.cookies = true; await enter(await open("vote"), "ゆうき"); const [me] = seats.obj.people.values(); a.notEqual(me.key, hand); const late = await seats.phone(9);
    window.document.dispatchEvent(new window.Event("visibilitychange")); await settle(); await tick(200); a.deepEqual([r.obj.room.crowd.seats.blue, r.obj.room.crowd.loose], [[hand, me.key], {}]);
    await doubtNow(r, tick); const { cannot } = seats.obj.pollView("now", null); a.deepEqual(cannot, [me.id]); a.equal(seats.view(late).poll.can, true);
  } finally { browser.close(); }
}));

for (const [storage, cookies] of [["ok", true], ["denied", false]]) t(`観客席のURLの # に番号を書いても、その番号では入らない（localStorage ${storage}、Cookie ${cookies ? "あり" : "なし"}）: 出場者は0点、一般の観客は1点`, () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, seats, open, enter, tick, stranger, vote }) => {
  const guest = await stranger(), browser = useBrowser(window, { storage, cookies }), place = globalThis.location, fake = "f".repeat(22);
  try {
    await open("blue"); await r.post("spectator", "start"); await tick(200);
    const phone = window.document.body.appendChild(Object.assign(window.document.createElement("main"), { id: "crowd" })); globalThis.location = new URL(`https://dice.test/crowd/liars-dice/${r.roomId}#${fake}`); await import(`../../../site/crowd-page.js?${storage}`); await settle(); if (phone.querySelector("form")) await enter(phone, "ゆうき"); await tick(200);
    const [one, me] = [...seats.obj.people.values()]; a.equal(seats.obj.people.size, 2); a.notEqual(me.key, fake); a.equal(r.obj.room.crowd.seats.blue.includes(me.key), cookies); a.equal(!!me.apart, !cookies);
    const right = await doubtNow(r, tick); a.equal(phone.querySelector(".options"), null); await vote(guest, right); for (let i = 0; i < 2; i++) { await r.ring(); await tick(200); }
    a.equal(seats.poll("doubt-1-1").state, "shown"); a.deepEqual([one.score, me.score], [1, 0]);
  } finally { globalThis.location = place; browser.close(); }
}));

t("観客席を開いた後に localStorage の空きができても、手元の画面は、Cookie に残した番号を使う", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, seats, open, enter, tick }) => {
  const browser = useBrowser(window, { storage: "full" });
  try {
    await enter(await open("vote"), "ゆうき"); browser.storage = "ok"; await open("blue"); await r.post("spectator", "start"); await tick(200);
    const [me] = seats.obj.people.values(); a.deepEqual(r.obj.room.crowd.seats.blue, [me.key]); a.equal(JSON.parse(store.getItem(`arena-crowd-liars-dice-${r.roomId}`)).key, me.key);
  } finally { browser.close(); }
}));

t("勝者予想: 締め切りが1度も届かず、優勝を出した後に正解の合図で票が戻っても、会場の結果欄に出る", () => play({ tricks: only() }, async ({ s, r, seats, open, press, ring, join, tick }) => {
  const tv = await open("spectator"), phone = await join("ゆき"), panel = () => tv.querySelector(".panel").textContent, real = s.env.CROWD_ROOM; let closes = 0; await press(phone, "あお");
  s.env.CROWD_ROOM = { getByName: (name) => new Proxy({}, { get: (_, m) => (...x) => (m === "close" ? Promise.reject(new Error(`x${++closes}`)) : real.getByName(name)[m](...x)) }) };
  await press(tv, "試合を始める"); while (r.obj.room.game.phase !== "match_over") await ring(); await tick(20000);
  a.equal(closes, 4); a.equal(r.obj.room.crowd.vote.blue, 0); a.match(panel(), /の優勝！/); a.doesNotMatch(panel(), /会場の予想/);
  for (let i = 0; i < 5 && r.obj.room.cues?.length; i++) await ring();
  a.equal(seats.poll("win-1").state, "shown"); a.match(panel(), /の優勝！/); a.match(panel(), r.obj.room.game.winner === "blue" ? /会場の予想1人中1人が的中/ : /会場の予想1人中0人が的中/);
}));

for (const tricks of [only("cups", "crowd"), only("crowd")]) for (const long of [400, 1300]) t(`手元の読み上げは、観客が選び終わった後も、判定と優勝まで続く。同じ文は2度読まず、画面より先に言わない（カップ ${tricks.cups}、1文 ${long}ミリ秒）`, () => play({ blue: human("ゆき"), red: human("けん"), tricks }, async ({ r, open, stranger, tick }) => {
  const heard = [], when = []; globalThis.SpeechSynthesisUtterance = window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  globalThis.speechSynthesis = window.speechSynthesis = { getVoices: () => [], speak(u) { heard.push(u.text); when.push(Date.now()); u.onstart?.(); setTimeout(() => u.onend?.(), long); }, cancel() {} };
  try {
    await stranger(); const mine = await open("blue"); await r.post("spectator", "start"); mine.querySelector(".voice button, button[aria-pressed]")?.click(); await tick(500); r.obj.room.game.score = { blue: 2, red: 2 };
    const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 2, face: 3 }); await tick(3000); await r.move(first === "blue" ? "red" : "blue", { action: "doubt" }); const v = await r.state("spectator"), lines = v.lines, h = v.game.history.at(-1); a.equal((await r.state("blue")).hold, true); a.ok(lines.at(-1).id.endsWith("-winner"));
    for (let i = 0; i < 300; i++) { if (r.obj.room.cues?.[0]?.at <= Date.now()) await r.ring(); await tick(100); }
    const from = heard.indexOf(lines[0].text); a.deepEqual(heard.slice(from), lines.map((x) => x.text), JSON.stringify(heard));
    const { at } = revealPlan({ dice: h.dice, bid: h.bids.at(-1), say: h.challenge.say, tricks }), said = (id) => when[from + lines.findIndex((x) => x.id.endsWith(id))] - r.obj.room.openedAt;
    ["-count", "-verdict", "-winner"].forEach((id, i) => a.ok(said(id) >= at[i + 1] - 5 && said(id) < at[i + 1] + 3000, `${id} ${said(id)} ${at[i + 1]}`));
  } finally { delete globalThis.speechSynthesis; delete window.speechSynthesis; delete globalThis.SpeechSynthesisUtterance; }
}));

t("準備完了: 名前を保存している間にルールが変わったら、押した時のルールで断られる", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("cups") }, async ({ r, open, press }) => {
  const mine = await open("blue"), real = globalThis.fetch, sent = []; let changed = false;
  globalThis.fetch = async (path, init) => { if (/\/start/.test(path)) sent.push(JSON.parse(init.body)); if (/\/config/.test(path) && !changed) { changed = true; const out = await real(path, init); await r.post("spectator", "config", { tricks: { fate: true } }); await settle(); return out; } return real(path, init); };
  const name = mine.querySelector(".fighter input[type=text]"); name.value = "ゆきこ"; name.dispatchEvent(new window.Event("input", { bubbles: true })); await press(mine, "準備完了");
  a.equal(changed, true); a.deepEqual(sent, [{ seen: "rounds" }]); a.equal(r.obj.room.ready.blue, false);
}));

t("前の試合に出た人も、次の試合で手元を開いていなければ答えられる。人が替わると、前の人はまた答えられる",() => play({ blue: human("ゆき"), tricks: only("crowd") }, async ({ r, seats, ring }) => {
  const g = async () => { for (let i = 0; i < 200 && (r.obj.room.game.phase !== "match_over" || r.obj.room.cues?.length); i++) { const { game, rev } = r.obj.room; if (game.phase === "bidding" && game.turn === "blue") await r.post("spectator", "standin", { rev }); else await ring(); } };
  let hand; const stand = async () => { hand.close(1000); await r.obj.webSocketClose(hand.peer); }, sit = async (n) => { hand = await r.socket("blue", undefined, String(n).repeat(22)); }, again = async (blue) => { await r.post("spectator", "rematch", { edit: true }); await r.post("spectator", "config", { blue }); await r.post("spectator", "start"); };
  const doubt = async () => { while (r.obj.room.game.phase === "bidding") { const { game, rev } = r.obj.room; if (game.turn === "blue" && r.obj.room.config.sides.blue.kind === "human") await r.post("spectator", "standin", { rev }); else await ring(); } }, can = (ws) => seats.view(ws).poll.can;
  const [me, other] = [await seats.phone(1, "1".repeat(22)), await seats.phone(2, "2".repeat(22))]; await r.post("spectator", "start"); await sit(1); await doubt(); a.deepEqual([can(me), can(other)], [false, true]); await g();
  await stand(); await again({ name: "けん" }); await sit(2); await doubt(); a.deepEqual([can(me), can(other), seats.view(me).me.name], [true, false, "客1"], "青を別の人に替えた"); await g();
  await stand(); await again({ kind: "program" }); await doubt(); a.equal(r.obj.room.game.history.at(-1).asked, true); a.deepEqual([can(me), can(other)], [true, true]);
}));

t("運命のサイコロ: 試合の前に全員へ知らせ、オンにすると準備完了を押し直してもらう。目は、最後に開けるまで会場にも出ない", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("cups") }, async ({ r, open, press, join, tick, ring }) => {
  const tv = await open("spectator"), phone = await join("客"), mine = await open("blue"), notice = (el) => el.querySelector(".tricks-rule")?.textContent ?? "";
  a.deepEqual([notice(tv), notice(mine)], ["", ""]); await press(mine, "準備完了"); a.equal(r.obj.room.ready.blue, true);
  const box = [...tv.querySelectorAll(".tricks label")].find((x) => x.textContent.includes("運命のサイコロ")).querySelector("input"); box.checked = true; box.dispatchEvent(new window.Event("change")); await tick(700); await tick(200);
  a.equal(r.obj.room.config.tricks.fate, true); a.equal(r.obj.room.ready.blue, false); for (const el of [tv, mine]) a.match(notice(el), /今日の特別ルール.*運命のサイコロ/); a.match(phone.textContent, /今日の特別ルール「運命のサイコロ」/);
  await press(mine, "準備完了"); await r.post("spectator", "config", { tricks: { tower: true } }); a.equal(r.obj.room.ready.blue, true, "見せ方だけの仕掛けでは、押し直さない");
  await r.post("spectator", "start"); const g = r.obj.room.game; g.score = { blue: 2, red: 2 }; g.fate = 4; Object.assign(g, { dice: { blue: [1, 2, 3], red: [1, 2, 3] }, turn: "blue" }); r.obj.save(); r.obj.broadcast(); await settle(); // 最後のラウンドの形にする
  await r.move("blue", { action: "bid", count: 1, face: 4 }); await tick(200); const fate = (el) => el.querySelector(".fate .die"); for (const el of [tv, mine]) a.ok(fate(el).classList.contains("secret"));
  await r.move("red", { action: "doubt" }); await tick(6000); a.ok(fate(tv).classList.contains("secret"), "最後まで伏せる"); await tick(9000); for (const el of [tv, mine]) a.equal(fate(el).getAttribute("aria-label"), "4の目"); a.match(tv.querySelector(".center").textContent, /本当！/);
  for (let i = 0; i < 5 && r.obj.room.cues?.length; i++) await ring(); a.equal(r.obj.room.game.phase, "match_over");
}));

t("観客用のURL: 最初の通信に失敗しても、つながるまで待って、観客席に入る", () => play({ tricks: only("crowd") }, async ({ open, tick }) => {
  const real = globalThis.fetch; let left = 1; globalThis.fetch = (path, init) => (/role=audience/.test(path) && left-- > 0 ? Promise.reject(new Error("x")) : real(path, init));
  const el = await open("vote"); a.equal(el.querySelector("form"), null); a.match(el.textContent, /つなぎ直しています/); await tick(3000); a.ok(el.querySelector("form")); a.equal(el.querySelector(".picks"), null);
}));

t("見破るだけがオンで、観客席がない時も、会場には開けるまで答えを出さない。まとめて開ける時の運命のサイコロは、個数より先に見せる", () => play({ tricks: only("crowd", "fate") }, async ({ r, open, press, ring, tick }) => {
  r.obj.room.crowd = undefined; const tv = await open("spectator"); await press(tv, "試合を始める"); a.ok([...tv.querySelectorAll(".corner .die")].every((x) => x.classList.contains("secret")));
  Object.assign(r.obj.room.game, { score: { blue: 2, red: 2 }, fate: 4 }); while (r.obj.room.game.phase === "bidding") await ring();
  const h = r.obj.room.game.history.at(-1), { fate, at } = revealPlan({ dice: { ...h.dice, fate: [4] }, bid: h.bids.at(-1), say: h.challenge.say, tricks: only("fate") }), since = () => Date.now() - r.obj.room.openedAt, die = () => tv.querySelector(".fate .die");
  await tick(fate.at - since() - 100); a.ok(die().classList.contains("secret")); await tick(200); a.equal(die().getAttribute("aria-label"), "4の目"); a.ok(since() < at[1]); a.doesNotMatch(tv.querySelector(".center").textContent, /実際は/); await tick(at[1] - since() + 50); a.match(tv.querySelector(".center").textContent, /実際は/);
}));

// 出目と先攻を決めてから、画面に出す
const setUp = (r, game) => { Object.assign(r.obj.room.game, game); r.obj.save(); };
const DICE = { blue: [1, 2, 3], red: [1, 2, 5] };

t("ウソの塔: 会場の画面で、宣言のたびに1個積まれ、無理な宣言ほど大きく揺れる。判定を見せるまで崩れず、ウソなら、ついた人の方へ崩れる", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("tower") }, async ({ r, open, tick }) => {
  const tv = await open("spectator"), mine = await open("blue"), tower = tv.querySelector(".tower"), blocks = () => [...tower.querySelectorAll(".tower-block")], sway = () => parseFloat(tower.querySelector(".tower-blocks").getAttribute("style").match(/--sway: ([\d.]+)deg/)[1]);
  a.equal(tower.hidden, true, "試合の前は出さない"); await r.post("spectator", "start"); setUp(r, { dice: DICE, turn: "blue" }); await tick(200); a.equal(tower.hidden, false); a.match(tower.textContent, /まだ0段/); a.equal(mine.querySelector(".tower"), null, "手元には出さない");
  await r.move("blue", { action: "bid", count: 1, face: 4 }); await tick(200); const [first] = blocks(), low = sway(); a.deepEqual(blocks().map((x) => x.className), ["tower-block blue"]); a.match(tower.textContent, /1段 揺れ 小/);
  await r.move("red", { action: "bid", count: 3, face: 4 }); await tick(200); a.deepEqual(blocks().map((x) => x.className), ["tower-block blue", "tower-block red"]); a.equal(blocks()[0], first, "前の段は作り直さない"); a.ok(sway() > low); a.match(tower.textContent, /2段 揺れ 大/);
  const high = sway(); await r.move("blue", { action: "doubt" }); await tick(3000); a.equal(tower.dataset.fall, ""); a.equal(sway(), high, "ダウトの後も、揺れは変わらない"); a.doesNotMatch(tower.textContent, /崩れ/);
  await tick(3000); a.equal(tower.dataset.fall, "red"); a.match(tower.textContent, /けんの方へ崩れた！/); a.equal(blocks()[0], first);
  await r.ring(); await tick(200); a.equal(r.obj.room.game.round, 2); a.equal(blocks().length, 0); a.equal(tower.dataset.fall, "");
}));

t("ウソの塔: 本当なら崩れない。段が多い時は上の6段だけを描き、段数は全部を数える。オフなら出さない", async () => {
  await play({ blue: human("ゆき"), red: human("けん"), tricks: only("tower") }, async ({ r, open, tick }) => {
    const tv = await open("spectator"), tower = tv.querySelector(".tower"); await r.post("spectator", "start"); setUp(r, { dice: { blue: [1, 2, 3], red: [2, 2, 5] }, turn: "blue" });
    for (const [i, [count, face]] of [[1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [2, 1], [3, 2]].entries()) await r.move(i % 2 ? "red" : "blue", { action: "bid", count, face });
    await tick(200); const blocks = [...tower.querySelectorAll(".tower-block")]; a.deepEqual([blocks.length, blocks[0].textContent, blocks.at(-1).textContent], [6, "3が1個以上", "2が3個以上"]); a.match(blocks[0].getAttribute("style"), /--i: 0;/); a.match(tower.textContent, /8段/);
    await r.move("blue", { action: "doubt" }); await tick(6000); a.equal(tower.dataset.fall, "none"); a.match(tower.textContent, /崩れなかった/);
  });
  await play({ tricks: only() }, async ({ r, open, ring }) => { const tv = await open("spectator"); await r.post("spectator", "start"); await ring(); a.equal(tv.querySelector(".tower").hidden, true); a.equal(tv.querySelector(".tower-block"), null); });
});

t("崖っぷちの変身: あと1敗の側だけが、会場でも手元でも姿を変える。開けている間は変わらず、次のラウンドで並ぶと最終決戦になる", async () => {
  await play({ blue: human("ゆき"), red: human("けん"), tricks: only("edge") }, async ({ r, open, tick, ring }) => {
    const screens = [await open("spectator"), await open("blue")], look = (el) => ["blue", "red"].filter((s) => el.querySelector(`.corner.${s}`).classList.contains("cornered")), final = (el) => /最終決戦/.test(el.querySelector(".center").textContent);
    await r.post("spectator", "start"); await tick(200); for (const el of screens) a.deepEqual(look(el), []);
    setUp(r, { dice: DICE, turn: "blue", score: { blue: 2, red: 1 } }); await r.move("blue", { action: "bid", count: 1, face: 4 }); await tick(200);
    for (const el of screens) { a.deepEqual(look(el), ["red"]); a.equal(el.querySelectorAll(".beast.awake").length, 1); a.ok(el.querySelector(".corner.red .beast.awake .aura")); a.match(el.querySelector(".corner.red").textContent, /崖っぷち/); a.equal(final(el), false); }
    await r.move("red", { action: "doubt" }); await tick(6000); a.equal(r.obj.room.game.score.red, 2); for (const el of screens) { a.deepEqual(look(el), ["red"], "開けている間は変えない"); a.equal(final(el), false); }
    await ring(); a.equal(r.obj.room.game.round, 2); for (const el of screens) { a.deepEqual(look(el), ["blue", "red"]); a.equal(final(el), true); }
  });
  await play({ tricks: only() }, async ({ r, open, tick }) => { const tv = await open("spectator"); await r.post("spectator", "start"); setUp(r, { dice: DICE, turn: "blue", score: { blue: 2, red: 2 } }); await r.obj.playMove("blue", { action: "bid", count: 1, face: 1 }); await tick(200); a.equal(tv.querySelector(".cornered, .awake, .showdown"), null, "オフなら変身しない"); });
});

t("影が笑う: 会場の画面で、ウソの宣言をした側の影だけが笑う。本当なら笑わず、手元には影も出ない", () => play({ tricks: only("shadow") }, async ({ r, open, tick }) => {
  const tv = await open("spectator"), mine = await open("blue"), laughing = () => ["blue", "red"].filter((s) => tv.querySelector(`.corner.${s} .shade.laugh`)); await r.post("spectator", "start"); setUp(r, { dice: DICE, turn: "blue" }); await tick(200); a.equal(tv.querySelectorAll(".shade").length, 2); a.deepEqual(laughing(), []);
  await r.obj.playMove("blue", { action: "bid", count: 1, face: 4 }); await tick(200); a.deepEqual(laughing(), ["blue"]); a.match(tv.querySelector(".corner.blue").textContent, /クククッ/);
  await r.obj.playMove("red", { action: "bid", count: 1, face: 5 }); await tick(200); a.deepEqual(laughing(), []); await r.obj.playMove("blue", { action: "bid", count: 1, face: 6 }); await tick(200); a.deepEqual(laughing(), ["blue"]);
  a.equal(mine.querySelector(".shade"), null); await r.obj.playMove("red", { action: "doubt" }); await tick(200); a.equal(tv.querySelector(".shade"), null, "ダウトの後は出さない");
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
