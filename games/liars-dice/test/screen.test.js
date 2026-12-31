// 会場・手元・観客のスマホの画面を、本物の部屋と観客席につないで動かす（通信だけが代用品）
import t, { mock } from "node:test";
import a from "node:assert/strict";
import { JSDOM } from "jsdom";
import { BASE, addCrowd, human, makeRoom, makeServer, program } from "./helpers.js";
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
  try { await run({ s, r, seats, open, tick, ring, press, join, enter }); } finally { mock.timers.reset(); mock.restoreAll(); globalThis.fetch = nodeFetch; }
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

t("みんなで見破る: 出番の人の端末で開いた観客席からは、先に開いていても、名前を入れる途中でも、答えられない", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, seats, open, press, join, enter, tick }) => {
  const guest = await join("客"); store.clear(); const early = await open("vote"), mine = await open("blue"); await enter(early, "ゆうき"); await r.post("spectator", "start"); await tick(200);
  a.deepEqual([JSON.parse(store.getItem(`arena-crowd-liars-dice-${r.roomId}`)).key], r.obj.room.crowd.seats.blue);
  const phone = await open("vote"); a.equal(phone.querySelector("form"), null, "名前を聞かない"); a.equal(seats.obj.people.size, 2, "先に開いていた観客席と、同じ人");
  const first = r.obj.room.game.turn; await r.move(first, { action: "bid", count: 6, face: 6 }); await r.move(first === "blue" ? "red" : "blue", { action: "doubt" }); await tick(200);
  for (const el of [phone, early]) a.match(el.textContent, /今回は、ほかの人が答えます/); a.match(mine.querySelector(".center").textContent, /そろってから開けます/); a.doesNotMatch(mine.textContent, /ウソ！|本当！|あなたの勝ち|あなたの負け/);
  await press(guest, "ウソ"); a.equal(seats.poll("doubt-1-1").picks.size, 1); a.equal(mine.querySelectorAll(".corner.red .die.secret").length, 3);
  for (let i = 0; i < 2; i++) { await r.ring(); await tick(200); } a.match(mine.textContent, /あなたの勝ち|あなたの負け/, "選び終わると、手元にも答えが届いて、続きが動く");
}));

t("試合の途中で開いた2台目の手元も、画面が変わるのを待たずに、番号を部屋へ送る", () => play({ blue: human("ゆき"), red: human("けん"), tricks: only("crowd") }, async ({ r, open, tick }) => {
  await open("blue"); await r.post("spectator", "start"); await tick(200); a.equal(r.obj.room.crowd.seats.blue.length, 1); store.clear(); await open("blue"); await tick(200); a.equal(r.obj.room.crowd.seats.blue.length, 2);
}));

for (const tricks of [only("cups", "crowd"), only("crowd")]) for (const long of [400, 1300]) t(`手元の読み上げは、観客が選び終わった後も、判定と優勝まで続く。同じ文は2度読まず、画面より先に言わない（カップ ${tricks.cups}、1文 ${long}ミリ秒）`, () => play({ blue: human("ゆき"), red: human("けん"), tricks }, async ({ r, open, join, tick }) => {
  const heard = [], when = []; globalThis.SpeechSynthesisUtterance = window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  globalThis.speechSynthesis = window.speechSynthesis = { getVoices: () => [], speak(u) { heard.push(u.text); when.push(Date.now()); u.onstart?.(); setTimeout(() => u.onend?.(), long); }, cancel() {} };
  try {
    await join("客"); store.clear(); const mine = await open("blue"); await r.post("spectator", "start"); mine.querySelector(".voice button, button[aria-pressed]")?.click(); await tick(500); r.obj.room.game.score = { blue: 2, red: 2 };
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

t("前の試合に出た人も、次に出番でなければ答えられる。人が替わると、前の人はまた答えられる", () => play({ blue: human("ゆき"), tricks: only("crowd") }, async ({ r, seats, ring }) => {
  const g = async () => { for (let i = 0; i < 200 && (r.obj.room.game.phase !== "match_over" || r.obj.room.cues?.length); i++) { const { game, rev } = r.obj.room; if (game.phase === "bidding" && game.turn === "blue") await r.post("spectator", "standin", { rev }); else await ring(); } };
  const hand = await r.socket("blue"), sit = (n) => r.say(hand, JSON.stringify({ type: "seat", key: String(n).repeat(22) })), again = async (blue) => { await r.post("spectator", "rematch", { edit: true }); await r.post("spectator", "config", { blue }); await r.post("spectator", "start"); };
  const doubt = async () => { while (r.obj.room.game.phase === "bidding") { const { game, rev } = r.obj.room; if (game.turn === "blue" && r.obj.room.config.sides.blue.kind === "human") await r.post("spectator", "standin", { rev }); else await ring(); } }, can = (ws) => seats.view(ws).poll.can;
  const [me, other] = [await seats.phone(1, "1".repeat(22)), await seats.phone(2, "2".repeat(22))]; await r.post("spectator", "start"); await sit(1); await doubt(); a.deepEqual([can(me), can(other)], [false, true]); await g();
  await again({ name: "けん" }); await sit(2); await doubt(); a.deepEqual([can(me), can(other), seats.view(me).me.name], [true, false, "客1"], "青を別の人に替えた"); await g();
  await again({ kind: "program" }); await doubt(); a.equal(r.obj.room.game.history.at(-1).asked, true); a.deepEqual([can(me), can(other)], [true, true]);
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
